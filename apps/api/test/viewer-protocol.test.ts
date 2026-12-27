import { describe, expect, it } from 'vitest';
import { ViewerProtocol, viewerOrigin } from './support/viewer-protocol.js';

const handshake = { origin: viewerOrigin, url: 'wss://gateway.example.test/view', protocol: 'scholaris.v1' };
const attach = (grant: string) => JSON.stringify({ type: 'attach', grant });
const pointer = (sequence = 1, extra = {}) => JSON.stringify({
  type: 'pointer', sequence, version: 3, viewport: 1, x: 20, y: 30, ...extra,
});

function fixture(age = 0, expiresAt?: number) {
  let time = 0;
  const login = { owner: 'student', session: 'login', authenticatedAt: -age, active: true, expiresAt };
  const popup = {};
  const viewer = new ViewerProtocol(() => time, login, popup, 'handshake');
  const advance = (ms: number) => { time += ms; viewer.tick(); };
  const open = () => viewer.open(handshake);
  const socket = open();
  const issue = (version = 1) => viewer.issue(login, socket, popup, viewerOrigin, 'handshake', version);
  const frame = (sequence = 1) => ({
    sequence, generation: viewer.generation, viewport: 1, width: 1280, height: 800, codec: 'jpeg', bytes: 4096,
  });
  function connect() {
    viewer.redeem(socket, attach(issue()));
    viewer.acknowledge(viewer.generation);
  }
  function blocked() {
    expect(() => viewer.input(socket, pointer())).toThrow();
    expect(() => viewer.offer(frame())).toThrow();
    expect(() => viewer.flush()).toThrow();
    expect(viewer.snapshot()).toMatchObject({ queued: undefined, displayed: undefined });
  }
  return { viewer, login, popup, advance, open, socket, issue, frame, connect, blocked };
}

describe('TASK-042F disconnected viewer', () => {
  it('ends a connection at login expiry even with time left on its lease', () => {
    const { viewer, connect, advance, blocked } = fixture(0, 15_000);
    connect();
    advance(14_999);
    expect(viewer.snapshot().phase).toBe('Interactive');
    advance(1);
    expect(viewer.snapshot().phase).toBe('Ended');
    blocked();
  });

  it.each([
    { origin: null }, { origin: undefined }, { origin: viewerOrigin + '.invalid' },
    { url: handshake.url + '?grant=fixture' }, { protocol: 'other' }, { owner: 'student' },
  ])('rejects an invalid handshake %j', change => {
    const { viewer } = fixture();
    expect(() => viewer.open({ ...handshake, ...change })).toThrow();
  });

  it('binds the dashboard request to the owner, login, popup, origin, correlation and version', () => {
    const { viewer, login, socket, popup, issue } = fixture();
    for (const change of [{ owner: 'peer' }, { session: 'different' }]) {
      expect(() => viewer.issue({ ...login, ...change }, socket, popup, viewerOrigin, 'handshake', 1)).toThrow();
    }
    expect(() => viewer.issue(login, socket, {}, viewerOrigin, 'handshake', 1)).toThrow();
    expect(() => viewer.issue(login, socket, popup, 'null', 'handshake', 1)).toThrow();
    expect(() => viewer.issue(login, socket, popup, viewerOrigin, 'stale', 1)).toThrow();
    expect(() => issue(0)).toThrow();
    expect(viewer.snapshot().version).toBe(1);
  });

  it('requires recent sign-in at reservation and issuance', () => {
    expect(() => fixture(300_000)).toThrow();
    const { advance, issue } = fixture(299_999);
    advance(1);
    expect(issue).toThrow();
  });

  it('rejects copied grants on another socket or a forged handle, allowing only the original', () => {
    const { viewer, socket, issue, open } = fixture();
    const other = open();
    expect(open).toThrow();
    const wire = attach(issue());
    expect(() => viewer.redeem(other, wire)).toThrow();
    expect(() => viewer.redeem({ ...socket }, wire)).toThrow();
    viewer.redeem(socket, wire);
    expect(() => viewer.redeem(socket, wire)).toThrow();
    expect(open).toThrow();
    viewer.acknowledge(viewer.generation);
    expect(() => viewer.input(other, pointer())).toThrow();
    viewer.input(socket, pointer());
    expect(viewer.snapshot().inputs).toBe(1);
  });

  it('consumes the first message even on malformed attachment', () => {
    for (const invalid of ['{', pointer(), ' '.repeat(1025), attach('invalid')]) {
      const { viewer, socket, issue } = fixture();
      const grant = issue();
      expect(() => viewer.redeem(socket, invalid)).toThrow('Viewer unavailable');
      expect(() => viewer.redeem(socket, attach(grant))).toThrow();
    }
  });

  it('expires the pending socket even when its grant was issued later', () => {
    const { viewer, socket, advance, issue } = fixture();
    advance(29_999);
    const grant = issue();
    advance(1);
    expect(() => viewer.redeem(socket, attach(grant))).toThrow();
  });

  it('rejects a superseded binding without consuming the replacement', () => {
    const { viewer, socket, open, login, popup, issue } = fixture();
    const first = issue();
    const other = open();
    const replacement = viewer.issue(login, other, popup, viewerOrigin, 'handshake', 2);
    expect(() => viewer.redeem(socket, attach(first))).toThrow();
    viewer.redeem(other, attach(replacement));
    expect(viewer.snapshot().phase).toBe('Interactive');
  });

  it('allows no media before redemption or relay acknowledgment and fails closed on lost acknowledgment', () => {
    const { viewer, socket, issue, blocked, advance } = fixture();
    blocked();
    viewer.redeem(socket, attach(issue()));
    blocked();
    advance(30_000);
    expect(() => viewer.acknowledge(viewer.generation)).toThrow();
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it('denies a relay from a different generation', () => {
    const { viewer, issue, socket, blocked } = fixture();
    viewer.redeem(socket, attach(issue()));
    expect(() => viewer.acknowledge('old')).toThrow();
    blocked();
  });

  it('drops pending and displayed frames at freeze and requires separate dashboard consent', () => {
    const { viewer, login, connect, frame, blocked } = fixture();
    connect();
    viewer.offer(frame());
    viewer.offer(frame(2));
    viewer.flush();
    expect(viewer.snapshot().displayed).toBe(2);
    viewer.offer(frame(3));
    viewer.freeze(true, true);
    blocked();
    const { version } = viewer.snapshot();
    expect(() => viewer.confirm({ ...login, owner: 'peer' }, version, true)).toThrow();
    expect(() => viewer.confirm(login, version, false)).toThrow();
    expect(() => viewer.confirm(login, version - 1, true)).toThrow();
    viewer.confirm(login, version, true);
    expect(viewer.snapshot().phase).toBe('Reading');
    blocked();
  });

  it.each([[false, true], [true, false]])('ends on missing freeze acknowledgment %s %s', (relay, gateway) => {
    const { viewer, connect, blocked } = fixture();
    connect();
    expect(() => viewer.freeze(relay, gateway)).toThrow();
    expect(viewer.snapshot().phase).toBe('Ended');
    blocked();
  });

  it.each([
    { x: 1280 }, { y: -1 }, { viewport: 2 }, { version: 1 }, { type: 'confirm' },
    { sequence: 3 }, { clipboard: 'fixture' }, { type: 'script' },
  ])('discards invalid input %j', change => {
    const { viewer, connect, socket } = fixture();
    connect();
    expect(() => viewer.input(socket, pointer(1, change))).toThrow();
    expect(viewer.snapshot()).toMatchObject({ phase: 'Ended', inputs: 0 });
  });

  it.each([{ width: 1281 }, { height: 801 }, { bytes: 1048577 }, { codec: 'unknown' },
    { viewport: 2 }, { generation: 'stale' }, { sequence: 1 },
  ])('never forwards stale or malformed frames %j', change => {
    const { viewer, connect, frame, blocked } = fixture();
    connect();
    viewer.offer(frame());
    expect(() => viewer.offer({ ...frame(2), ...change })).toThrow();
    blocked();
  });

  it('enforces independent input and frame budgets over a rolling second', () => {
    const a = fixture();
    a.connect();
    for (let n = 1; n <= 120; n++) a.viewer.input(a.socket, pointer(n));
    expect(() => a.viewer.input(a.socket, pointer(121))).toThrow();
    const b = fixture();
    b.connect();
    for (let n = 1; n <= 10; n++) b.viewer.offer(b.frame(n));
    b.advance(1000);
    for (let n = 11; n <= 20; n++) b.viewer.offer(b.frame(n));
    expect(() => b.viewer.offer(b.frame(21))).toThrow();
    b.blocked();
  });

  it('rejects duplicate input and oversized control messages', () => {
    for (const wire of [pointer(), ' '.repeat(4096) + pointer(2)]) {
      const { viewer, connect, socket } = fixture();
      connect();
      viewer.input(socket, pointer());
      expect(() => viewer.input(socket, wire)).toThrow();
      expect(viewer.snapshot().inputs).toBe(1);
    }
  });

  it('invalidates a pending grant when the login is revoked', () => {
    const { viewer, login, socket, issue } = fixture();
    const grant = issue();
    login.active = false;
    expect(() => viewer.redeem(socket, attach(grant))).toThrow();
  });

  it('stops on observed disconnect and ignores an in-flight renewal', () => {
    const { viewer, connect, frame, blocked } = fixture();
    connect();
    viewer.offer(frame());
    const request = viewer.beginRenewal();
    viewer.stop();
    expect(() => viewer.acceptRenewal(request)).toThrow();
    blocked();
  });

  it('rejects renewal after server logout', () => {
    const { viewer, login, connect, blocked } = fixture();
    connect();
    const request = viewer.beginRenewal();
    login.active = false;
    expect(() => viewer.acceptRenewal(request)).toThrow();
    blocked();
  });

  it('bounds silent partition access from the request time, not the response time', () => {
    const { viewer, login, connect, advance, frame, blocked } = fixture();
    connect();
    advance(10_000);
    const request = viewer.beginRenewal();
    advance(15_000);
    viewer.acceptRenewal(request);
    login.active = false; // No notification or further renewal reaches the gateway.
    advance(14_999);
    viewer.offer(frame());
    advance(1);
    blocked();
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it('keeps a frozen session authorized without restoring input or extending inactivity', () => {
    const { viewer, connect, advance, blocked } = fixture();
    connect();
    const beforeFreeze = viewer.beginRenewal();
    viewer.freeze(true, true);
    expect(() => viewer.acceptRenewal(beforeFreeze)).toThrow();
    for (let i = 0; i < 11; i++) {
      advance(10_000);
      viewer.acceptRenewal(viewer.beginRenewal());
      expect(viewer.snapshot().phase).toBe('Frozen');
      blocked();
    }
    advance(10_000);
    expect(viewer.snapshot().phase).toBe('Ended');
  });

  it('prevents confirmation after logout while the viewer is frozen', () => {
    const { viewer, login, connect, blocked } = fixture();
    connect();
    viewer.freeze(true, true);
    login.active = false;
    expect(() => viewer.confirm(login, viewer.snapshot().version, true)).toThrow();
    expect(viewer.snapshot().phase).toBe('Ended');
    blocked();
  });

  it('blocks both directions at exactly 30 seconds of authority silence', () => {
    const { viewer, connect, login, frame, socket, advance, blocked } = fixture();
    connect();
    login.active = false;
    advance(29_999);
    viewer.input(socket, pointer());
    viewer.offer(frame());
    viewer.flush();
    expect(viewer.snapshot().displayed).toBe(1);
    advance(1);
    blocked();
    expect(viewer.snapshot()).toMatchObject({ phase: 'Ended', inputs: 1 });
  });

  it('admits one winner when two redemptions compete', async () => {
    const { viewer, socket, issue } = fixture();
    const wire = attach(issue());
    const results = await Promise.allSettled([1, 2].map(() => Promise.resolve().then(() => viewer.redeem(socket, wire))));
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    viewer.acknowledge(viewer.generation);
    viewer.input(socket, pointer());
    expect(viewer.snapshot().inputs).toBe(1);
  });

  it('rejects reordered, duplicated and expired renewals', () => {
    const { viewer, connect, advance, blocked } = fixture();
    connect();
    const stale = viewer.beginRenewal();
    advance(10_000);
    const current = viewer.beginRenewal();
    expect(() => viewer.acceptRenewal(stale)).toThrow();
    viewer.acceptRenewal(current);
    expect(() => viewer.acceptRenewal(current)).toThrow();
    const late = viewer.beginRenewal();
    advance(30_000);
    expect(() => viewer.acceptRenewal(late)).toThrow();
    blocked();
  });
});
