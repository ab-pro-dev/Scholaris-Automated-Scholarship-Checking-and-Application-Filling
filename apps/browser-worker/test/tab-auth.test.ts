import { afterAll, afterEach, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { BrowserPool } from '../src/browser/browser-pool.js';
import { logout, openTabs, read, replace, snapshot } from './tab-auth-fixture.js';

const pool = new BrowserPool();
let fixture: Awaited<ReturnType<typeof openTabs>> | undefined;
async function setup(mode: 'jwt' | 'cookie', broadcast = true) {
  fixture = await openTabs(await pool.getBrowser(), mode, broadcast);
  return fixture;
}
afterEach(async () => {
  if (!fixture) return;
  fixture.refresh.release();
  fixture.profile.release();
  fixture.publish.release();
  await fixture.context.close();
  expect(fixture.calls.unexpected).toBe(0);
  fixture = undefined;
});
afterAll(() => pool.close());

async function waitForContention(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const locks = await navigator.locks.query();
    return locks.held?.some(lock => lock.name === 'fixture-auth') &&
      locks.pending?.some(lock => lock.name === 'fixture-auth');
  })).toBe(true);
}

for (const mode of ['jwt', 'cookie'] as const) {
  it(mode + ' serializes simultaneous 401s and retries each GET once', async () => {
    const f = await setup(mode);
    const results = Promise.all([read(f.a), read(f.b)]);
    await f.dispatched.wait;
    await waitForContention(f.b);
    expect(f.calls.refreshes).toBe(1);
    f.refresh.release();
    expect(await results).toEqual(['ok', 'ok']);
    expect(f.calls.gets).toBe(4);
    expect(f.calls.refreshes).toBe(mode === 'jwt' ? 1 : 2);
    if (mode === 'cookie') {
      expect(f.calls.validCookies).toBe(2);
      expect(await f.b.evaluate(() => document.cookie)).toBe('');
      expect((await snapshot(f.b)).access).toBeNull();
    }
  });
}

for (const outcome of ['success', 'reject', 'network'] as const) {
  it('logout fences a delayed refresh ' + outcome, async () => {
    const f = await setup('jwt');
    f.control.outcome = outcome;
    const pending = read(f.a);
    await f.dispatched.wait;
    await logout(f.b);
    await expect.poll(async () => (await snapshot(f.a)).signals).toEqual(['session-changed']);
    f.refresh.release();
    expect(await pending).toBe('blocked');
    expect(await snapshot(f.a)).toMatchObject({ visible: false, cached: false, access: null, phase: 'out' });
    expect(f.calls.gets).toBe(1);
  });
}

for (const broadcast of [true, false]) {
  it('clears a cached sibling profile via ' + (broadcast ? 'broadcast' : 'storage'), async () => {
    const f = await setup('jwt', broadcast);
    f.refresh.release();
    expect(await read(f.a)).toBe('ok');
    expect((await snapshot(f.a)).cached).toBe(true);
    await logout(f.b);
    await expect.poll(async () => (await snapshot(f.a)).cached).toBe(false);
    expect((await snapshot(f.a)).signals).toEqual(broadcast ? ['session-changed'] : []);
  });
}

it('discards a delayed profile after login replacement with identical bearer bytes', async () => {
  const f = await setup('jwt');
  f.control.delayProfile = true;
  f.refresh.release();
  const pending = read(f.a);
  await f.reading.wait;
  await replace(f.b);
  f.profile.release();
  expect(await pending).toBe('blocked');
  expect(await snapshot(f.a)).toMatchObject({ login: 2, cached: false, access: 'synthetic' });
});

it('a closed holder before dispatch releases the lock for the waiting tab', async () => {
  const f = await setup('jwt');
  await f.a.evaluate(() => {
    void navigator.locks.request('fixture-auth', () => new Promise<void>(() => {}));
  });
  await f.b.waitForFunction(async () => (await navigator.locks.query()).held?.length === 1);
  const pending = read(f.b);
  await waitForContention(f.b);
  expect(f.calls.refreshes).toBe(0);
  await f.a.close();
  f.refresh.release();
  expect(await pending).toBe('ok');
  expect(f.calls.refreshes).toBe(1);
});

it.each(['dispatch', 'cookie delivery'])('an interrupted rotation after %s blocks the waiter', async stage => {
  const f = await setup('cookie');
  f.control.delayPublish = true;
  const holder = read(f.a).catch(() => 'closed');
  await f.dispatched.wait;
  const waiting = read(f.b);
  await waitForContention(f.b);
  if (stage === 'cookie delivery') {
    f.refresh.release();
    await f.received.wait;
    expect((await f.context.cookies()).some(c => c.name === 'fixture' && c.value === '1')).toBe(true);
  }
  await f.a.close();
  f.refresh.release();
  f.publish.release();
  expect(await holder).toBe('closed');
  expect(await waiting).toBe('blocked');
  expect((await snapshot(f.b)).phase).toBe('uncertain');
  expect(await read(await f.tab())).toBe('blocked');
  expect(f.calls.refreshes).toBe(1);
});
