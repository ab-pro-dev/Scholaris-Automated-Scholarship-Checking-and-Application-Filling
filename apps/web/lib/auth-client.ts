const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:3001';

export interface AuthUserSummary {
  id: string;
  email: string;
  role: string;
  isEmailVerified: boolean;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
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

async function postAuth<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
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
  return postAuth<AuthSessionPayload>('/api/v1/auth/login', input);
}

export function registerWithEmail(input: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  turnstileToken?: string;
}) {
  return postAuth<AuthSessionPayload>('/api/v1/auth/register', input);
}

export function authenticateWithGoogleToken(idToken: string) {
  return postAuth<AuthSessionPayload>('/api/v1/auth/google', { idToken });
}

const ACCESS_TOKEN_KEY = 'scholaris_access_token';
const REFRESH_TOKEN_KEY = 'scholaris_refresh_token';
const USER_KEY = 'scholaris_user';

export function saveAuthSession(session: AuthSessionPayload): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ACCESS_TOKEN_KEY, session.tokens.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, session.tokens.refreshToken);
  localStorage.setItem(
    USER_KEY,
    JSON.stringify({
      user: session.user,
      profile: session.profile,
    })
  );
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
    provider?: string | null;
    deadline?: string | null;
    verificationStatus?: string | null;
  };
}

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredUser(): StoredAuthUser | null {
  if (typeof window === 'undefined') return null;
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
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const payload = (await res.json().catch(() => null)) as ApiEnvelope<{
      accessToken: string;
    }> | null;
    if (!res.ok || !payload?.success || !payload.data?.accessToken) {
      clearAuthSession();
      return null;
    }
    localStorage.setItem(ACCESS_TOKEN_KEY, payload.data.accessToken);
    return payload.data.accessToken;
  } catch {
    return null;
  }
}

export async function authenticatedFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  let token = getStoredAccessToken();
  if (!token) {
    token = await refreshAccessToken();
  }
  if (!token) {
    throw new Error('UNAUTHORIZED');
  }

  const perform = (bearer: string) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${bearer}`,
      },
    });

  let res = await perform(token);
  if (res.status === 401) {
    const renewed = await refreshAccessToken();
    if (!renewed) {
      clearAuthSession();
      throw new Error('UNAUTHORIZED');
    }
    res = await perform(renewed);
  }

  const payload = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (res.status === 401) {
    clearAuthSession();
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
  const data = await authenticatedFetch<StoredAuthUser>('/api/v1/auth/me');
  if (typeof window !== 'undefined') {
    localStorage.setItem(USER_KEY, JSON.stringify(data));
  }
  return data;
}

export function fetchApplications(): Promise<DashboardApplicationItem[]> {
  return authenticatedFetch<DashboardApplicationItem[]>('/api/v1/applications');
}
