import { describe, expect, it } from 'vitest';
import { HandoffModel, type Candidate } from './support/handoff-model.js';

const portal = 'https://portal.example.test';
const viewer = 'https://viewer.example.test';
const request = { application: 'app', pause: 'pause', key: 'start', consent: true };
const metadata = { field: 'student_name' };

function fixture() {
  let now = 0;
  const candidate: Candidate = {
    owner: 'student', pause: 'pause', origin: portal, policy: 'v1', verified: true,
    pausedExtraction: true, approved: false, submitted: false, hasFields: false,
  };
  const model = new HandoffModel(() => now, new Map([
    ['app', candidate], ['other', { ...candidate, owner: 'peer' }],
  ]), viewer, new Map([['v1', portal], ['v2', portal]]));
  function advance(ms: number) { now += ms; model.tick(); }
  const start = () => model.start('student', true, request);
  function reserve() {
    const id = start();
    const slot = model.assignment()!;
    const status = () => model.status('student', id);
    const token = model.grant('student', id, status().version);
    const attach = () => model.attach(slot, viewer, token);
    const freeze = () => model.freeze(slot, portal, 'doc');
    const confirm = () => model.confirm('student', id, status().version, true, 'doc');
    const finish = () => model.finish(slot, 'doc', metadata, true);
    return { id, slot, status, token, attach, freeze, confirm, finish };
  }
  return { candidate, model, advance, start, reserve };
}

describe('TASK-042A simulated handoff', () => {
  it.each([
    { owner: 'peer' }, { pause: 'newer' }, { verified: false }, { pausedExtraction: false },
    { approved: true }, { submitted: true }, { hasFields: true }, { policy: 'unknown' },
    { origin: 'https://other.example.test' }, { origin: 'http://portal.example.test' },
  ])('denies ineligible start %j', change => {
    const { candidate, model, start } = fixture();
    Object.assign(candidate, change);
    expect(start).toThrow();
    expect(model.assignment()).toBeUndefined();
  });

  it('requires recent authentication, consent and a strict request', () => {
    const { model } = fixture();
    expect(() => model.start('student', false, request)).toThrow();
    for (const change of [{ consent: false }, { key: '' }, { password: 'synthetic' }]) {
      expect(() => model.start('student', true, { ...request, ...change })).toThrow();
    }
  });

  it('deduplicates starts, binds the request key and enforces capacity', () => {
    const { model, start } = fixture();
    const id = start();
    expect(start()).toBe(id);
    expect(() => model.start('student', true, { ...request, key: 'new' })).toThrow();
    expect(() => model.start('peer', true, { ...request, application: 'other' })).toThrow();
    model.cancel('student', id);
    model.destroyed(model.assignment()!);
    expect(start()).toBe(id);
    expect(model.assignment()).toBeUndefined();
    expect(() => model.start('student', true, { ...request, pause: 'different' })).toThrow();
  });

  it('denies foreign access uniformly without consuming the owner grant', () => {
    const { model, reserve } = fixture();
    const { id, attach, status } = reserve();
    for (const action of [
      () => model.status('peer', id), () => model.status('student', 'unknown'),
      () => model.grant('peer', id, 2), () => model.cancel('peer', id),
      () => model.confirm('peer', id, 2, true, 'doc'),
    ]) expect(action).toThrow('Handoff unavailable');
    expect(Object.keys(status()).sort()).toEqual(['expires', 'origin', 'phase', 'reason', 'version', 'warning']);
    attach();
    expect(status().phase).toBe('Interactive');
  });

  it('binds grants to assignment, exact origin, version and one viewer', () => {
    const { model, reserve } = fixture();
    const { id, slot, token, attach } = reserve();
    expect(() => model.attach('other', viewer, token)).toThrow();
    expect(() => model.attach(slot, viewer + '.invalid', token)).toThrow();
    expect(() => model.grant('student', id, 1)).toThrow();
    const replacement = model.grant('student', id, 2);
    expect(attach).toThrow();
    model.attach(slot, viewer, replacement);
    expect(() => model.attach(slot, viewer, replacement)).toThrow();
    expect(() => model.grant('student', id, 4)).toThrow();
  });

  it('expires a grant at 30 seconds and accepts a fresh grant', () => {
    const { model, advance, reserve } = fixture();
    const { id, slot, attach } = reserve();
    advance(30_000);
    expect(attach).toThrow();
    model.attach(slot, viewer, model.grant('student', id, 2));
  });

  it('freezes input, requires explicit current confirmation and commits only once', () => {
    const { model, reserve, candidate } = fixture();
    const { id, slot, attach, freeze, confirm, finish, status } = reserve();
    attach();
    model.input(slot, 1);
    for (const seq of [1, 3, 1.5]) expect(() => model.input(slot, seq)).toThrow();
    expect(confirm).toThrow();
    freeze();
    expect(() => model.input(slot, 2)).toThrow();
    expect(() => model.confirm('student', id, status().version, false, 'doc')).toThrow();
    expect(() => model.confirm('student', id, status().version - 1, true, 'doc')).toThrow();
    expect(finish).toThrow();
    confirm();
    expect(confirm).toThrow();
    expect(model.commits.size).toBe(0);
    finish();
    expect(finish).toThrow();
    model.cancel('student', id);
    expect(status().phase).toBe('Complete');
    expect(model.commits.get('app')).toBe('student_name');
    expect(candidate).toMatchObject({ hasFields: true, pausedExtraction: false, approved: false, submitted: false });
  });

  it.each(['Reserved', 'Interactive', 'Frozen', 'Reading'])('cancels %s and fences late events', phase => {
    const { model, reserve } = fixture();
    const { id, slot, attach, freeze, confirm, finish, status } = reserve();
    if (phase !== 'Reserved') attach();
    if (phase === 'Frozen' || phase === 'Reading') freeze();
    if (phase === 'Reading') confirm();
    expect(status().phase).toBe(phase);
    model.cancel('student', id);
    model.cancel('student', id);
    for (const action of [attach, freeze, confirm, finish, () => model.input(slot, 1)]) expect(action).toThrow();
    expect(status().reason).toBe('cancelled');
    expect(model.commits.size).toBe(0);
    expect(() => model.start('student', true, { ...request, key: 'next' })).toThrow();
    model.destroyed(slot);
    model.start('student', true, { ...request, key: 'next' });
    expect(model.assignment()).not.toBe(slot);
    expect(() => model.destroyed(slot)).toThrow();
    expect(finish).toThrow();
  });

  it.each(['revoked', 'disconnected'] as const)('ends immediately when %s', reason => {
    const { model, reserve } = fixture();
    const { slot, attach, status } = reserve();
    attach();
    model.revoke(slot, reason);
    expect(status().reason).toBe(reason);
    expect(() => model.input(slot, 1)).toThrow();
  });

  it('expires on the third missed heartbeat even if the viewer sends input', () => {
    const { model, advance, reserve } = fixture();
    const { slot, attach, status } = reserve();
    attach();
    advance(29_999);
    model.input(slot, 1);
    advance(1);
    expect(() => model.heartbeat(slot)).toThrow();
    expect(status().reason).toBe('heartbeat');
  });

  it('warns after 90 seconds and expires after 120 despite heartbeats', () => {
    const { model, advance, reserve } = fixture();
    const { slot, attach, status } = reserve();
    attach();
    for (let i = 1; i < 12; i++) {
      advance(10_000);
      model.heartbeat(slot);
      expect(status().warning).toBe(i >= 9);
    }
    advance(10_000);
    expect(status().reason).toBe('idle');
  });

  it('enforces ten minutes from reservation even with continuous activity', () => {
    const { model, advance, reserve } = fixture();
    const { slot, attach, status } = reserve();
    advance(10_000);
    attach();
    for (let i = 1; i < 59; i++) {
      advance(10_000);
      model.heartbeat(slot);
      model.input(slot, i);
    }
    advance(10_000);
    expect(status().reason).toBe('expired');
  });

  it.each([{ owner: 'peer' }, { policy: 'v2' }, { hasFields: true }, { approved: true }, { pause: 'new' }])(
    'rejects changes during reading %j', change => {
      const { model, candidate, reserve } = fixture();
      const { attach, freeze, confirm, finish } = reserve();
      attach(); freeze(); confirm();
      Object.assign(candidate, change);
      expect(finish).toThrow();
      expect(model.commits.size).toBe(0);
    }
  );

  it.each(['origin', 'document', 'late navigation', 'unexpected data', 'teardown'])('fails closed on %s', failure => {
    const { model, reserve } = fixture();
    const { id, slot, attach, freeze, confirm, status } = reserve();
    attach();
    if (failure === 'origin') {
      expect(() => model.freeze(slot, 'https://other.example.test', 'doc')).toThrow();
    } else {
      freeze();
      if (failure === 'document') {
        expect(() => model.confirm('student', id, status().version, true, 'new')).toThrow();
      } else {
        confirm();
        const fields = failure === 'unexpected data' ? { ...metadata, value: 'synthetic' } : metadata;
        expect(() => model.finish(slot, failure === 'late navigation' ? 'new' : 'doc', fields, failure !== 'teardown')).toThrow();
      }
    }
    expect(status().phase).toBe('Ended');
    expect(model.commits.size).toBe(0);
    if (failure === 'teardown') expect(model.assignment()).toBe(slot);
  });

  it('rejects an old grant even when the same student gets the next slot', () => {
    const { model, reserve } = fixture();
    const { id, slot, token } = reserve();
    model.cancel('student', id);
    model.destroyed(slot);
    const next = model.start('student', true, { ...request, key: 'again' });
    const fresh = model.grant('student', next, 1);
    const nextSlot = model.assignment()!;
    expect(() => model.attach(nextSlot, viewer, token)).toThrow();
    model.attach(nextSlot, viewer, fresh);
    expect(model.status('student', next).phase).toBe('Interactive');
  });

  it('discards an expired read even if destruction is later confirmed', () => {
    const { model, advance, reserve } = fixture();
    const { slot, attach, freeze, confirm, finish, status } = reserve();
    attach(); freeze(); confirm();
    advance(30_000);
    expect(finish).toThrow();
    expect(status().reason).toBe('heartbeat');
    model.destroyed(slot);
    expect(model.commits.size).toBe(0);
  });

  it('leaves a lost reservation unavailable until teardown is acknowledged', () => {
    const { model, advance, reserve } = fixture();
    const { slot, attach, status } = reserve();
    advance(600_000);
    expect(status().reason).toBe('expired');
    expect(attach).toThrow();
    const retry = () => model.publicRetry('student', 'app', 'pause');
    expect(retry).toThrow();
    model.destroyed(slot);
    retry();
  });

  it('allows only one redemption and one confirmation with the same version', async () => {
    const { model, reserve } = fixture();
    const { id, attach, freeze, status } = reserve();
    const compete = async (operation: () => void) => {
      const results = await Promise.allSettled([1, 2].map(() => Promise.resolve().then(operation)));
      expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    };
    await compete(attach);
    freeze();
    const version = status().version;
    await compete(() => model.confirm('student', id, version, true, 'doc'));
    expect(status().phase).toBe('Reading');
  });

  // Exercise both possible orders of competing atomic commands deterministically.
  it.each([true, false])('public retry and private reservation exclude each other, retry first %s', first => {
    const { model, start } = fixture();
    const retry = () => model.publicRetry('student', 'app', 'pause');
    const [winner, loser] = first ? [retry, start] : [start, retry];
    winner();
    expect(loser).toThrow();
  });
});
