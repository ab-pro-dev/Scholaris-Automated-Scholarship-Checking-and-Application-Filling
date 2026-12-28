// Host-only deployment adapter. Each child gets a private pipe and an immutable
// binding. No Docker access or host command channel is exported to the browser.
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const supervisor = fileURLToPath(new URL('./handoff-supervisor.mjs', import.meta.url));
const env = { PATH: process.env.PATH };
const blocked = () => new Error('Sandbox unavailable; keep the assignment quarantined');
const now = () => Number(process.hrtime.bigint() / 1_000_000n);

async function check(action, binding) {
  try {
    await run(process.execPath, [supervisor, action, ...binding], {
      env, timeout: 60000, killSignal: 'SIGKILL', maxBuffer: 1024,
    });
  } catch { throw blocked(); }
}

// Startup only, after revoking the abandoned assignment. Never resume a read.
export async function recoverHandoff({ journal, project, assignment }) {
  const binding = [journal, project, assignment];
  try { await check('verify', binding); }
  catch {
    await check('recover', binding);
    await check('verify', binding);
  }
}

export async function controlHandoff({ journal, project, assignment, container, expiresAt }, authorize) {
  const binding = [journal, project, assignment];
  const child = spawn(process.execPath, [supervisor, 'watch', ...binding, container, String(expiresAt)], {
    env, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const output = createInterface({ input: child.stdout });
  let stopping = false;
  let renewal;
  let ready = false;
  let report;
  let interval;
  let start;
  const started = new Promise(resolve => { start = resolve; });
  const timeout = setTimeout(() => { stop(false); start(false); }, 30000);
  function stop(requested) {
    if (stopping) return;
    stopping = true;
    clearInterval(interval);
    child.stdin.end(requested ? 'stop\n' : 'revoke\n');
  }
  child.stdin.on('error', () => stop(false));
  output.on('line', line => {
    if (!ready && line === 'READY') {
      ready = true;
      clearTimeout(timeout);
      start(true);
    } else report = line;
  });

  // Resolve even on unexpected exit. Only positive verification permits reuse.
  const completed = new Promise(resolve => {
    child.once('error', () => start(false));
    child.once('close', async code => {
      clearTimeout(timeout);
      clearInterval(interval);
      stopping = true;
      start(false);
      if (code !== 0 || !ready || !report?.startsWith('REMOVED ')) return resolve('quarantined');
      try {
        await check('verify', binding);
        resolve(report === 'REMOVED requested' ? 'requested'
          : report === 'REMOVED revoked' ? 'revoked' : 'terminated');
      } catch { resolve('quarantined'); }
    });
  });

  async function authorizeLease() {
    if (stopping) return;
    const began = now();
    try {
      if (await authorize(assignment) !== true || now() - began >= 30000 || Date.now() >= expiresAt) {
        return stop(false);
      }
      if (!stopping) child.stdin.write('renew ' + began + '\n');
    } catch { stop(false); }
  }
  const renew = () => renewal ??= authorizeLease().finally(() => { renewal = undefined; });
  if (!await started) throw blocked();
  await Promise.race([renew(), completed]);
  if (stopping) {
    await completed;
    throw blocked();
  }
  interval = setInterval(renew, 10000);
  return {
    completed,
    async destroy(id) {
      if (id !== assignment || stopping) throw blocked();
      await Promise.race([renew(), completed]);
      if (stopping) throw blocked();
      stop(true);
      if (await completed !== 'requested') throw blocked();
    },
    async revoke() {
      stop(false);
      if (await completed === 'quarantined') throw blocked();
    },
  };
}
