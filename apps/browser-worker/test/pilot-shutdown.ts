import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PilotSupervisor } from '../src/browser/supervised-browser.js';

process.env.NODE_ENV = 'test';

test('a controller crash leaves an exit receipt for the replacement', { timeout: 20_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'scholaris-crash-'));
  const id = randomUUID();
  const controller = fork(new URL('./pilot-controller.ts', import.meta.url), [root, id], {
    execArgv: ['--import', 'tsx'],
    env: { PATH: process.env.PATH, CHROME_PATH: process.env.CHROME_PATH, NODE_ENV: 'test' },
  });
  t.after(async () => {
    if (controller.exitCode === null && controller.signalCode === null) controller.kill('SIGKILL');
    await rm(root, { recursive: true, force: true });
  });
  const exit = once(controller, 'exit');
  assert.deepEqual(await Promise.race([once(controller, 'message'), exit]), ['ready', undefined]);
  assert.equal(await new PilotSupervisor(root).destroyed(id), false);
  controller.kill('SIGKILL');
  assert.deepEqual(await exit, [null, 'SIGKILL']);
  const restarted = new PilotSupervisor(root);
  for (let i = 0; i < 100 && !await restarted.destroyed(id); i++) await delay(100);
  assert.equal(await restarted.destroyed(id), true);
  assert.equal(await restarted.destroyed(randomUUID()), false);
  await assert.rejects(restarted.start(id, new Date(Date.now() + 60_000)), { code: 'EEXIST' });
});

for (const reason of ['deadline', 'revocation', 'missing heartbeat']) {
  test('independent shutdown on ' + reason, { timeout: 45_000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'scholaris-lease-'));
    const supervisor = new PilotSupervisor(root);
    const id = randomUUID();
    const deadline = Date.now() + (reason === 'deadline' ? 4500 : 90_000);
    const watch = await supervisor.start(id, new Date(deadline));
    t.after(async () => {
      if (!await supervisor.destroyed(id)) await watch.destroy(id).catch(() => {});
      await rm(root, { recursive: true, force: true });
    });
    const browser = await watch.pool.getBrowser();
    const disconnected = new Promise<void>(resolve => browser.once('disconnected', () => resolve()));
    await assert.rejects(watch.destroy(randomUUID()));
    assert.ok(browser.isConnected());
    const renewed = performance.now();
    await watch.renew(async () => {});
    if (reason === 'revocation') {
      await assert.rejects(watch.renew(async () => { throw new Error('revoked'); }), /revoked/);
    }
    await disconnected;
    if (reason === 'deadline') assert.ok(Date.now() >= deadline);
    if (reason === 'missing heartbeat') assert.ok(performance.now() - renewed >= 30_000);
    await assert.rejects(watch.pool.getBrowser(), /unavailable/);
    await assert.rejects(watch.destroy(id));
    assert.equal(await supervisor.destroyed(id), true);
  });
}
