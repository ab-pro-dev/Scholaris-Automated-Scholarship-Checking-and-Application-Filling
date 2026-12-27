// Disconnected model. Tests choose lock order, server commits and reply delivery.
// Numbers stand in for opaque revisions. No browser storage or API is used.
type Mode = 'jwt' | 'cookie';
type Phase = 'active' | 'pending' | 'offline' | 'signin' | 'logout' | 'out';
type Reply = 'success' | 'rejected' | 'lost';
type Tab = 'A' | 'B';
type Ticket = {
  tab: Tab;
  login: number;
  revision: number;
  operation: number;
  stage: 'queued' | 'held' | 'sent' | 'committed' | 'done';
};

export class TabCoordination {
  readonly state = { version: 1, login: 1, revision: 0, phase: 'active' as Phase, operation: 0 };
  readonly messages: string[] = [];
  readonly attempts: Tab[] = [];
  readonly reads: Tab[] = [];
  readonly local = { A: { login: 1, visible: true }, B: { login: 1, visible: true } };
  readonly revoked = new Set<string>();
  readonly queue: Ticket[] = [];
  holder?: Ticket;
  storage = true;
  locks = true;
  channel = true;
  storageEvents = true;
  online = true;
  sid = 'synthetic-session';
  bearer = 'synthetic-bearer';
  pendingLogout?: string;
  serverRotation = 0;
  private sequence = 0;
  private cancelled?: number;

  constructor(readonly mode: Mode) {}

  // Model a fresh page with only the coordination record and pending logout hint.
  // The synthetic cookie identity is supplied by the simulated server.
  reopen(sid: string) {
    const page = new TabCoordination(this.mode);
    Object.assign(page.state, this.state);
    page.sid = sid;
    page.pendingLogout = this.pendingLogout;
    page.sequence = this.state.operation;
    page.observe('A');
    page.observe('B');
    return page;
  }

  // A signal never carries identity. Even a delayed signal reads the latest state.
  observe(tab: Tab) {
    const local = this.local[tab];
    if (!this.storage || local.login !== this.state.login ||
        this.cancelled === local.login || ['signin', 'logout', 'out'].includes(this.state.phase)) {
      local.visible = false;
    }
    local.login = this.state.login;
  }

  private publish(tab: Tab) {
    this.observe(tab);
    if (this.channel) this.messages.push('session-changed');
    if (this.channel || this.storageEvents) this.observe(tab === 'A' ? 'B' : 'A');
  }

  // Models a 401 for a request already sent. Only a GET is eligible for replay.
  rejected(tab: Tab, method = 'GET', original = this.local[tab].login): Ticket | undefined {
    this.observe(tab);
    if (original !== this.state.login || method !== 'GET' || !this.storage ||
        (!this.channel && !this.storageEvents) || this.state.phase === 'logout' ||
        this.state.phase === 'out' || this.state.phase === 'signin') return;
    if (!this.locks && this.mode === 'cookie') return;
    const ticket: Ticket = {
      tab, login: original, revision: this.state.revision,
      operation: ++this.sequence, stage: 'queued',
    };
    this.queue.push(ticket);
    return ticket;
  }

  acquire(ticket: Ticket) {
    if (this.queue[0] !== ticket || (this.locks && this.holder)) return false;
    this.queue.shift();
    if (!this.storage || ticket.login !== this.state.login || this.cancelled === ticket.login ||
        this.state.phase !== 'active') {
      ticket.stage = 'done';
      return false;
    }
    if (this.mode === 'jwt' && ticket.revision !== this.state.revision) {
      ticket.stage = 'done';
      this.reads.push(ticket.tab);
      return false;
    }
    ticket.stage = 'held';
    if (this.locks) this.holder = ticket;
    return true;
  }

  dispatch(ticket: Ticket) {
    if (ticket.stage !== 'held') return false;
    this.observe(ticket.tab);
    if (!this.storage || this.cancelled === ticket.login || ticket.login !== this.state.login) {
      this.release(ticket);
      return false;
    }
    if (this.locks) {
      this.state.operation = ticket.operation;
      this.state.phase = 'pending';
    }
    ticket.stage = 'sent';
    this.attempts.push(ticket.tab);
    return true;
  }

  commit(ticket: Ticket) {
    if (ticket.stage !== 'sent') throw new Error('No request in flight');
    ticket.stage = 'committed';
    if (this.mode === 'cookie') this.serverRotation++;
  }

  private release(ticket: Ticket) {
    if (this.holder === ticket) this.holder = undefined;
    ticket.stage = 'done';
  }

  reply(ticket: Ticket, outcome: Reply) {
    if (ticket.stage !== 'sent' && ticket.stage !== 'committed') return;
    if (outcome === 'success' && ticket.stage === 'sent') this.commit(ticket);
    this.release(ticket);
    if (!this.storage || ticket.login !== this.state.login || this.cancelled === ticket.login ||
        (this.locks && ticket.operation !== this.state.operation) ||
        (!this.locks && ticket.revision !== this.state.revision)) return;
    if (outcome === 'success') {
      this.state.revision++;
      this.state.phase = 'active';
      this.reads.push(ticket.tab);
    } else if (outcome === 'rejected') {
      this.state.login++;
      this.state.phase = 'out';
    } else {
      this.state.phase = this.mode === 'cookie' ? 'signin' : 'offline';
    }
    this.publish(ticket.tab);
  }

  timeout(ticket: Ticket) {
    const index = this.queue.indexOf(ticket);
    if (index >= 0) {
      this.queue.splice(index, 1);
      ticket.stage = 'done';
    }
  }

  close(ticket: Ticket) {
    if (ticket.stage === 'queued') return this.timeout(ticket);
    // The surviving tab sees the pending marker, not the server's commit status.
    if (this.holder === ticket) this.holder = undefined;
    if (this.state.phase === 'pending' && this.state.operation === ticket.operation) {
      this.state.phase = this.mode === 'cookie' ? 'signin' : 'offline';
      this.publish(ticket.tab);
    }
    ticket.stage = 'done';
  }

  retryAfterVerification(login: number) {
    if (this.state.phase === 'offline' && this.state.login === login &&
        this.storage && this.online && !this.holder && !this.queue.length) this.state.phase = 'active';
  }

  logout(tab: Tab) {
    const login = this.local[tab].login;
    this.local[tab].visible = false;
    if (login !== this.state.login) return;
    this.cancelled = login;
    this.state.phase = 'logout';
    if (this.mode === 'cookie') this.pendingLogout = this.sid;
    this.publish(tab);
    this.finishLogout(this.sid);
  }

  finishLogout(expected: string) {
    if (this.holder || !this.storage || this.state.phase !== 'logout' || expected !== this.sid) return;
    if (this.mode === 'cookie') {
      if (!this.online || this.pendingLogout !== expected) return;
      this.revoked.add(expected);
    }
    this.pendingLogout = undefined;
    this.state.login++;
    this.state.phase = 'out';
    this.publish('A');
  }

  replace(tab: Tab, sid: string, bearer: string) {
    if (!this.storage || this.holder || (!this.locks && this.mode === 'cookie')) return false;
    this.state.login++;
    this.state.revision = 0;
    this.state.phase = 'active';
    this.sid = sid;
    this.bearer = bearer;
    this.pendingLogout = undefined;
    this.publish(tab);
    this.local[tab].visible = true;
    return true;
  }
}
