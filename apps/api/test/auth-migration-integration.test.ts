import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { AuthResult } from '../src/modules/auth/auth.service.js';
import type { FullProfileResult } from '../src/modules/profiles/profile.service.js';
import { env } from '../src/config/env.js';

// Only enabled by packages/database/test/login-migration.sh. No listener or external identity provider.
it.runIf(process.env.AUTH_MIGRATION_INTEGRATION === '1')(
  'serializes public account data with migrated Prisma rows and keeps session internals private',
  async () => {
    const url = new URL(env.DATABASE_URL);
    expect(env.NODE_ENV).toBe('test');
    expect(url.hostname).toBe('127.0.0.1');
    expect(['/fresh', '/upgrade']).toContain(url.pathname);
    expect(Boolean(process.env.POSTGRES_PASSWORD && url.password === process.env.POSTGRES_PASSWORD)).toBe(true);
    expect(env.TURNSTILE_SECRET_KEY).toBeFalsy();

    const app = await buildApp();
    const login = { email: randomUUID() + '@example.test', password: 'Synthetic9!' + randomUUID() };
    const registration = { ...login, firstName: 'Test', lastName: 'Student' };
    const verifier = Buffer.from('fixture-' + randomUUID());
    const sessionId = randomUUID();
    const epoch = 9007199254740993n;
    const privateValues = [login.password, sessionId, epoch.toString(), verifier.toString(),
      verifier.toString('hex'), verifier.toString('base64'), JSON.stringify([...verifier])];

    function checkPrivateData(body: string) {
      const forbidden = /"(?:sessionEpoch|disabledAt|loginSessions|credentials|verifier|passwordHash|googleId|epoch|sessionId|consumedAt|revokedAt)"\s*:/;
      // Keep tokens and response bodies out of assertion diagnostics.
      expect(forbidden.test(body)).toBe(false);
      expect(privateValues.some(value => body.includes(value))).toBe(false);
    }

    async function request<T>(path: string, status: number, payload?: object, access?: string) {
      const response = await app.inject({
        method: payload ? 'POST' : 'GET', url: '/api/v1/' + path, payload,
        headers: access ? { authorization: 'Bearer ' + access } : {},
      });
      expect(response.statusCode, path).toBe(status);
      expect(response.headers['content-type']).toMatch(/^application\/json/);
      checkPrivateData(response.body);
      const body = response.json<{ success: boolean; data: T }>();
      expect(body.success).toBe(status < 400);
      expect(Object.keys(body).sort()).toEqual(status < 400 ? ['data', 'success'] : ['error', 'success']);
      return body.data;
    }

    function checkToken(token: string, id: string) {
      const claims = app.jwt.decode(token);
      if (!claims || typeof claims !== 'object') throw new Error('Expected JWT claims');
      checkPrivateData(JSON.stringify(claims));
      expect(Object.keys(claims).sort()).toEqual(['email', 'exp', 'iat', 'role', 'sub']);
      expect(claims).toMatchObject({ sub: id, email: login.email, role: 'STUDENT' });
    }

    function checkAccount(data: AuthResult) {
      expect(Object.keys(data).sort()).toEqual(['profile', 'tokens', 'user']);
      expect(Object.keys(data.user).sort()).toEqual(['createdAt', 'email', 'id', 'isEmailVerified', 'role', 'updatedAt']);
      expect(data.user).toMatchObject({ email: login.email, role: 'STUDENT', isEmailVerified: false });
      expect(data.profile).toMatchObject({ userId: data.user.id, fullName: 'Test Student' });
      expect(Object.keys(data.tokens).sort()).toEqual(['accessToken', 'expiresIn', 'refreshToken']);
      expect(data.tokens.expiresIn).toBe(900);
      checkToken(data.tokens.accessToken, data.user.id);
      checkToken(data.tokens.refreshToken, data.user.id);
    }

    try {
      if (url.pathname === '/upgrade') {
        // The baseline fixture has no password. Use a locally signed test token
        // to check its existing account and profile without changing either.
        const legacy = await app.prisma.user.findUniqueOrThrow({
          where: { email: 'local@example.test' }, include: { profile: true },
        });
        expect(legacy.sessionEpoch).toBe(0n);
        const token = app.jwt.sign({ sub: legacy.id, email: legacy.email, role: legacy.role });
        const account = await request<Omit<AuthResult, 'tokens'>>('auth/me', 200, undefined, token);
        expect(account.user.id).toBe(legacy.id);
        expect(account.profile).toMatchObject({ id: legacy.profile?.id, userId: legacy.id, fullName: 'Test User' });
        const full = await request<FullProfileResult>('profile', 200, undefined, token);
        expect(full.profile).toEqual(account.profile);
      }

      const created = await request<AuthResult>('auth/register', 201, registration);
      checkAccount(created);
      const id = created.user.id;
      const stored = await app.prisma.user.findUniqueOrThrow({ where: { id } });
      expect(stored.sessionEpoch).toBe(0n);
      expect(stored.disabledAt).toBeNull();
      if (!stored.passwordHash) throw new Error('Missing password hash');
      privateValues.push(stored.passwordHash);

      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + 60_000);
      await app.prisma.user.update({
        where: { id },
        data: {
          sessionEpoch: epoch,
          loginSessions: { create: {
            id: sessionId, epoch, provider: 'LOCAL', createdAt, expiresAt,
            credentials: { create: { verifier, generation: 0, issuedAt: createdAt, expiresAt } },
          } },
        },
      });

      const signedIn = await request<AuthResult>('auth/login', 200, login);
      checkAccount(signedIn);
      expect(signedIn.user.id).toBe(id);
      expect(signedIn.profile).toEqual(created.profile);
      const refreshed = await request<{ accessToken: string; expiresIn: number }>('auth/refresh', 200,
        { refreshToken: signedIn.tokens.refreshToken });
      expect(Object.keys(refreshed).sort()).toEqual(['accessToken', 'expiresIn']);
      expect(refreshed.expiresIn).toBe(900);
      checkToken(refreshed.accessToken, id);

      const me = await request<Omit<AuthResult, 'tokens'>>('auth/me', 200, undefined, refreshed.accessToken);
      expect(me).toEqual({ user: signedIn.user, profile: signedIn.profile });
      const profile = await request<FullProfileResult>('profile', 200, undefined, signedIn.tokens.accessToken);
      expect(profile).toEqual({ profile: created.profile, education: [], languages: [], achievements: [], experiences: [] });
      await request('auth/register', 409, registration);
      await request('auth/login', 401, { ...login, password: 'Different9!' });
      await request('auth/me', 401);
      await request('profile', 401);
    } finally {
      await app.close();
    }
  }, 15_000,
);
