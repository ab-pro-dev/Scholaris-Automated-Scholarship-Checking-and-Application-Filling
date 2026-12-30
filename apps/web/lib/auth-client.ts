import type { DeadlinePrecision } from '@scholaris/types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:3001';
const cookieMode = process.env.NEXT_PUBLIC_AUTH_SESSION_MODE === 'cookie';
const SESSION_ID = 'scholaris_session_id';
const PENDING_LOGOUT = 'scholaris_pending_logout';
let memory: { sessionId: string; accessToken?: string; account?: StoredAuthUser } | undefined;

function cookieRequest(path: string, body: unknown) {
  return fetch(API_BASE_URL + path, {
    method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', 'X-Scholaris-Session': 'cookie' },
    body: JSON.stringify(body),
  });
}

async function serialized<T>(run: () => Promise<T>): Promise<T> {
  if (!window.navigator.locks?.request) throw new RefreshUnavailableError();
  return window.navigator.locks.request('scholaris.auth', { signal: AbortSignal.timeout(12_000) }, run);
}

export interface AuthUserSummary {
  id: string;
  email: string;
  role: string;
  isEmailVerified: boolean;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken?: string;
  sessionId?: string;
  expiresIn: number;
}

export interface AuthSessionPayload {
  user: AuthUserSummary;
  profile: {
    id: string;
    firstName: string;
    lastName: string;
    fullName: string;
    nationality?: string;
    residenceCountry?: string;
  } | null;
  tokens: AuthTokensResponse;
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    message?: string;
    code?: string;
  };
  message?: string;
}

async function postAuth(path: string, body: unknown): Promise<AuthSessionPayload> {
  const session = captureSession();
  if (cookieMode) return serialized(async () => {
    session.assertCurrent();
    const response = await cookieRequest(path, body);
    const result: ApiEnvelope<AuthSessionPayload> | null = await response.json().catch(() => null);
    session.assertCurrent();
    if (!response.ok || !result?.success || !result.data?.tokens.sessionId || !result.data.tokens.accessToken) {
      throw new Error(result?.error?.message || 'Unable to establish a secure session.');
    }
    const { sessionId, accessToken } = result.data.tokens;
    localStorage.removeItem(PENDING_LOGOUT);
    localStorage.setItem(SESSION_ID, sessionId);
    memory = { sessionId, accessToken, account: { user: result.data.user, profile: result.data.profile } };
    publishSessionChange();
    return result.data;
  });
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => null)) as ApiEnvelope<AuthSessionPayload> | null;
  session.assertCurrent();
  if (!res.ok || !payload?.success || !payload.data) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      `Authentication request failed (${res.status})`;
    throw new Error(message);
  }

  return payload.data;
}

export function loginWithEmail(input: {
  email: string;
  password: string;
  turnstileToken?: string;
}) {
  return postAuth('/api/v1/auth/login', input);
}

export function registerWithEmail(input: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  turnstileToken?: string;
}) {
  return postAuth('/api/v1/auth/register', input);
}

export function authenticateWithGoogleToken(idToken: string) {
  return postAuth('/api/v1/auth/google', { idToken });
}

const ACCESS_TOKEN_KEY = 'scholaris_access_token';
const REFRESH_TOKEN_KEY = 'scholaris_refresh_token';
const USER_KEY = 'scholaris_user';

if (cookieMode && typeof window !== 'undefined') {
  try {
    for (const key of [ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, USER_KEY]) localStorage.removeItem(key);
  } catch {
    // Blocked browser storage must not prevent the public page from loading.
  }
}

export function hasCookieSession() {
  try { return cookieMode && Boolean(storedRefreshToken()); } catch { return false; }
}

export function logoutPending() {
  try { return cookieMode && Boolean(localStorage.getItem(PENDING_LOGOUT)); } catch { return false; }
}

export async function retryLogout() {
  if (!cookieMode) return true;
  try {
    const sessionId = localStorage.getItem(PENDING_LOGOUT);
    if (!sessionId) return true;
    return await serialized(async () => {
      if (localStorage.getItem(PENDING_LOGOUT) !== sessionId) return true;
      const response = await cookieRequest('/api/v1/auth/logout', { sessionId });
      if (response.status !== 204) return false;
      if (localStorage.getItem(PENDING_LOGOUT) === sessionId) localStorage.removeItem(PENDING_LOGOUT);
      return true;
    });
  } catch {
    return false;
  }
}

export async function signOut() {
  const session = captureSession();
  if (cookieMode && session.refreshToken) localStorage.setItem(PENDING_LOGOUT, session.refreshToken);
  clearAuthSession();
  return !cookieMode || retryLogout();
}

const REVISION_KEY = 'scholaris_login_revision';
const REFRESH_REVISION_KEY = 'scholaris_refresh_revision';
const REFRESH_TIMEOUT_MS = 10_000;
const LOCK_WAIT_MS = 12_000;
const SIGNAL = 'session-changed';
let dashboardRevision: string | null | undefined;

function revision() {
  return typeof window === 'undefined' ? null : localStorage.getItem(REVISION_KEY);
}

function newRevision() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

function publishSessionChange() {
  // Publish last so readers see the completed change. Never send identity or tokens.
  localStorage.removeItem(REFRESH_REVISION_KEY);
  localStorage.setItem(REVISION_KEY, newRevision());
  window.dispatchEvent?.(new Event(SIGNAL));
  try {
    const channel = new window.BroadcastChannel('scholaris.auth');
    channel.postMessage(SIGNAL);
    channel.close();
  } catch {
    // The storage event also reaches other tabs.
  }
}

export function watchSessionChanges(onChange: () => void) {
  let seen = revision();
  const check = () => {
    const current = revision();
    if (current === seen) return;
    seen = current;
    onChange();
  };
  const storage = (event: StorageEvent) => {
    if (event.key === REVISION_KEY || event.key === null) check();
  };
  let channel: BroadcastChannel | undefined;
  try {
    channel = new window.BroadcastChannel('scholaris.auth');
    channel.onmessage = event => { if (event.data === SIGNAL) check(); };
  } catch {
    // Storage and resume checks remain available.
  }
  window.addEventListener(SIGNAL, check);
  window.addEventListener('storage', storage);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  return () => {
    channel?.close();
    window.removeEventListener(SIGNAL, check);
    window.removeEventListener('storage', storage);
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', check);
    document.removeEventListener('visibilitychange', check);
  };
}

// Pin the mounted dashboard to its original login, including the interval
// between a sibling changing storage and this page receiving its notification.
export function watchDashboardSession(onChange: () => void) {
  dashboardRevision = revision();
  const stop = watchSessionChanges(onChange);
  return () => {
    dashboardRevision = undefined;
    stop();
  };
}

export class SessionChangedError extends Error {
  constructor() {
    super('Session changed. Reload to continue.');
  }
}

export class RefreshUnavailableError extends Error {
  constructor() {
    super('We couldn’t verify your session. Please try again.');
    this.name = 'RefreshUnavailableError';
  }
}

function storedRefreshToken() {
  if (cookieMode && typeof window !== 'undefined') {
    return localStorage.getItem(PENDING_LOGOUT) ? null : localStorage.getItem(SESSION_ID);
  }
  return typeof window === 'undefined' ? null : localStorage.getItem(REFRESH_TOKEN_KEY);
}

function captureSession() {
  const generation = revision();
  if (dashboardRevision !== undefined && dashboardRevision !== generation) {
    throw new SessionChangedError();
  }
  const refreshToken = storedRefreshToken();
  return {
    generation,
    refreshToken,
    refreshRevision: typeof window === 'undefined' ? null : localStorage.getItem(REFRESH_REVISION_KEY),
    assertCurrent() {
      if (generation !== revision() || refreshToken !== storedRefreshToken()) {
        throw new SessionChangedError();
      }
    },
  };
}

export function saveAuthSession(session: AuthSessionPayload): void {
  if (typeof window === 'undefined' || cookieMode) return;
  if (!session.tokens.refreshToken) throw new Error('Authentication transport mismatch');
  localStorage.setItem(ACCESS_TOKEN_KEY, session.tokens.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, session.tokens.refreshToken);
  localStorage.setItem(
    USER_KEY,
    JSON.stringify({
      user: session.user,
      profile: session.profile,
    })
  );
  publishSessionChange();
}

export interface StoredAuthUser {
  user: AuthUserSummary;
  profile: AuthSessionPayload['profile'];
}

export interface DashboardApplicationItem {
  id: string;
  status: string;
  completionPercentage?: number;
  unresolvedMissingCount?: number;
  updatedAt: string;
  scholarship?: {
    id: string;
    title: string;
    providerName?: string | null;
    provider?: string | null;
    deadline?: string | null;
    deadlinePrecision?: DeadlinePrecision | null;
    verificationStatus?: string | null;
  };
}

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  if (cookieMode) return memory && memory.sessionId === storedRefreshToken() ? memory.accessToken ?? null : null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredUser(): StoredAuthUser | null {
  if (typeof window === 'undefined') return null;
  if (cookieMode) return memory && memory.sessionId === storedRefreshToken() ? memory.account ?? null : null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredAuthUser;
  } catch {
    return null;
  }
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  if (dashboardRevision !== undefined && dashboardRevision !== revision()) return;
  memory = undefined;
  localStorage.removeItem(SESSION_ID);
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  publishSessionChange();
}

type SessionSnapshot = ReturnType<typeof captureSession>;
let pendingRefresh: { session: SessionSnapshot; result: Promise<string> } | undefined;

function refreshAccessToken(session: SessionSnapshot): Promise<string> {
  session.assertCurrent();
  if (pendingRefresh && pendingRefresh.session.generation === session.generation &&
      pendingRefresh.session.refreshToken === session.refreshToken) {
    return pendingRefresh.result;
  }

  const result = coordinateRefresh(session).finally(() => {
    // A different login may have started its own refresh while this one was pending.
    if (pendingRefresh?.result === result) pendingRefresh = undefined;
  });
  pendingRefresh = { session, result };
  return result;
}

// Chromium can grant a Web Lock before this renderer sees the previous
// holder's localStorage writes. Listen for the result marker, written last.
// A first caller or a waiter behind a closed tab must still be able to renew.
function waitForRefreshPublication(): Promise<void> {
  return new Promise(resolve => {
    function finish() {
      clearTimeout(timer);
      window.removeEventListener('storage', onStorage);
      resolve();
    }
    function onStorage(event: StorageEvent) {
      if (event.key === REFRESH_REVISION_KEY || event.key === REVISION_KEY || event.key === null) finish();
    }
    const timer = setTimeout(finish, 75);
    window.addEventListener('storage', onStorage);
  });
}

async function coordinateRefresh(session: SessionSnapshot): Promise<string> {
  if (!session.refreshToken) throw new Error('UNAUTHORIZED');
  if (cookieMode) return serialized(async () => {
    session.assertCurrent();
    const sessionId = session.refreshToken!;
    const response = await cookieRequest('/api/v1/auth/refresh', { sessionId });
    const result: ApiEnvelope<AuthTokensResponse> | null = await response.json().catch(() => null);
    session.assertCurrent();
    if (response.status === 401) {
      clearAuthSession();
      throw new Error('UNAUTHORIZED');
    }
    if (!response.ok || !result?.success || result.data?.sessionId !== sessionId || !result.data.accessToken) {
      throw new RefreshUnavailableError();
    }
    memory = { sessionId, accessToken: result.data.accessToken, account: getStoredUser() ?? undefined };
    return result.data.accessToken;
  });
  // Only the current reusable JWT transport permits an unlocked fallback.
  let locks: LockManager | undefined;
  try {
    locks = window.navigator?.locks;
  } catch {
    // A denied lock manager must not be bypassed by an unlocked request.
    throw new RefreshUnavailableError();
  }
  if (!locks?.request) return requestAccessToken(session);

  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), LOCK_WAIT_MS);
  let acquired = false;
  try {
    return await locks.request('scholaris.auth', { signal: wait.signal }, async () => {
      acquired = true;
      clearTimeout(timer);
      session.assertCurrent();
      if (localStorage.getItem(REFRESH_REVISION_KEY) === session.refreshRevision) {
        await waitForRefreshPublication();
        session.assertCurrent();
      }
      const latest = localStorage.getItem(REFRESH_REVISION_KEY);
      if (latest !== session.refreshRevision) {
        const current = getStoredAccessToken();
        if (latest?.startsWith('ok:') && current) return current;
        // Share a sibling's outage with existing waiters. A later action can retry.
        throw new RefreshUnavailableError();
      }
      try {
        const token = await requestAccessToken(session);
        session.assertCurrent();
        localStorage.setItem(REFRESH_REVISION_KEY, 'ok:' + newRevision());
        return token;
      } catch (error) {
        if (error instanceof RefreshUnavailableError) {
          session.assertCurrent();
          localStorage.setItem(REFRESH_REVISION_KEY, 'failed:' + newRevision());
        }
        throw error;
      }
    });
  } catch (error) {
    if (acquired) throw error;
    session.assertCurrent();
    throw new RefreshUnavailableError();
  } finally {
    clearTimeout(timer);
  }
}

async function requestAccessToken(session: SessionSnapshot): Promise<string> {
  const { refreshToken } = session;
  if (!refreshToken) throw new Error('UNAUTHORIZED');

  const previous = getStoredAccessToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  let res: Response | null;
  let payload: ApiEnvelope<{ accessToken: string }> | undefined;
  try {
    res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      signal: controller.signal,
    }).catch(() => null);
    payload = await res?.json().catch(() => undefined);
  } finally {
    clearTimeout(timer);
  }
  session.assertCurrent();

  // Another request for this login may have completed refresh first.
  const current = getStoredAccessToken();
  if (current && current !== previous) return current;
  if (res?.status === 401) {
    clearAuthSession();
    throw new Error('UNAUTHORIZED');
  }
  const token = payload?.data?.accessToken;
  if (!res?.ok || payload?.success !== true || typeof token !== 'string' || !token.trim()) {
    throw new RefreshUnavailableError();
  }
  localStorage.setItem(ACCESS_TOKEN_KEY, token);
  return token;
}

export async function authenticatedFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const method = init.method ?? 'GET';
  const session = captureSession();
  let token = getStoredAccessToken() ?? (await refreshAccessToken(session));
  session.assertCurrent();

  const perform = (bearer: string) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...init,
      method,
      ...(cookieMode ? { credentials: 'omit' as const } : {}),
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${bearer}`,
      },
    }).catch((error) => {
      session.assertCurrent();
      throw error;
    });

  let res = await perform(token);
  session.assertCurrent();
  if (res.status === 401) {
    // Approval and submission require a new user action, even after a refresh.
    if (method.toUpperCase() !== 'GET') {
      if (getStoredAccessToken() === token) {
        if (cookieMode && memory) memory.accessToken = undefined;
        else localStorage.removeItem(ACCESS_TOKEN_KEY);
      }
      throw new Error('UNAUTHORIZED');
    }
    // The 401 may arrive after another read has already renewed this login.
    const current = getStoredAccessToken();
    token = current && current !== token ? current : await refreshAccessToken(session);
    session.assertCurrent();
    res = await perform(token);
  }

  const payload = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  session.assertCurrent();
  if (res.status === 401) {
    if (getStoredAccessToken() === token) clearAuthSession();
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok || !payload?.success || payload.data === undefined) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      `Request failed (${res.status})`;
    throw new Error(message);
  }

  return payload.data;
}

export async function fetchMe(): Promise<StoredAuthUser> {
  const session = captureSession();
  const data = await authenticatedFetch<StoredAuthUser>('/api/v1/auth/me');
  session.assertCurrent();
  if (typeof window !== 'undefined') {
    if (cookieMode && memory) memory.account = data;
    else if (!cookieMode) localStorage.setItem(USER_KEY, JSON.stringify(data));
  }
  return data;
}

export function fetchApplications(): Promise<DashboardApplicationItem[]> {
  return authenticatedFetch<DashboardApplicationItem[]>('/api/v1/applications');
}
