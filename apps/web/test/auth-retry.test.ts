import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { authenticatedFetch, clearAuthSession, fetchMe, loginWithEmail, saveAuthSession, watchDashboardSession, watchSessionChanges } from '../lib/auth-client';
import { approveApplicationSubmission, submitApprovedApplication } from '../lib/applications-client';

const revision = 'scholaris_login_revision';
const access = 'scholaris_access_token';
const refresh = 'scholaris_refresh_token';
const storage = new Map<string, string>();
const originals = Object.getOwnPropertyDescriptors(globalThis);
const calls: string[] = [];
const replies: (number | Error | (() => Promise<Response>))[] = [];

beforeEach(() => {
  storage.clear();
  storage.set(access, 'initial');
  storage.set(refresh, 'refresh');
  calls.length = replies.length = 0;
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: new EventTarget() },
    document: { configurable: true, value: new EventTarget() },
    localStorage: { configurable: true, value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    } },
  });
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push((init?.method ?? 'GET').toUpperCase() + ' ' + path);
    const result = replies.shift();
    if (typeof result === 'function') return result();
    if (result instanceof Error) throw result;
    assert.ok(result, 'unexpected fetch');
    const data = path === '/api/v1/auth/refresh' ? { accessToken: 'renewed' } :
      new Headers(init?.headers).get('Authorization');
    return Response.json({ success: result === 200, data }, { status: result });
  };
});

afterEach(() => {
  for (const key of ['window', 'document', 'localStorage', 'fetch']) {
    const descriptor = originals[key];
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const rotate = 'POST /api/v1/auth/refresh';
const read = 'GET /api/v1/auth/me';
const submit = () => submitApprovedApplication('fixture');
const submitCall = 'POST /api/v1/applications/fixture/submit';

for (const [name, send] of [
  ['approve', () => approveApplicationSubmission('fixture', 'Synthetic Name', 'preview')],
  ['submit', submit],
] as const) {
  test(name + ' is never replayed after a 401', async () => {
    replies.push(401, 200, 200);
    await assert.rejects(send(), /UNAUTHORIZED/);
    assert.deepEqual([...calls], ['POST /api/v1/applications/fixture/' + name]);
    assert.equal(storage.has(access), false);
    assert.equal(storage.get(refresh), 'refresh');
  });
}

for (const method of ['post', 'PATCH', 'PUT', 'DELETE', 'CUSTOM']) {
  test(method + ' cannot trigger a refresh and replay', async () => {
    replies.push(401, 200, 200);
    await assert.rejects(authenticatedFetch('/write', { method }), /UNAUTHORIZED/);
    assert.deepEqual([...calls], [method.toUpperCase() + ' /write']);
  });
}

test('a missing access token can be renewed before the only submission attempt', async () => {
  storage.delete(access);
  replies.push(200, 401);
  await assert.rejects(submit(), /UNAUTHORIZED/);
  assert.deepEqual([...calls], [rotate, submitCall]);
});

test('a lost submission response cannot trigger another attempt', async () => {
  replies.push(new Error('connection lost'));
  await assert.rejects(submit(), /connection lost/);
  assert.deepEqual([...calls], [submitCall]);
});

test('a default GET retries once with the new bearer', async () => {
  replies.push(401, 200, 200);
  assert.equal(await authenticatedFetch('/api/v1/auth/me'), 'Bearer renewed');
  assert.deepEqual([...calls], [read, rotate, read]);
});

test('a second GET rejection ends the retry and clears the session', async () => {
  replies.push(401, 200, 401);
  await assert.rejects(authenticatedFetch('/api/v1/auth/me', { method: 'get' }), /UNAUTHORIZED/);
  assert.deepEqual([...calls], [read, rotate, read]);
  assert.equal(storage.has(refresh), false);
});

for (const status of [403, 503]) {
  test(status + ' never triggers refresh for reads or writes', async () => {
    replies.push(status, status);
    await assert.rejects(authenticatedFetch('/api/v1/auth/me'), new RegExp(String(status)));
    await assert.rejects(submit(), new RegExp(String(status)));
    assert.deepEqual([...calls], [read, submitCall]);
    assert.equal(storage.get(access), 'initial');
  });
}

test('a late write rejection preserves a newer access token', async () => {
  replies.push(401);
  const pending = submit();
  storage.set(access, 'newer');
  await assert.rejects(pending, /UNAUTHORIZED/);
  assert.equal(storage.get(access), 'newer');
  assert.deepEqual([...calls], [submitCall]);
});

test('a later read can recover without repeating the rejected submission', async () => {
  replies.push(401, 200, 200);
  await assert.rejects(submit(), /UNAUTHORIZED/);
  assert.equal(await authenticatedFetch('/api/v1/auth/me'), 'Bearer renewed');
  assert.deepEqual([...calls], [submitCall, rotate, read]);
});

function delayReply() {
  let started!: () => void;
  let resolve!: (response: Response) => void;
  const requested = new Promise<void>(done => { started = done; });
  let fail!: (error: Error) => void;
  const response = new Promise<Response>((done, reject) => { resolve = done; fail = reject; });
  replies.push(() => { started(); return response; });
  return { requested, fail, finish(status: number, data: unknown) {
    resolve(Response.json({ success: status === 200, data }, { status }));
  } };
}

function switchAccount(token = 'other-refresh') {
  saveAuthSession({
    user: { id: 'other', email: 'other@example.test', role: 'STUDENT', isEmailVerified: true },
    profile: null,
    tokens: { accessToken: 'other-access', refreshToken: token, expiresIn: 900 },
  });
}

for (const [change, replace] of [
  ['logout', clearAuthSession],
  ['account switch', () => switchAccount()],
  ['new login with the same refresh value', () => switchAccount('refresh')],
  ['another tab switching accounts', () => {
    storage.set(access, 'other-access');
    storage.set(refresh, 'other-refresh');
    storage.set('scholaris_user', 'other-profile');
  }],
] as const) {
  for (const status of [200, 401]) {
    test('delayed refresh ' + status + ' after ' + change + ' cannot dispatch a submission', async () => {
      storage.delete(access);
      const reply = delayReply();
      const pending = submit();
      await reply.requested;
      replace();
      const expected = new Map(storage);
      reply.finish(status, { accessToken: 'obsolete' });
      await assert.rejects(pending, /Session changed/);
      assert.deepEqual(storage, expected);
      assert.deepEqual([...calls], [rotate]);
    });

    test('delayed profile ' + status + ' after ' + change + ' cannot cache or retry', async () => {
      const reply = delayReply();
      const pending = fetchMe();
      await reply.requested;
      replace();
      const expected = new Map(storage);
      reply.finish(status, { user: { id: 'old' }, profile: null });
      await assert.rejects(pending, /Session changed/);
      assert.deepEqual(storage, expected);
      assert.deepEqual([...calls], [read]);
    });
  }
}

test('a retried GET cannot clear a replacement login on its final 401', async () => {
  replies.push(401, 200);
  const reply = delayReply();
  const pending = fetchMe();
  await reply.requested;
  switchAccount();
  const expected = new Map(storage);
  reply.finish(401, null);
  await assert.rejects(pending, /Session changed/);
  assert.deepEqual(storage, expected);
  assert.deepEqual([...calls], [read, rotate, read]);
});

test('a network failure for the old profile is reported as a session change', async () => {
  const reply = delayReply();
  const pending = fetchMe();
  await reply.requested;
  switchAccount();
  const expected = new Map(storage);
  reply.fail(new Error('connection lost'));
  await assert.rejects(pending, /Session changed/);
  assert.deepEqual(storage, expected);
});

for (const status of [200, 401]) {
  test('overlapping refresh keeps the newer bearer after a late ' + status, async () => {
    replies.push(401);
    const reply = delayReply();
    replies.push(200);
    const pending = authenticatedFetch('/api/v1/auth/me');
    await reply.requested;
    storage.set(access, 'newer');
    reply.finish(status, { accessToken: 'obsolete' });
    assert.equal(await pending, 'Bearer newer');
    assert.equal(storage.get(access), 'newer');
    assert.deepEqual([...calls], [read, rotate, read]);
  });
}

test('switching during refresh after a GET rejection prevents its retry', async () => {
  replies.push(401);
  const reply = delayReply();
  const pending = fetchMe();
  await reply.requested;
  switchAccount();
  const expected = new Map(storage);
  reply.finish(200, { accessToken: 'obsolete' });
  await assert.rejects(pending, /Session changed/);
  assert.deepEqual(storage, expected);
  assert.deepEqual([...calls], [read, rotate]);
});

test('two rejected reads share a single refresh and retry with its bearer', async () => {
  replies.push(401, 401);
  const reply = delayReply();
  replies.push(200, 200);
  const both = Promise.all([authenticatedFetch('/a'), authenticatedFetch('/b')]);
  await reply.requested;
  reply.finish(200, { accessToken: 'shared' });
  assert.deepEqual(await both, ['Bearer shared', 'Bearer shared']);
  assert.deepEqual([...calls], ['GET /a', 'GET /b', rotate, 'GET /a', 'GET /b']);
});

test('a late 401 for an old bearer reuses the completed refresh', async () => {
  const late = delayReply();
  replies.push(401, 200, 200, 200);
  const pending = authenticatedFetch('/a');
  assert.equal(await authenticatedFetch('/b'), 'Bearer renewed');
  late.finish(401, null);
  assert.equal(await pending, 'Bearer renewed');
  assert.deepEqual([...calls], ['GET /a', 'GET /b', rotate, 'GET /b', 'GET /a']);
});

test('a read and submission share preflight refresh without replaying the write', async () => {
  storage.delete(access);
  const reply = delayReply();
  replies.push(200, 401);
  const results = Promise.allSettled([authenticatedFetch('/a'), submit()]);
  reply.finish(200, { accessToken: 'shared' });
  const [get, write] = await results;
  assert.deepEqual(get, { status: 'fulfilled', value: 'Bearer shared' });
  assert.equal(write.status, 'rejected');
  assert.deepEqual([...calls], [rotate, 'GET /a', submitCall]);
});

for (const reason of ['network', 'unauthorized', 'logout']) {
  test('shared refresh releases all waiters after ' + reason, async () => {
    storage.delete(access);
    const reply = delayReply();
    const results = Promise.allSettled([authenticatedFetch('/a'), submit()]);
    if (reason === 'logout') clearAuthSession();
    if (reason === 'network') reply.fail(new Error('offline'));
    else reply.finish(reason === 'logout' ? 200 : 401, { accessToken: 'old' });
    for (const result of await results) {
      assert.equal(result.status, 'rejected');
      assert.match(result.reason.message, reason === 'logout' ? /Session changed/ : reason === 'network' ? /try again/i : /UNAUTHORIZED/);
    }
    assert.deepEqual([...calls], [rotate]);
    assert.equal(storage.has(access), false);
    assert.equal(storage.has(refresh), reason === 'network');
    if (reason === 'network') {
      replies.push(200, 200);
      assert.equal(await authenticatedFetch('/b'), 'Bearer renewed');
      assert.deepEqual([...calls], [rotate, rotate, 'GET /b']);
    }
  });
}

test('an obsolete completion cannot release a replacement login’s pending refresh', async () => {
  storage.delete(access);
  const old = delayReply();
  const obsolete = Promise.allSettled([authenticatedFetch('/old'), submit()]);
  switchAccount('refresh');
  storage.delete(access);
  const current = delayReply();
  const first = authenticatedFetch('/first');
  old.finish(401, null);
  for (const result of await obsolete) {
    assert.equal(result.status, 'rejected');
    assert.match(result.reason.message, /Session changed/);
  }
  const second = authenticatedFetch('/second');
  replies.push(200, 200);
  current.finish(200, { accessToken: 'replacement' });
  assert.deepEqual(await Promise.all([first, second]), ['Bearer replacement', 'Bearer replacement']);
  assert.deepEqual([...calls], [rotate, rotate, 'GET /first', 'GET /second']);
});

for (const status of [429, 500, 503, 504, 200]) {
  test('refresh ' + status + ' without a usable token preserves the login and blocks pending writes', async () => {
    storage.delete(access);
    storage.set('scholaris_user', 'profile');
    const expected = new Map(storage);
    const reply = delayReply();
    const pending = Promise.allSettled([
      fetchMe(), approveApplicationSubmission('fixture', 'Synthetic Name', 'preview'), submit(),
    ]);
    reply.finish(status, {});
    const results = await pending;
    for (const result of results) {
      assert.equal(result.status, 'rejected');
      assert.equal(result.reason.name, 'RefreshUnavailableError');
      assert.match(result.reason.message, /try again/i);
    }
    assert.deepEqual(storage, expected);
    assert.deepEqual([...calls], [rotate]);
    replies.push(200, 200);
    assert.equal(await authenticatedFetch('/api/v1/auth/me'), 'Bearer renewed');
    assert.deepEqual([...calls], [rotate, rotate, read]);
  });
}

test('a refresh outage after GET 401 leaves credentials intact until an explicit retry', async () => {
  replies.push(401, 503);
  const expected = new Map(storage);
  await assert.rejects(fetchMe(), { name: 'RefreshUnavailableError' });
  assert.deepEqual(storage, expected);
  assert.deepEqual([...calls], [read, rotate]);
});

test('a rejected refresh credential clears the account snapshot and tokens', async () => {
  storage.set('scholaris_user', 'profile');
  replies.push(401, 401);
  await assert.rejects(fetchMe(), /UNAUTHORIZED/);
  assert.deepEqual([...storage.keys()], [revision]);
  assert.deepEqual([...calls], [read, rotate]);
});

test('identical credentials still get distinct non-secret login and logout revisions', () => {
  const signals: string[] = [];
  class Channel {
    postMessage(message: string) { signals.push(message); }
    close() {}
  }
  Object.assign(window, { BroadcastChannel: Channel });
  switchAccount();
  const before = storage.get(revision);
  switchAccount();
  const after = storage.get(revision);
  clearAuthSession();
  assert.equal(new Set([before, after, storage.get(revision)]).size, 3);
  assert.match(storage.get(revision)!, /^\d+(-\d+){3}$/);
  assert.deepEqual(signals, Array(3).fill('session-changed'));
});

test('local, storage and resume notifications are deduplicated and unsubscribe cleanly', () => {
  let changes = 0;
  const stop = watchSessionChanges(() => changes++);
  switchAccount();
  assert.equal(changes, 1);
  const notify = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: revision }));
  notify();
  storage.set(revision, 'second');
  notify();
  notify();
  assert.equal(changes, 2);
  storage.set(revision, 'third');
  window.dispatchEvent(new Event('pageshow'));
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(changes, 3);
  stop();
  clearAuthSession();
  notify();
  assert.equal(changes, 3);
});

test('a sibling revision blocks an old dashboard action before notification', async () => {
  const stop = watchDashboardSession(() => {});
  try {
    storage.set(revision, 'new');
    await assert.rejects(submit(), /Session changed/);
    clearAuthSession();
    assert.equal(storage.get(refresh), 'refresh');
    assert.deepEqual([...calls], []);
  } finally {
    stop();
  }
});

test('a late profile cannot repopulate the cache when only the shared revision changed', async () => {
  const reply = delayReply();
  const pending = fetchMe();
  storage.set(revision, 'next');
  reply.finish(200, { user: { id: 'old' }, profile: null });
  await assert.rejects(pending, /Session changed/);
  assert.equal(storage.has('scholaris_user'), false);
});

test('a pending sign-in response cannot undo sibling logout', async () => {
  const reply = delayReply();
  const pending = loginWithEmail({ email: 'old@example.test', password: 'synthetic' });
  storage.clear();
  storage.set(revision, 'signed-out');
  reply.finish(200, { user: { id: 'old' } });
  await assert.rejects(pending, /Session changed/);
  assert.deepEqual([...storage.keys()], [revision]);
});

test('ordinary refresh does not change the login revision or notify other tabs', async () => {
  storage.set(revision, 'original');
  let changes = 0;
  const stop = watchSessionChanges(() => changes++);
  replies.push(401, 200, 200);
  await authenticatedFetch('/a');
  stop();
  assert.equal(changes, 0);
  assert.equal(storage.get(revision), 'original');
});

const refreshRevision = 'scholaris_refresh_revision';

function queueLock() {
  let enter!: () => void;
  let queued!: () => void;
  const waiting = new Promise<void>(resolve => { queued = resolve; });
  const released = new Promise<void>(resolve => { enter = resolve; });
  Object.assign(window, { navigator: { locks: {
    async request(name: string, options: LockOptions, run: () => Promise<string>) {
      assert.equal(name, 'scholaris.auth');
      assert.ok(options.signal);
      queued();
      await released;
      return run();
    },
  } } });
  return { enter, waiting: Promise.race([
    waiting,
    new Promise<void>((_, reject) => setImmediate(() => reject(new Error('Lock was not requested')))),
  ]) };
}

test('queued GET reuses a sibling renewal even if the JWT bytes repeat', async () => {
  const lock = queueLock();
  replies.push(401, 200);
  const pending = authenticatedFetch('/a');
  await lock.waiting;
  storage.set(refreshRevision, 'ok:sibling');
  lock.enter();
  assert.equal(await pending, 'Bearer initial');
  assert.deepEqual(calls, ['GET /a', 'GET /a']);
});

for (const result of ['success', 'outage', 'account change'] as const) {
  test('queued refresh sees delayed storage after lock handoff: ' + result, async () => {
    const lock = queueLock();
    replies.push(401, 200, 200);
    const pending = authenticatedFetch('/a');
    await lock.waiting;
    lock.enter();
    // Chromium can grant the lock before propagating the previous holder's writes.
    const delivered = new Promise<void>(resolve => setTimeout(() => {
      if (result === 'account change') {
        switchAccount();
      } else {
        if (result === 'success') storage.set(access, 'sibling');
        storage.set(refreshRevision, result === 'success' ? 'ok:sibling' : 'failed:sibling');
      }
      const key = result === 'account change' ? revision : refreshRevision;
      window.dispatchEvent(Object.assign(new Event('storage'), { key }));
      resolve();
    }, 0));
    const [outcome] = await Promise.allSettled([pending, delivered]);
    assert.deepEqual(calls, result === 'success' ? ['GET /a', 'GET /a'] : ['GET /a']);
    if (result === 'success') {
      assert.deepEqual(outcome, { status: 'fulfilled', value: 'Bearer sibling' });
    } else {
      assert.equal(outcome.status, 'rejected');
      if (result === 'outage') assert.equal(outcome.reason.name, 'RefreshUnavailableError');
      else assert.match(outcome.reason.message, /Session changed/);
    }
  });
}

test('a queued submission checks the login again before dispatch', async () => {
  storage.delete(access);
  const lock = queueLock();
  const pending = submit();
  await lock.waiting;
  switchAccount('refresh');
  lock.enter();
  await assert.rejects(pending, /Session changed/);
  assert.deepEqual(calls, []);
});

test('a sibling outage prevents a refresh burst and blocks the waiting write', async () => {
  storage.delete(access);
  const lock = queueLock();
  const pending = submit();
  await lock.waiting;
  storage.set(refreshRevision, 'failed:sibling');
  lock.enter();
  await assert.rejects(pending, { name: 'RefreshUnavailableError' });
  assert.deepEqual(calls, []);
  replies.push(200, 200);
  assert.equal(await authenticatedFetch('/a'), 'Bearer renewed');
  assert.deepEqual(calls, [rotate, 'GET /a']);
});

test('lock timeout preserves the session without bypassing the holder', async () => {
  storage.delete(access);
  Object.assign(window, { navigator: { locks: {
    request: async () => { throw new DOMException('wait expired', 'AbortError'); },
  } } });
  await assert.rejects(submit(), { name: 'RefreshUnavailableError' });
  assert.equal(storage.get(refresh), 'refresh');
  assert.deepEqual(calls, []);
});

test('a completed refresh publishes only a non-secret marker and logout removes it', async () => {
  const lock = queueLock();
  replies.push(401, 200, 200);
  const pending = authenticatedFetch('/a');
  await lock.waiting;
  lock.enter();
  await pending;
  assert.match(storage.get(refreshRevision)!, /^ok:[0-9-]+$/);
  clearAuthSession();
  assert.equal(storage.has(refreshRevision), false);
});

test('denied lock access preserves credentials without an unlocked refresh', async () => {
  storage.delete(access);
  Object.assign(window, { navigator: {
    get locks() { throw new DOMException('Denied', 'SecurityError'); },
  } });
  await assert.rejects(submit(), { name: 'RefreshUnavailableError' });
  assert.deepEqual(calls, []);
  assert.equal(storage.get(refresh), 'refresh');
});
