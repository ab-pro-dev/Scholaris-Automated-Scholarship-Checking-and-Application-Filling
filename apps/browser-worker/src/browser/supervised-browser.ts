import { fork } from 'node:child_process';
import { lstat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { z } from 'zod';
import { BrowserPool } from './browser-pool.js';

const now = () => Number(process.hrtime.bigint() / 1_000_000n);
const failure = () => new Error('Sandbox shutdown unconfirmed; keep assignment quarantined');

export class PilotSupervisor {
  constructor(private readonly root: string) {}

  private async directory(assignment: string) {
    const info = await lstat(this.root);
    if (process.env.NODE_ENV !== 'test' || !info.isDirectory() || (info.mode & 0o077) ||
        info.uid !== process.getuid?.()) throw failure();
    return join(this.root, z.string().uuid().parse(assignment));
  }

  async destroyed(assignment: string) {
    const dir = await this.directory(assignment);
    try {
      return (await lstat(dir)).isDirectory() && (await lstat(join(dir, 'exited'))).isDirectory();
    } catch { return false; }
  }

  async start(assignment: string, expiresAt: Date) {
    const dir = await this.directory(assignment);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) throw failure();
    await mkdir(dir, { mode: 0o700 }); // An assignment can never start twice.
    const source = import.meta.url.endsWith('.ts');
    const child = fork(new URL(source ? './handoff-watchdog.ts' : './handoff-watchdog.js', import.meta.url),
      [dir, String(expiresAt.getTime()), process.env.CHROME_PATH || '/usr/bin/google-chrome'], {
        env: { PATH: process.env.PATH, NODE_ENV: 'test' },
        execArgv: source ? ['--import', 'tsx'] : [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
    const exited = new Promise<void>(resolve => {
      child.once('exit', () => resolve());
      child.once('error', () => resolve());
    });
    const drop = () => { if (child.connected) child.disconnect(); };
    try {
      const endpoint = await Promise.race([
        new Promise<unknown>(resolve => child.once('message', resolve)),
        exited.then(() => { throw failure(); }),
      ]);
      if (typeof endpoint !== 'string' || !endpoint.startsWith('ws://127.0.0.1:')) throw failure();
      const browser = await chromium.connect(endpoint, { timeout: 5000 });
      const pool = BrowserPool.forAssignment(browser);
      return {
        pool,
        async renew(authorize: () => Promise<void>) {
          const started = now();
          try {
            await authorize();
            if (!child.connected || now() - started >= 30_000) throw failure();
            child.send(started, error => { if (error) drop(); });
          } catch (error) {
            drop();
            throw error;
          }
        },
        destroy: async (id: string) => {
          if (id !== assignment) throw failure();
          if (child.connected) child.send('destroy', error => { if (error) drop(); });
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([exited, new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(failure()), 10_000);
            })]);
            const requested = await lstat(join(dir, 'requested')).catch(() => undefined);
            if (!requested?.isDirectory() || !await this.destroyed(id)) throw failure();
          } finally { clearTimeout(timer); drop(); }
        },
      };
    } catch {
      drop();
      throw failure();
    }
  }
}
