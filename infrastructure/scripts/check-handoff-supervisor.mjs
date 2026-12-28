// Disposable Linux Docker checks. No shared services, ports or host mounts.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { controlHandoff, recoverHandoff } from './handoff-controller.mjs';

const supervisor = fileURLToPath(new URL('./handoff-supervisor.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'scholaris-check-'));
const project = 'scholaris-browser-check-' + process.pid;
const docker = (...args) => execFileSync('docker', ['--host=unix:///var/run/docker.sock', ...args],
  { encoding: 'utf8', timeout: 20000 }).trim();
const owned = new Set();
const browserImage = process.env.HANDOFF_CHECK_IMAGE;
function launch(assignment) {
  const id = docker('run', '-d', '--network=none', '--read-only', '--user=node', '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true', '--label=com.docker.compose.project=' + project,
    '--label=com.docker.compose.service=chromium', '--label=org.scholaris.assignment=' + assignment,
    ...(browserImage ? ['--security-opt=seccomp=./infrastructure/seccomp/chromium.json',
      '--tmpfs=/tmp', '--tmpfs=/home/node:uid=1000,gid=1000', browserImage,
      '/chrome/chrome-headless-shell', '--disable-gpu', 'about:blank'] :
      ['node:20-alpine', 'node', '-e', 'process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 60000)']));
  assert.match(id, /^[a-f0-9]{64}$/);
  owned.add(id);
  return id;
}
const alive = id => docker('ps', '-aq', '--no-trunc', '--filter=id=' + id) === id;
const invoke = (action, assignment, ...args) => execFileSync(process.execPath,
  [supervisor, action, root, project, assignment, ...args], { stdio: 'pipe', timeout: 15000 });
async function start(assignment, id, duration = 60000) {
  const child = spawn(process.execPath, [supervisor, 'watch', root, project, assignment, id,
    String(Date.now() + duration)], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = once(child, 'exit', { signal: AbortSignal.timeout(45000) });
  const ready = once(child.stdout, 'data');
  assert.equal(String((await Promise.race([ready, exit]))[0]).trim(), 'READY');
  return { child, exit };
}

try {
  {
    const assignment = randomUUID();
    const container = launch(assignment);
    const driver = fileURLToPath(new URL('./handoff-smoke-controller.mjs', import.meta.url));
    const parent = spawn(process.execPath, [driver, root, project, assignment, container],
      { stdio: ['pipe', 'pipe', 'inherit'] });
    const exit = once(parent, 'exit');
    const [ready] = await Promise.race([once(parent.stdout, 'data'), exit]);
    assert.equal(String(ready).trim(), 'READY');
    parent.kill('SIGKILL');
    assert.equal((await exit)[1], 'SIGKILL');
    for (let i = 0; i < 150 && !existsSync(join(root, assignment)); i++) await delay(100);
    assert.ok(!alive(container));
    owned.delete(container);
    invoke('verify', assignment);
    console.log('Verified controller crash and independently recorded exit');
  }
  for (const mode of ['requested', 'refused', 'revoked', 'withdrawn', 'renewal failure']) {
    const assignment = randomUUID();
    const container = launch(assignment);
    const binding = { journal: root, project, assignment, container, expiresAt: Date.now() + 60000 };
    let calls = 0;
    const attach = controlHandoff(binding, async id => {
      assert.equal(id, assignment);
      calls++;
      if (mode === 'renewal failure' && calls > 1) throw new Error('Authority down');
      return mode !== 'refused' && !(mode === 'withdrawn' && calls > 1);
    });
    if (mode === 'refused') await assert.rejects(attach);
    else {
      const handle = await attach;
      await assert.rejects(handle.destroy(randomUUID()));
      assert.ok(alive(container));
      if (mode === 'requested') {
        await handle.destroy(assignment);
        assert.ok(calls >= 2);
      }
      if (mode === 'revoked') await handle.revoke();
      if (mode === 'withdrawn') await assert.rejects(handle.destroy(assignment));
      assert.equal(await handle.completed, mode === 'requested' ? 'requested' : 'revoked');
    }
    assert.ok(!alive(container));
    owned.delete(container);
    await recoverHandoff(binding);
    await assert.rejects(recoverHandoff({ ...binding, assignment: randomUUID() }));
    console.log('Controller verified ' + mode);
  }
  for (const mode of ['requested', 'disconnect', 'expiry', 'invalid renewal', 'restart', 'conflict', 'silent']) {
    const assignment = randomUUID();
    const id = launch(assignment);
    const { child, exit } = await start(assignment, id, mode === 'expiry' ? 2500 : 60000);
    assert.ok(alive(id));
    assert.equal(docker('inspect', '-f', '{{.State.Running}}', id), 'true');
    if (browserImage) assert.match(docker('top', id, '-eo', 'pid,args'), /chrome-headless-shell.*--type=renderer/);
    assert.throws(() => invoke('verify', assignment));
    if (mode === 'conflict') {
      // The old container can be gone while the slot is still unsafe.
      const other = launch(randomUUID());
      child.stdin.end();
      assert.equal((await exit)[0], 1);
      assert.ok(!alive(id) && alive(other) && existsSync(join(root, 'active')));
      assert.throws(() => invoke('verify', assignment));
      assert.throws(() => invoke('recover', assignment));
      assert.ok(alive(other));
      docker('rm', '-f', other);
      owned.delete(other);
      invoke('recover', assignment);
      invoke('verify', assignment);
      owned.delete(id);
      console.log('Verified conflict quarantine and recovery');
      continue;
    }
    const started = performance.now();
    if (mode === 'requested') child.stdin.write('stop\n');
    if (mode === 'disconnect') child.stdin.end();
    if (mode === 'invalid renewal') child.stdin.write('renew -1\n');
    if (mode === 'silent') child.stdin.write('renew ' + process.hrtime.bigint() / 1000000n + '\n');
    if (mode === 'restart') child.kill('SIGKILL');
    const [code, signal] = await exit;
    if (mode === 'silent') assert.ok(performance.now() - started >= 30000);
    if (mode === 'restart') {
      assert.equal(signal, 'SIGKILL');
      assert.ok(existsSync(join(root, 'active')));
      assert.throws(() => invoke('recover', randomUUID()));
      assert.throws(() => invoke('watch', randomUUID(), id, String(Date.now() + 60000)));
      assert.ok(alive(id));
      await recoverHandoff({ journal: root, project, assignment });
    } else assert.equal(code, 0);
    assert.ok(!alive(id));
    owned.delete(id);
    invoke('verify', assignment);
    assert.throws(() => invoke('verify', randomUUID()));
    console.log('Verified ' + mode);
  }
} finally {
  for (const id of owned) if (alive(id)) docker('rm', '-f', id);
  rmSync(root, { recursive: true, force: true });
}
