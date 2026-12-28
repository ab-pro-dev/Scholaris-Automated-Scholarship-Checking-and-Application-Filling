#!/usr/bin/env node
// Trusted Linux host only. One private journal per dedicated Compose project.
// Never run in the gateway, API or worker, or expose this interface over HTTP.
import { execFileSync } from 'node:child_process';
import { constants, closeSync, fstatSync, fsyncSync, openSync, readFileSync, renameSync,
  writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const [action, root, project, assignment, id, expires] = process.argv.slice(2);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const fullId = /^[0-9a-f]{64}$/;
function requireSafe(condition) {
  if (!condition) throw new Error('Unconfirmed');
}

function docker(...args) {
  return execFileSync('docker', ['--host=unix:///var/run/docker.sock', ...args], {
    encoding: 'utf8', timeout: 8000, killSignal: 'SIGKILL',
    stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH },
  }).trim();
}
const engine = () => docker('info', '--format', '{{.ID}}');
const members = () => docker('ps', '-aq', '--no-trunc', '--filter',
  'label=com.docker.compose.project=' + project, '--filter', 'label=com.docker.compose.service=chromium');
const present = container => docker('ps', '-aq', '--no-trunc', '--filter', 'id=' + container);

function validate(container) {
  const fields = ['.Id', '.Config.Labels', '.HostConfig.RestartPolicy.Name', '.HostConfig.ReadonlyRootfs',
    '.HostConfig.Privileged', '.Mounts', '.HostConfig.PortBindings', '.HostConfig.CapDrop', '.HostConfig.CapAdd',
    '.HostConfig.SecurityOpt', '.Config.User', '.HostConfig.NetworkMode', '.HostConfig.IpcMode', '.HostConfig.PidMode'];
  const [actual, labels, restart, readonly, privileged, mounts, ports, drop, add, security, user, network, ipc, pid] =
    JSON.parse(docker('inspect', '--type=container', '--format',
      '[' + fields.map(field => '{{json ' + field + '}}').join(',') + ']', container));
  requireSafe(actual === container && labels['com.docker.compose.project'] === project &&
    labels['com.docker.compose.service'] === 'chromium' && labels['org.scholaris.assignment'] === assignment &&
    restart === 'no' && readonly && !privileged && mounts.every(m => m.Type === 'tmpfs') &&
    !Object.keys(ports ?? {}).length && drop?.includes('ALL') && !add?.length &&
    security?.some(value => ['no-new-privileges', 'no-new-privileges:true'].includes(value)) && user === 'node' &&
    network !== 'host' && ipc !== 'host' && !pid);
}

// Input is a private pipe from the trusted host controller. Only renew after
// authorization succeeds, using its start time on the same host monotonic clock.
function watch(deadline) {
  const now = () => Number(process.hrtime.bigint() / 1_000_000n);
  const absolute = now() + Math.min(600_000, deadline - Date.now());
  let lease = Math.min(absolute, now() + 30_000);
  return new Promise(resolve => {
    const lines = createInterface({ input: process.stdin });
    const expired = () => now() >= lease || Date.now() >= deadline;
    let done = false;
    function stop(reason) {
      if (done) return;
      done = true;
      clearInterval(timer);
      lines.close();
      process.stdin.destroy();
      resolve(reason);
    }
    const timer = setInterval(() => { if (expired()) stop('expired'); }, 100);
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => stop('interrupted'));
    lines.on('close', () => stop('disconnected'));
    lines.on('error', () => stop('disconnected'));
    process.stdin.on('error', () => stop('disconnected'));
    process.stdout.on('error', () => stop('disconnected'));
    lines.on('line', line => {
      if (expired()) return stop('expired');
      if (line === 'stop') return stop('requested');
      const start = Number(/^renew (\d{1,16})$/.exec(line)?.[1]);
      if (!Number.isSafeInteger(start) || start > now() || start + 30_000 <= now()) return stop('revoked');
      lease = Math.min(absolute, Math.max(lease, start + 30_000));
    });
    console.log('READY');
  });
}

async function run(directory) {
  const active = join(root, 'active');
  const receipt = join(root, assignment);
  const engineId = engine();
  requireSafe(engineId && uuid.test(assignment) && /^[a-z0-9][a-z0-9_-]{0,100}$/.test(project));
  const load = file => {
    const record = JSON.parse(readFileSync(file, 'utf8'));
    requireSafe(record.project === project && record.assignment === assignment &&
      record.engineId === engineId && fullId.test(record.container));
    return record.container;
  };
  if (action === 'verify') {
    requireSafe(!existsSync(active) && !present(load(receipt)) && !members() && engine() === engineId);
    return;
  }
  requireSafe(!existsSync(receipt));
  let container;
  let reason = 'recovered';
  if (action === 'watch') {
    requireSafe(fullId.test(id) && members() === id && Number.isSafeInteger(Number(expires)) &&
      Number(expires) > Date.now() && !process.stdin.isTTY);
    container = id;
    validate(container);
    requireSafe(docker('inspect', '-f', '{{.State.Running}}', container) === 'true' && Number(expires) > Date.now());
    writeFileSync(active, JSON.stringify({ project, assignment, engineId, container }),
      { flag: 'wx', mode: 0o600, flush: true });
    fsyncSync(directory);
    reason = await watch(Number(expires));
  } else {
    requireSafe(action === 'recover');
    container = load(active);
  }

  // A failed Docker command is never an absence signal. Recovery after a
  // supervisor crash can also finish a removal interrupted before rename.
  if (present(container)) {
    validate(container);
    if (reason === 'requested') {
      try { docker('stop', '--timeout=4', container); } catch { reason = 'forced'; }
      if (docker('inspect', '-f', '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}', container)
          !== 'exited 0 false') reason = 'forced';
    } else if (reason === 'revoked' && docker('inspect', '-f', '{{.State.Running}}', container) === 'true') {
      docker('kill', '--signal=KILL', container);
      if (docker('inspect', '-f', '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}', container)
          !== 'exited 137 false') reason = 'forced';
    }
    docker('rm', '--force', '--volumes', container);
  } else reason = 'recovered';
  requireSafe(!present(container) && !members() && engine() === engineId);
  renameSync(active, receipt);
  fsyncSync(directory);
  console.log('REMOVED ' + reason);
}

try {
  const directory = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(directory);
    requireSafe(info.uid === process.getuid() && !(info.mode & 0o077));
    // flock applies to the inherited open file description until closeSync.
    execFileSync('flock', ['-n', '3'], { stdio: ['ignore', 'ignore', 'ignore', directory] });
    await run(directory);
  } finally { closeSync(directory); }
} catch {
  console.error('QUARANTINED');
  process.exitCode = 1;
}
