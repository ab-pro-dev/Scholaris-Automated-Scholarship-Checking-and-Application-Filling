// TASK-042A. Single-process reference model only. Each synchronous method models
// one atomic operation. It has no transport, datastore or browser integration.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export interface Candidate {
  owner: string;
  pause: string;
  policy: string;
  origin: string;
  verified: boolean;
  pausedExtraction: boolean;
  hasFields: boolean;
  approved: boolean;
  submitted: boolean;
}

type Phase = 'Reserved' | 'Interactive' | 'Frozen' | 'Reading' | 'Complete' | 'Ended';
type Reason = 'cancelled' | 'disconnected' | 'revoked' | 'expired' | 'idle' | 'heartbeat' | 'invalid' | 'teardown';
type Session = {
  id: string;
  application: string;
  owner: string;
  pause: string;
  policy: string;
  origin: string;
  assignment: string;
  phase: Phase;
  version: number;
  expires: number;
  heartbeatDue?: number;
  idleDue?: number;
  grant?: { token: string; expires: number };
  sequence: number;
  document?: string;
  reason?: Reason;
};

const startRequest = z.object({
  application: z.string().min(1), pause: z.string().min(1),
  key: z.string().min(1).max(100), consent: z.literal(true),
}).strict();

// Only synthetic identifiers cross the simulated sandbox boundary.
const result = z.object({ field: z.literal('student_name') }).strict();
const unavailable = () => new Error('Handoff unavailable');
const terminal = (s: Session) => s.phase === 'Ended' || s.phase === 'Complete';

export class HandoffModel {
  private readonly sessions = new Map<string, Session>();
  private readonly requests = new Map<string, Session>();
  private slot?: Session;
  readonly commits = new Map<string, string>();

  constructor(
    private readonly now: () => number,
    private readonly candidates: Map<string, Candidate>,
    private readonly viewerOrigin: string,
    private readonly policies: ReadonlyMap<string, string>,
  ) {}

  private eligible(app: string, owner: string, pause: string) {
    const c = this.candidates.get(app);
    return c && c.owner === owner && c.pause === pause && c.verified && c.pausedExtraction &&
      !c.hasFields && !c.approved && !c.submitted && c.origin.startsWith('https://') &&
      this.policies.get(c.policy) === c.origin ? c : undefined;
  }

  start(owner: string, recentlyAuthenticated: boolean, request: unknown) {
    const input = startRequest.parse(request);
    this.tick();
    if (!recentlyAuthenticated) throw unavailable();
    const key = JSON.stringify([owner, input.key]);
    const previous = this.requests.get(key);
    if (previous) {
      if (previous.application !== input.application || previous.pause !== input.pause ||
          this.candidates.get(input.application)?.owner !== owner) throw unavailable();
      return previous.id;
    }
    const c = this.eligible(input.application, owner, input.pause);
    if (!c || this.slot) throw unavailable();
    const session: Session = {
      id: randomUUID(), assignment: randomUUID(), owner, application: input.application,
      pause: c.pause, policy: c.policy, origin: c.origin, phase: 'Reserved',
      version: 1, sequence: 0, expires: this.now() + 600_000,
    };
    this.slot = session;
    this.sessions.set(session.id, session);
    this.requests.set(key, session);
    return session.id;
  }

  // A public retry and a private start must consume the same pause exclusively.
  publicRetry(owner: string, application: string, pause: string) {
    this.tick();
    const c = this.eligible(application, owner, pause);
    if (!c || this.slot?.application === application) throw unavailable();
    c.pausedExtraction = false;
  }

  private owned(owner: string, id: string) {
    this.tick();
    const s = this.sessions.get(id);
    if (!s || s.owner !== owner || this.candidates.get(s.application)?.owner !== owner) throw unavailable();
    return s;
  }

  status(owner: string, id: string) {
    const s = this.owned(owner, id);
    return {
      phase: s.phase, version: s.version, origin: s.origin, expires: s.expires, reason: s.reason,
      warning: !terminal(s) && s.idleDue !== undefined && this.now() >= s.idleDue - 30_000,
    };
  }

  grant(owner: string, id: string, version: number) {
    const s = this.owned(owner, id);
    if (s.phase !== 'Reserved' || s.version !== version) throw unavailable();
    s.grant = { token: randomUUID(), expires: this.now() + 30_000 };
    s.version++;
    return s.grant.token;
  }

  // Only the trusted supervisor can see the assignment, never the viewer.
  assignment() {
    return this.slot?.assignment;
  }

  private assigned(assignment: string, phase?: Phase) {
    this.tick();
    const s = this.slot;
    if (!s || s.assignment !== assignment || terminal(s) || (phase && s.phase !== phase)) throw unavailable();
    return s;
  }

  attach(assignment: string, origin: string, token: string) {
    const s = this.assigned(assignment, 'Reserved');
    if (origin !== this.viewerOrigin || !s.grant || token !== s.grant.token ||
        this.now() >= s.grant.expires) throw unavailable();
    delete s.grant;
    s.phase = 'Interactive';
    s.version++;
    s.idleDue = this.now() + 120_000;
    s.heartbeatDue = this.now() + 30_000;
  }

  heartbeat(assignment: string) {
    const s = this.assigned(assignment);
    if (s.phase === 'Reserved') throw unavailable();
    s.heartbeatDue = this.now() + 30_000;
  }

  input(assignment: string, sequence: number) {
    const s = this.assigned(assignment, 'Interactive');
    if (!Number.isSafeInteger(sequence) || sequence !== s.sequence + 1) throw unavailable();
    s.sequence = sequence;
    s.idleDue = this.now() + 120_000;
  }

  freeze(assignment: string, origin: string, document: string) {
    const s = this.assigned(assignment, 'Interactive');
    if (origin !== s.origin || !document) return this.reject(s);
    s.document = document;
    s.phase = 'Frozen';
    s.version++;
  }

  confirm(owner: string, id: string, version: number, consent: boolean, currentDocument: string) {
    const s = this.owned(owner, id);
    if (s.phase !== 'Frozen' || version !== s.version || consent !== true) throw unavailable();
    if (s.document !== currentDocument) return this.reject(s);
    s.phase = 'Reading';
    s.version++;
  }

  // Supervisor attests destruction and delivers the bounded result in one step.
  finish(assignment: string, document: string, data: unknown, destroyed: boolean) {
    const s = this.assigned(assignment, 'Reading');
    if (!destroyed) return this.reject(s, 'teardown');
    this.slot = undefined;
    const parsed = result.safeParse(data);
    if (document !== s.document || !parsed.success) return this.reject(s);
    const c = this.candidates.get(s.application)!;
    c.hasFields = true;
    c.pausedExtraction = false;
    this.commits.set(s.application, parsed.data.field);
    s.phase = 'Complete';
    s.version++;
    delete s.document;
  }

  cancel(owner: string, id: string) {
    this.end(this.owned(owner, id), 'cancelled');
  }

  revoke(assignment: string, reason: 'disconnected' | 'revoked') {
    this.end(this.assigned(assignment), reason);
  }

  destroyed(assignment: string) {
    if (this.slot?.assignment !== assignment || this.slot.phase !== 'Ended') throw unavailable();
    this.slot = undefined;
  }

  private reject(s: Session, reason: Reason = 'invalid'): never {
    this.end(s, reason);
    throw unavailable();
  }

  private end(s: Session, reason: Reason) {
    if (terminal(s)) return;
    s.phase = 'Ended';
    s.version++;
    s.reason = reason;
    delete s.grant;
    delete s.document;
    // Keep the slot quarantined until the supervisor acknowledges destruction.
  }

  tick() {
    const s = this.slot;
    if (!s || terminal(s)) return;
    const c = this.eligible(s.application, s.owner, s.pause);
    const now = this.now();
    if (!c || c.policy !== s.policy || c.origin !== s.origin) this.end(s, 'revoked');
    else if (now >= s.expires) this.end(s, 'expired');
    else if (s.heartbeatDue !== undefined && now >= s.heartbeatDue) this.end(s, 'heartbeat');
    else if (s.idleDue !== undefined && now >= s.idleDue) this.end(s, 'idle');
  }
}
