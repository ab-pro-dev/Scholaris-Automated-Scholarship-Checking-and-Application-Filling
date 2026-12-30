// Single-process model only. Symbols stand in for credentials. Each synchronous
// mutation represents one serialized transaction, including pending stop events.
import { ViewerProtocol } from './viewer-protocol.js';

type Role = 'student' | 'admin';
type Account = { epoch: number; disabled: boolean; role: Role };
type Login = {
  id: string;
  owner: string;
  epoch: number;
  authenticatedAt: number | null;
  expiresAt: number;
  revoked: boolean;
  current: symbol;
};
export type Credentials = { sid: string; access: symbol; refresh: symbol };
export class Offline extends Error {}
export class Denied extends Error {}

export class LoginSessions {
  available = true;
  private readonly accounts = new Map<string, Account>();
  private readonly sessions = new Map<string, Login>();
  private readonly access = new Map<symbol, { login: Login; expiresAt: number }>();
  private readonly refreshes = new Map<symbol, Login>();
  private readonly viewers = new Map<Login, Set<ViewerProtocol>>();
  private readonly stops = new Set<ViewerProtocol>();

  constructor(private readonly now: () => number, owners: string[]) {
    for (const owner of owners) this.accounts.set(owner, { epoch: 0, disabled: false, role: 'student' });
  }

  private reachable() {
    if (!this.available) throw new Offline();
  }

  private account(owner: string) {
    this.reachable();
    const account = this.accounts.get(owner);
    if (!account) throw new Denied();
    return account;
  }

  private active(login: Login) {
    const account = this.accounts.get(login.owner);
    return !!account && !account.disabled && login.epoch === account.epoch &&
      !login.revoked && this.now() < login.expiresAt;
  }

  // Capture the account epoch before the simulated provider or password check.
  prepare(owner: string, proof: number | null = this.now()) {
    const { epoch, disabled } = this.account(owner);
    if (disabled) throw new Denied();
    let completed = false;
    return (previousCookie?: symbol) => {
      const account = this.account(owner);
      if (completed || account.disabled || account.epoch !== epoch ||
          (proof !== null && proof > this.now())) throw new Denied();
      completed = true;
      const previous = previousCookie && this.refreshes.get(previousCookie);
      if (previous) this.revoke(previous);
      const login: Login = {
        id: 'login-' + (this.sessions.size + 1), owner, epoch, authenticatedAt: proof,
        expiresAt: this.now() + 7 * 86_400_000, revoked: false, current: Symbol(),
      };
      this.sessions.set(login.id, login);
      return this.issue(login);
    };
  }

  private issue(login: Login): Credentials {
    const access = Symbol();
    login.current = Symbol();
    this.refreshes.set(login.current, login);
    this.access.set(access, { login, expiresAt: Math.min(this.now() + 900_000, login.expiresAt) });
    return { sid: login.id, access, refresh: login.current };
  }

  private authenticate(credentials: Pick<Credentials, 'access' | 'sid'>) {
    this.reachable();
    const record = this.access.get(credentials.access);
    if (!record || record.login.id !== credentials.sid || this.now() >= record.expiresAt ||
        !this.active(record.login)) throw new Denied();
    return record.login;
  }

  identity(credentials: Credentials) {
    const login = this.authenticate(credentials);
    const isActive = () => this.available && this.active(login);
    return {
      owner: login.owner, session: login.id, authenticatedAt: login.authenticatedAt,
      expiresAt: login.expiresAt, role: this.account(login.owner).role,
      get active() { return isActive(); },
    };
  }

  list(credentials: Credentials) {
    const current = this.authenticate(credentials);
    return [...this.sessions.values()]
      .filter(login => login.owner === current.owner && this.active(login))
      .map(login => ({ id: login.id, current: login === current, expiresAt: login.expiresAt }));
  }

  refresh(handle: symbol) {
    this.reachable();
    const login = this.refreshes.get(handle);
    if (!login || !this.active(login)) throw new Denied();
    if (login.current !== handle) {
      this.revoke(login);
      throw new Denied();
    }
    return this.issue(login);
  }

  private revoke(login: Login) {
    if (login.revoked) return;
    login.revoked = true;
    for (const viewer of this.viewers.get(login) ?? []) this.stops.add(viewer);
  }

  logout(expected: string, refresh: symbol) {
    this.reachable();
    const login = this.refreshes.get(refresh);
    // A late logout may reference the predecessor of a just-rotated credential.
    if (!login || login.id !== expected) throw new Denied();
    this.revoke(login);
  }

  remove(credentials: Credentials, id: string) {
    const current = this.authenticate(credentials);
    const target = this.sessions.get(id);
    if (!target || target.owner !== current.owner) throw new Denied();
    if (target !== current && (current.authenticatedAt === null ||
        this.now() - current.authenticatedAt >= 300_000)) throw new Denied();
    this.revoke(target);
  }

  private revokeAll(owner: string) {
    this.account(owner).epoch++;
    for (const login of this.sessions.values()) if (login.owner === owner) this.revoke(login);
  }

  logoutAll(credentials: Credentials) {
    this.revokeAll(this.authenticate(credentials).owner);
  }

  setRole(owner: string, role: Role) {
    this.account(owner).role = role;
  }

  disable(owner: string, disabled: boolean) {
    this.account(owner).disabled = disabled;
    if (disabled) this.revokeAll(owner);
  }

  deleteAccount(owner: string) {
    this.revokeAll(owner);
    this.accounts.delete(owner);
  }

  viewer(credentials: Credentials, popup: object) {
    const login = this.authenticate(credentials);
    for (const [other, viewers] of this.viewers) {
      if (other.owner !== login.owner) continue;
      for (const existing of viewers) {
        const { phase } = existing.snapshot();
        if (phase !== 'Ended' && phase !== 'Complete') throw new Denied();
      }
    }
    const viewer = new ViewerProtocol(this.now, this.identity(credentials), popup, 'fixture');
    const attached = this.viewers.get(login) ?? new Set<ViewerProtocol>();
    attached.add(viewer);
    this.viewers.set(login, attached);
    return viewer;
  }

  // Delivery is intentionally separate to simulate a silent partition.
  deliverStops() {
    this.reachable();
    for (const viewer of this.stops) {
      viewer.stop();
      this.stops.delete(viewer);
    }
  }
}

// Browser-local response fence. A late response cannot restore a signed-out
// session or replace one belonging to a different account.
export class BrowserProfile {
  current?: Credentials;
  pendingLogout?: string;
  private generation = 0;

  signIn(credentials: Credentials) {
    this.generation++;
    this.pendingLogout = undefined;
    this.current = credentials;
  }

  beginRefresh() {
    const generation = this.generation;
    const original = this.current;
    if (!original) throw new Denied();
    return (reply: Credentials) => {
      if (this.generation !== generation || original !== this.current || reply.sid !== original.sid) return;
      this.current = reply;
    };
  }

  clear() {
    this.generation++;
    if (this.current) this.pendingLogout = this.current.sid;
    this.current = undefined;
  }

  retryLogout(server: LoginSessions, cookie: symbol) {
    if (!this.pendingLogout) return;
    server.logout(this.pendingLogout, cookie);
    this.pendingLogout = undefined;
  }
}
