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

export function loginWithEmail(input: { email: string; password: string }) {
  return postAuth<AuthSessionPayload>('/api/v1/auth/login', input);
}

export function registerWithEmail(input: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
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

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
