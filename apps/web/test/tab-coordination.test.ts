import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TabCoordination } from './support/tab-coordination';

function start(model: TabCoordination, tab: 'A' | 'B' = 'A') {
  const ticket = model.rejected(tab)!;
  assert.ok(model.acquire(ticket));
  assert.ok(model.dispatch(ticket));
  return ticket;
}

for (const mode of ['jwt', 'cookie'] as const) {
  for (const leader of ['A', 'B'] as const) {
    test(mode + ' serializes simultaneous reads with ' + leader + ' first', () => {
      const model = new TabCoordination(mode);
      const other = leader === 'A' ? 'B' : 'A';
      const first = start(model, leader);
      const second = model.rejected(other)!;
      assert.equal(model.acquire(second), false);
      assert.deepEqual(model.attempts, [leader]);
      model.reply(first, 'success');
      if (mode === 'cookie') {
        assert.ok(model.acquire(second));
        assert.ok(model.dispatch(second));
        model.reply(second, 'success');
        assert.equal(model.serverRotation, 2);
      } else {
        assert.equal(model.acquire(second), false);
        assert.equal(model.attempts.length, 1);
      }
      model.reply(first, 'success');
      assert.deepEqual(model.reads, [leader, other]);
      assert.equal(model.holder, undefined);
      assert.equal(model.rejected('A', 'POST'), undefined);
      assert.equal(model.rejected('B', 'PATCH'), undefined);
    });
  }

  for (const outcome of ['success', 'lost', 'rejected'] as const) {
    test(mode + ' logout while refreshing prevents late ' + outcome + ' from restoring access', () => {
      const model = new TabCoordination(mode);
      const first = start(model);
      const waiting = model.rejected('B')!;
      model.logout('B');
      assert.equal(model.local.A.visible || model.local.B.visible, false);
      assert.equal(model.state.phase, 'logout');
      model.reply(first, outcome);
      model.finishLogout(model.sid);
      assert.equal(model.acquire(waiting), false);
      assert.equal(model.state.phase, 'out');
      assert.equal(model.revoked.has(model.sid), mode === 'cookie');
      assert.deepEqual(model.reads, []);
      assert.deepEqual(model.attempts, ['A']);
    });

    test(mode + ' account replacement fences stale ' + outcome + ' and queued work', () => {
      const model = new TabCoordination(mode);
      const first = start(model);
      const queued = model.rejected('B')!;
      assert.equal(model.replace('B', 'next', model.bearer), false);
      model.close(first);
      assert.ok(model.replace('B', 'next', model.bearer));
      const current = { ...model.state };
      model.reply(first, outcome);
      assert.equal(model.acquire(queued), false);
      assert.deepEqual(model.state, current);
      assert.equal(model.local.B.visible, true);
      assert.deepEqual(model.reads, []);
    });
  }

  for (const stage of ['held', 'sent', 'committed'] as const) {
    test(mode + ' recovers after closing the holder at ' + stage, () => {
      const model = new TabCoordination(mode);
      const first = model.rejected('A')!;
      assert.ok(model.acquire(first));
      if (stage !== 'held') assert.ok(model.dispatch(first));
      if (stage === 'committed') model.commit(first);
      const next = model.rejected('B')!;
      model.close(first);
      assert.equal(model.holder, undefined);
      if (stage === 'held') {
        assert.ok(model.acquire(next));
        assert.ok(model.dispatch(next));
        model.reply(next, 'success');
        assert.deepEqual(model.reads, ['B']);
        return;
      }
      assert.equal(model.acquire(next), false);
      assert.deepEqual(model.attempts, ['A']);
      assert.equal(model.serverRotation, mode === 'cookie' && stage === 'committed' ? 1 : 0);
      model.retryAfterVerification(model.state.login);
      if (mode === 'cookie') {
        assert.equal(model.state.phase, 'signin');
        assert.equal(model.rejected('B'), undefined);
      } else {
        model.reply(start(model, 'B'), 'success');
        assert.deepEqual(model.reads, ['B']);
      }
    });
  }

  test(mode + ' timed out waiter cannot steal a frozen lock', () => {
    const model = new TabCoordination(mode);
    const first = start(model);
    const waiting = model.rejected('B')!;
    model.timeout(waiting);
    assert.equal(model.acquire(waiting), false);
    assert.equal(model.holder, first);
    model.reply(first, 'success');
    assert.deepEqual(model.reads, ['A']);
  });

  test(mode + ' interrupted refresh cannot cause a queued retry burst', () => {
    const model = new TabCoordination(mode);
    const first = start(model);
    const second = model.rejected('B')!;
    model.reply(first, 'lost');
    assert.equal(model.acquire(second), false);
    assert.equal(model.state.phase, mode === 'jwt' ? 'offline' : 'signin');
    assert.deepEqual(model.attempts, ['A']);
  });

  test(mode + ' record and notifications exclude identity and credential material', () => {
    const model = new TabCoordination(mode);
    model.reply(start(model), 'success');
    model.logout('B');
    assert.deepEqual(model.messages, ['session-changed', 'session-changed', 'session-changed']);
    assert.deepEqual(Object.keys(model.state).sort(), ['login', 'operation', 'phase', 'revision', 'version']);
    assert.doesNotMatch(JSON.stringify([model.messages, model.state]), /synthetic/);
  });
}

test('a pending cookie logout survives reopening and only revokes its original session', () => {
  const model = new TabCoordination('cookie');
  const device = new TabCoordination('cookie');
  device.replace('A', 'different', 'other');
  model.online = false;
  model.logout('A');
  const original = model.pendingLogout!;
  const reopened = model.reopen(original);
  assert.equal(reopened.local.B.visible, false);
  assert.equal(reopened.rejected('B'), undefined);
  reopened.finishLogout('different');
  assert.equal(reopened.state.phase, 'logout');
  reopened.finishLogout(original);
  assert.deepEqual([...reopened.revoked], [original]);
  assert.equal(reopened.state.phase, 'out');
  assert.equal(device.state.phase, 'active');
});

test('a delayed offline logout cannot revoke a replacement account', () => {
  const model = new TabCoordination('cookie');
  model.online = false;
  model.logout('A');
  const old = model.pendingLogout!;
  model.online = true;
  assert.ok(model.replace('B', 'another', model.bearer));
  model.finishLogout(old);
  assert.equal(model.revoked.size, 0);
  assert.equal(model.local.B.visible, true);
});

test('without broadcast, storage events invalidate peers and stale signals only re-read state', () => {
  const model = new TabCoordination('jwt');
  model.channel = false;
  model.logout('A');
  assert.equal(model.local.B.visible, false);
  assert.ok(model.replace('B', 'next', model.bearer));
  model.observe('B');
  model.observe('B');
  assert.equal(model.local.B.visible, true);
  assert.deepEqual(model.messages, []);
});

test('a restored tab missing notifications discards its cached identity on resume', () => {
  const model = new TabCoordination('jwt');
  model.channel = model.storageEvents = false;
  model.replace('A', 'next', model.bearer);
  assert.equal(model.local.B.visible, true);
  model.observe('B');
  assert.equal(model.local.B.visible, false);
  assert.equal(model.rejected('B'), undefined);
});

test('storage failure before dispatch blocks refresh and hides private data', () => {
  const model = new TabCoordination('jwt');
  const ticket = model.rejected('A')!;
  assert.ok(model.acquire(ticket));
  model.storage = false;
  assert.equal(model.dispatch(ticket), false);
  assert.equal(model.local.A.visible, false);
  assert.equal(model.rejected('B'), undefined);
  assert.equal(model.local.B.visible, false);
  assert.deepEqual(model.attempts, []);
});

test('without locks only reusable JWTs allow independent refreshes', () => {
  const cookie = new TabCoordination('cookie');
  cookie.locks = false;
  assert.equal(cookie.rejected('B'), undefined);
  const jwt = new TabCoordination('jwt');
  jwt.locks = false;
  const first = start(jwt);
  const second = start(jwt, 'B');
  jwt.reply(second, 'success');
  jwt.reply(first, 'rejected');
  assert.equal(jwt.state.phase, 'active');
  assert.deepEqual(jwt.attempts, ['A', 'B']);
});

test('a late 401 cannot retry across a login change even with identical token bytes', () => {
  const model = new TabCoordination('jwt');
  const original = model.local.B.login;
  const bearer = model.bearer;
  assert.ok(model.replace('A', 'replacement', bearer));
  assert.notEqual(model.local.B.login, original);
  assert.equal(model.rejected('B', 'GET', original), undefined);
  assert.deepEqual(model.attempts, []);
});

test('an unlocked in-flight fallback cannot clear a replacement login', () => {
  const model = new TabCoordination('jwt');
  model.locks = false;
  const old = start(model);
  assert.ok(model.replace('B', 'replacement', model.bearer));
  model.reply(old, 'rejected');
  assert.equal(model.state.phase, 'active');
  assert.equal(model.local.B.visible, true);
  assert.deepEqual(model.reads, []);
});
