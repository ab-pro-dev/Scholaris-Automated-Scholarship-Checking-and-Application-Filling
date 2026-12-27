import { describe, expect, it } from 'vitest';
import { BrowserProfile, Denied, LoginSessions, Offline, type Credentials } from './support/login-sessions.js';
import { viewerOrigin } from './support/viewer-protocol.js';

const week = 7 * 86_400_000;

function fixture() {
  let time = 0;
  const server = new LoginSessions(() => time, ['student', 'peer']);
  const advance = (ms: number) => { time += ms; };
  const first = server.prepare('student')();
  const second = server.prepare('student')();
  const peer = server.prepare('peer')();

  function denied(credentials: Credentials) {
    expect(() => server.identity(credentials)).toThrow(Denied);
    expect(() => server.refresh(credentials.refresh)).toThrow(Denied);
  }

  function channel(credentials = first) {
    const popup = {};
    const viewer = server.viewer(credentials, popup);
    const socket = viewer.open({ origin: viewerOrigin, url: 'wss://gateway.example.test/view', protocol: 'scholaris.v1' });
    const actor = () => server.identity(credentials);
    const grant = viewer.issue(actor(), socket, popup, viewerOrigin, 'fixture', 1);
    const redeem = () => viewer.redeem(socket, JSON.stringify({ type: 'attach', grant }));
    function connect() {
      redeem();
      viewer.acknowledge(viewer.generation);
    }
    function read() {
      connect();
      viewer.freeze(true, true);
      viewer.confirm(actor(), viewer.snapshot().version, true);
    }
    return { viewer, redeem, connect, read };
  }
  return { server, advance, first, second, peer, denied, channel };
}

describe('TASK-042H login sessions', () => {
  it('isolates device listings and rejects both foreign and unknown targets', () => {
    const { server, first, second, peer } = fixture();
    expect(server.list(first)).toEqual([
      { id: first.sid, current: true, expiresAt: week },
      { id: second.sid, current: false, expiresAt: week },
    ]);
    for (const id of [peer.sid, 'absent']) expect(() => server.remove(first, id)).toThrow(Denied);
    expect(server.list(peer)).toHaveLength(1);
  });

  it('rejects mismatched, missing and unknown session evidence', () => {
    const { server, first, second } = fixture();
    for (const sid of ['', second.sid, 'unknown']) {
      expect(() => server.identity({ ...first, sid })).toThrow(Denied);
    }
    expect(() => server.logout(first.sid, second.refresh)).toThrow(Denied);
    expect(() => server.refresh(Symbol())).toThrow(Denied);
    expect(server.list(first)).toHaveLength(2);
  });

  it('uses the current account role even with a previously issued access handle', () => {
    const { server, first } = fixture();
    server.setRole('student', 'admin');
    expect(server.identity(first).role).toBe('admin');
    server.setRole('student', 'student');
    expect(server.identity(first).role).toBe('student');
  });

  it('expires access at 15 minutes and permits idempotent current logout with refresh evidence', () => {
    const { server, first, second, advance, denied } = fixture();
    advance(899_999);
    expect(server.identity(first).active).toBe(true);
    advance(1);
    expect(() => server.identity(first)).toThrow(Denied);
    server.logout(first.sid, first.refresh);
    server.logout(first.sid, first.refresh);
    denied(first);
    expect(server.refresh(second.refresh).sid).toBe(second.sid);
  });

  it('does not extend the seven-day deadline when refreshing near expiry', () => {
    const { server, first, advance, denied } = fixture();
    advance(week - 1);
    const next = server.refresh(first.refresh);
    expect(server.identity(next).expiresAt).toBe(week);
    advance(1);
    denied(next);
  });

  it('preserves recent proof on refresh and enforces the exact five-minute boundary', () => {
    const { server, first, second, advance } = fixture();
    advance(299_999);
    const renewed = server.refresh(first.refresh);
    expect(server.identity(renewed).authenticatedAt).toBe(0);
    const viewer = server.viewer(renewed, {});
    viewer.stop();
    advance(1);
    expect(() => server.viewer(renewed, {})).toThrow();
    expect(() => server.remove(renewed, second.sid)).toThrow(Denied);
    server.remove(renewed, first.sid);
    expect(server.list(second)).toHaveLength(1);
  });

  it('does not treat silent provider login or a future time as recent proof', () => {
    const { server, advance } = fixture();
    expect(() => server.prepare('student', 1)()).toThrow(Denied);
    const silent = server.prepare('student', null)();
    advance(1);
    const renewed = server.refresh(silent.refresh);
    expect(server.identity(renewed).authenticatedAt).toBeNull();
    expect(() => server.viewer(renewed, {})).toThrow();
  });

  it.each(['logout-all', 'disable', 'delete'])('fences all old sessions and pending sign-ins on %s', event => {
    const { server, first, second, peer, denied } = fixture();
    const pending = server.prepare('student');
    if (event === 'logout-all') server.logoutAll(first);
    if (event === 'delete') server.deleteAccount('student');
    if (event === 'disable') {
      server.disable('student', true);
      expect(() => server.prepare('student')).toThrow(Denied);
      server.disable('student', false);
    }
    expect(pending).toThrow(Denied);
    denied(first);
    denied(second);
    expect(server.identity(peer).active).toBe(true);
    if (event !== 'delete') {
      const fresh = server.prepare('student')();
      expect(server.list(fresh)).toHaveLength(1);
    }
  });

  it.each([true, false])('logout fences refresh in either order, refresh first %s', refreshFirst => {
    const { server, first, second, denied } = fixture();
    const successor = refreshFirst ? server.refresh(first.refresh) : undefined;
    server.logout(first.sid, first.refresh);
    denied(first);
    if (successor) denied(successor);
    expect(server.identity(second).active).toBe(true);
  });

  it('revokes the successor on duplicate refresh or a lost response followed by retry', async () => {
    const { server, first, second, channel, denied } = fixture();
    const { viewer, connect } = channel();
    connect();
    const results = await Promise.allSettled([1, 2].map(() => Promise.resolve().then(() => server.refresh(first.refresh))));
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    for (const r of results) if (r.status === 'fulfilled') denied(r.value);
    server.deliverStops();
    expect(viewer.snapshot().phase).toBe('Ended');
    expect(server.list(second)).toHaveLength(1);
  });

  it('distinguishes an outage from denial and retries unconfirmed logout before restoration', () => {
    const { server, first, denied } = fixture();
    const browser = new BrowserProfile();
    browser.signIn(first);
    const late = browser.beginRefresh();
    const successor = server.refresh(first.refresh);
    browser.clear();
    server.available = false;
    expect(() => server.identity(first)).toThrow(Offline);
    expect(() => server.refresh(successor.refresh)).toThrow(Offline);
    expect(() => browser.retryLogout(server, successor.refresh)).toThrow(Offline);
    late(successor);
    expect(browser.current).toBeUndefined();
    expect(browser.pendingLogout).toBe(first.sid);
    expect(() => browser.beginRefresh()).toThrow(Denied);
    server.available = true;
    browser.retryLogout(server, successor.refresh);
    expect(browser.pendingLogout).toBeUndefined();
    denied(successor);
  });

  it('prevents late responses and pending logout from affecting a new account', () => {
    const { server, first, denied } = fixture();
    const browser = new BrowserProfile();
    browser.signIn(first);
    const late = browser.beginRefresh();
    const old = server.refresh(first.refresh);
    browser.clear();
    const next = server.prepare('peer')(old.refresh);
    browser.signIn(next);
    late(old);
    browser.retryLogout(server, next.refresh);
    expect(browser.current).toBe(next);
    expect(server.identity(next).owner).toBe('peer');
    denied(old);
  });
});

describe('Login-bound viewer revocation', () => {
  it('keeps one viewer per owner until a delayed stop takes effect', () => {
    const { server, first, second, peer, channel } = fixture();
    channel().connect();
    channel(peer).connect();
    expect(() => channel(second)).toThrow(Denied);
    server.remove(second, first.sid);
    expect(() => channel(second)).toThrow(Denied);
    server.deliverStops();
    channel(second).connect();
  });

  it('revokes only the targeted login and never lets another device confirm', () => {
    const { server, first, second, channel } = fixture();
    const { viewer, connect } = channel();
    connect();
    viewer.freeze(true, true);
    expect(() => viewer.confirm(server.identity(second), viewer.snapshot().version, true)).toThrow();
    server.remove(second, first.sid);
    server.deliverStops();
    server.deliverStops();
    expect(viewer.snapshot().phase).toBe('Ended');
    expect(server.identity(second).active).toBe(true);
  });

  it.each([true, false])('revocation wins against grant redemption, redeem first %s', firstEvent => {
    const { server, first, channel } = fixture();
    const { viewer, redeem } = channel();
    if (firstEvent) redeem();
    server.logoutAll(first);
    if (firstEvent) expect(() => viewer.acknowledge(viewer.generation)).toThrow();
    else expect(redeem).toThrow();
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it.each([true, false])('preserves only metadata committed before revocation, commit first %s', commitFirst => {
    const { server, first, channel } = fixture();
    const { viewer, read } = channel();
    read();
    if (commitFirst) viewer.finish();
    server.logout(first.sid, first.refresh);
    if (!commitFirst) expect(() => viewer.finish()).toThrow();
    server.deliverStops();
    expect(viewer.snapshot().phase).toBe(commitFirst ? 'Complete' : 'Ended');
  });

  it.each(['logout', 'disable', 'delete', 'outage'])('rejects a late renewal after %s', event => {
    const { server, first, channel } = fixture();
    const { viewer, connect } = channel();
    connect();
    const renewal = viewer.beginRenewal();
    if (event === 'logout') server.logout(first.sid, first.refresh);
    if (event === 'disable') server.disable('student', true);
    if (event === 'delete') server.deleteAccount('student');
    if (event === 'outage') server.available = false;
    expect(() => viewer.acceptRenewal(renewal)).toThrow();
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it('ends at the 30-second bound even when a stop cannot be delivered', () => {
    const { server, first, channel, advance } = fixture();
    const { viewer, connect } = channel();
    connect();
    server.logout(first.sid, first.refresh);
    server.available = false;
    expect(() => server.deliverStops()).toThrow(Offline);
    advance(29_999);
    expect(viewer.snapshot().phase).toBe('Interactive');
    advance(1);
    expect(viewer.snapshot().phase).toBe('Ended');
    server.available = true;
    server.deliverStops();
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it('keeps the login active when only the viewer is cancelled', () => {
    const { server, first, channel } = fixture();
    const { viewer, connect } = channel();
    connect();
    viewer.stop();
    viewer.stop();
    expect(server.identity(first).active).toBe(true);
    expect(viewer.snapshot().phase).toBe('Ended');
  });
});
