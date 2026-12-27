// Offline pilot only. Own Chromium independently of the API/controller.
// No database access, user data, or browser control URL in the journal.
import { chromium, type BrowserServer } from 'playwright';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [directory, expires, chrome] = process.argv.slice(2);
if (!process.send || process.env.NODE_ENV !== 'test') throw new Error('Pilot IPC required');
const now = () => Number(process.hrtime.bigint() / 1_000_000n);
const remaining = Math.min(600_000, Number(expires) - Date.now());
if (!Number.isFinite(remaining) || remaining <= 0) throw new Error('Expired assignment');
const absolute = now() + remaining;
let lease = Math.min(absolute, now() + 30_000);
let server: BrowserServer | undefined;
let stopping = false;
let requested = false;
let closed = false;

function shutdown() {
  if (stopping) return;
  stopping = true;
  if (server) void server.kill().catch(() => { process.exitCode = 1; });
}

const timer = setInterval(() => {
  if (now() >= lease || Date.now() >= Number(expires)) shutdown();
}, 100);
process.once('disconnect', shutdown);
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
process.on('message', message => {
  if (stopping) return;
  const time = now();
  if (message === 'destroy' && time < lease && Date.now() < Number(expires)) {
    requested = true;
    return shutdown();
  }
  if (typeof message !== 'number' || !Number.isSafeInteger(message) || message > time ||
      time >= lease || message + 30_000 <= time) return shutdown();
  lease = Math.min(absolute, Math.max(lease, message + 30_000));
});

try {
  server = await chromium.launchServer({
    headless: true, host: '127.0.0.1', port: 0, timeout: 15_000,
    executablePath: chrome && existsSync(chrome) ? chrome : undefined,
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
    args: ['--disable-background-networking', '--disable-dev-shm-usage'],
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
  });
  const browser = server.process();
  const exit = new Promise<void>(resolve => {
    if (browser.exitCode !== null || browser.signalCode !== null) resolve();
    else browser.once('exit', () => resolve());
  });
  if (!process.connected || stopping || now() >= lease) {
    await server.kill();
  } else {
    process.send(server.wsEndpoint(), error => { if (error) shutdown(); });
  }
  await exit;
  closed = true;
  if (requested) await mkdir(join(directory, 'requested'), { mode: 0o700 });
  // Exclusive, assignment-specific positive evidence, never inferred from EOF.
  await mkdir(join(directory, 'exited'), { mode: 0o700 });
} catch {
  if (server && !closed) await server.kill().catch(() => {});
  process.exitCode = 1;
} finally {
  clearInterval(timer);
  if (process.connected) process.disconnect();
}
