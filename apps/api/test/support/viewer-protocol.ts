// Disconnected TASK-042F simulation. Object identity represents trusted channel
// handles. Only counters and frame numbers cross the mock relay.
import { z } from 'zod';
import { HandoffModel } from './handoff-model.js';

export const viewerOrigin = 'https://viewer.example.test';
const origin = 'https://portal.example.test';
const upgrade = z.object({
  origin: z.literal(viewerOrigin), url: z.literal('wss://gateway.example.test/view'),
  protocol: z.literal('scholaris.v1'),
}).strict();
const attach = z.object({ type: z.literal('attach'), grant: z.string().uuid() }).strict();
const sequence = z.number().int().positive().safe();
const pointer = z.object({
  type: z.literal('pointer'), sequence, version: sequence, viewport: z.literal(1),
  x: z.number().int().min(0).max(1279), y: z.number().int().min(0).max(799),
}).strict();
const frame = z.object({
  generation: z.string(), sequence, viewport: z.literal(1), codec: z.literal('jpeg'),
  width: z.number().int().positive().max(1280), height: z.number().int().positive().max(800),
  bytes: z.number().int().positive().max(1_048_576),
}).strict();

type Login = { owner: string; session: string; authenticatedAt: number | null; active: boolean; expiresAt?: number };
type Socket = { readonly id: number };
type Binding = { socket: Socket; version: number; generation: string };
const deny = (): never => { throw new Error('Viewer unavailable'); };

function parse<T>(schema: z.ZodType<T>, wire: string, limit: number): T {
  if (Buffer.byteLength(wire) > limit) return deny();
  try {
    return schema.parse(JSON.parse(wire));
  } catch {
    return deny();
  }
}

export class ViewerProtocol {
  private readonly lifecycle: HandoffModel;
  private readonly id: string;
  private readonly owner: string;
  private readonly loginId: string;
  readonly generation: string;
  private readonly pending = new Map<Socket, number>();
  private socketIndex = 0;
  private binding?: Binding;
  private connected?: Socket;
  private ready = false;
  private lease = 0;
  private renewal?: { started: number };
  private lastFrame = 0;
  private queued?: number;
  private displayed?: number;
  private inputs = 0;
  private readonly inputTimes: number[] = [];
  private readonly frameTimes: number[] = [];

  constructor(
    private readonly now: () => number,
    private readonly login: Login,
    private readonly popup: object,
    private readonly correlation: string,
  ) {
    this.owner = login.owner;
    this.loginId = login.session;
    this.lifecycle = new HandoffModel(now, new Map([['app', {
      owner: this.owner, pause: 'pause', policy: 'fixture', origin, verified: true,
      pausedExtraction: true, hasFields: false, approved: false, submitted: false,
    }]]), viewerOrigin, new Map([['fixture', origin]]));
    this.id = this.lifecycle.start(this.owner, this.fresh(), {
      application: 'app', pause: 'pause', key: 'start', consent: true,
    });
    this.generation = this.lifecycle.assignment()!;
  }

  private fresh() {
    if (this.login.authenticatedAt === null) return false;
    const age = this.now() - this.login.authenticatedAt;
    return this.login.active && age >= 0 && age < 300_000;
  }

  private authorized() {
    return this.login.active && this.login.owner === this.owner && this.login.session === this.loginId;
  }

  private state() {
    return this.lifecycle.status(this.owner, this.id);
  }

  private clear() {
    this.ready = false;
    this.displayed = this.queued = undefined;
  }

  stop() {
    this.clear();
    this.binding = this.connected = this.renewal = undefined;
    this.pending.clear();
    this.lifecycle.cancel(this.owner, this.id);
  }

  private violation(): never {
    this.stop();
    return deny();
  }

  // A silent partition delivers no stop event. Local time still fences both
  // directions even if the authority cannot notify this connection.
  tick() {
    const now = this.now();
    for (const [socket, deadline] of this.pending) {
      if (now >= deadline) {
        this.pending.delete(socket);
        if (this.binding?.socket === socket) this.binding = undefined;
      }
    }
    if (now >= (this.login.expiresAt ?? Infinity) || this.state().phase === 'Ended' ||
        (this.connected && now >= this.lease)) this.stop();
  }

  snapshot() {
    this.tick();
    const { phase, version } = this.state();
    return { phase, version, inputs: this.inputs, displayed: this.displayed, queued: this.queued };
  }

  open(handshake: unknown): Socket {
    this.tick();
    if (!upgrade.safeParse(handshake).success || this.pending.size >= 2 ||
        this.state().phase !== 'Reserved') return deny();
    const socket = Object.freeze({ id: ++this.socketIndex });
    this.pending.set(socket, Math.min(this.now() + 30_000, this.state().expires));
    return socket;
  }

  issue(actor: Login, socket: Socket, source: object, messageOrigin: string, nonce: string, version: number) {
    this.tick();
    if (!this.authorized() || !this.fresh() || actor.owner !== this.owner || actor.session !== this.loginId ||
        !this.pending.has(socket) || source !== this.popup || messageOrigin !== viewerOrigin ||
        nonce !== this.correlation || version !== this.state().version) return deny();
    const grant = this.lifecycle.grant(this.owner, this.id, version);
    this.binding = { socket, version: this.state().version, generation: this.generation };
    return grant;
  }

  redeem(socket: Socket, wire: string) {
    this.tick();
    // Every pending socket gets exactly one first client message.
    if (!this.pending.delete(socket)) return deny();
    const binding = this.binding;
    if (binding?.socket !== socket) return deny();
    this.binding = undefined;
    if (!this.authorized() || binding.version !== this.state().version) return this.violation();
    const message = parse(attach, wire, 1024);
    try {
      this.lifecycle.attach(binding.generation, viewerOrigin, message.grant);
    } catch {
      return deny();
    }
    this.pending.clear();
    this.connected = socket;
    this.lease = Math.min(this.now() + 30_000, this.state().expires);
  }

  acknowledge(generation: string) {
    this.tick();
    if (!this.connected || this.ready || generation !== this.generation ||
        this.state().phase !== 'Interactive' || !this.authorized()) return this.violation();
    this.ready = true;
  }

  private live() {
    this.tick();
    if (!this.ready || this.state().phase !== 'Interactive') return deny();
  }

  private rate(times: number[], limit: number) {
    const now = this.now();
    while (times.length && times[0] <= now - 1000) times.shift();
    if (times.length >= limit) return this.violation();
    times.push(now);
  }

  input(socket: Socket, wire: string) {
    this.live();
    if (socket !== this.connected) return deny();
    try {
      const event = parse(pointer, wire, 4096);
      if (event.version !== this.state().version) return this.violation();
      this.rate(this.inputTimes, 120);
      this.lifecycle.input(this.generation, event.sequence);
      this.inputs++;
    } catch {
      return this.violation();
    }
  }

  offer(header: unknown) {
    this.live();
    const parsed = frame.safeParse(header);
    if (!parsed.success || parsed.data.generation !== this.generation ||
        parsed.data.sequence <= this.lastFrame) return this.violation();
    this.rate(this.frameTimes, 10);
    this.queued = this.lastFrame = parsed.data.sequence;
  }

  flush() {
    this.live();
    if (this.queued !== undefined) this.displayed = this.queued;
    this.queued = undefined;
  }

  beginRenewal() {
    this.tick();
    // Frozen viewers still need authority heartbeats while awaiting consent.
    // Renewal never reopens the media channel or extends the idle deadline.
    if (!this.connected || (!this.ready && this.state().phase !== 'Frozen')) return deny();
    this.renewal = Object.freeze({ started: this.now() });
    return this.renewal;
  }

  acceptRenewal(request: { started: number }) {
    this.tick();
    if (!this.connected || this.renewal !== request) return deny();
    if (!this.authorized()) return this.violation();
    this.renewal = undefined;
    this.lease = Math.min(request.started + 30_000, this.state().expires);
    this.lifecycle.heartbeat(this.generation);
  }

  freeze(relayStopped: boolean, gatewayCleared: boolean) {
    this.live();
    this.clear();
    this.renewal = undefined;
    if (!relayStopped || !gatewayCleared) return this.violation();
    this.lifecycle.freeze(this.generation, origin, 'document');
  }

  confirm(actor: Login, version: number, consent: boolean) {
    this.tick();
    if (!this.authorized()) return this.violation();
    if (actor.owner !== this.owner || actor.session !== this.loginId) return deny();
    this.lifecycle.confirm(this.owner, this.id, version, consent, 'document');
    this.renewal = undefined;
  }

  // Simulate the authority's conditional commit after sandbox destruction.
  finish() {
    this.tick();
    if (!this.authorized() || this.state().phase !== 'Reading') return this.violation();
    this.lifecycle.finish(this.generation, 'document', { field: 'student_name' }, true);
    this.connected = undefined;
  }
}
