import { createHash, randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@scholaris/database';
import { UnauthorizedError } from '@scholaris/shared';
import { z } from 'zod';
import type { JWTPayload } from '@scholaris/types';

type Tx = Prisma.TransactionClient;
type Identity = { userId: string; sessionId: string };
type SignIn = { userId: string; epoch: bigint; method: 'password' | 'registration' | 'google' };
const id = z.string().uuid();
const deny = () => new UnauthorizedError('Login unavailable or expired');
const secret = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();

async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp()::timestamptz(3) AS now`;
  return row.now;
}

async function lockOwner(tx: Tx, userId: string) {
  if (!id.safeParse(userId).success) throw deny();
  const [user] = await tx.$queryRaw<{ sessionEpoch: bigint; disabledAt: Date | null }[]>
    `SELECT "sessionEpoch", "disabledAt" FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  if (!user || user.disabledAt) throw deny();
  return user.sessionEpoch;
}

async function lockLogin(tx: Tx, { userId, sessionId }: Identity) {
  if (!id.safeParse(sessionId).success) throw deny();
  const epoch = await lockOwner(tx, userId);
  await tx.$queryRaw`SELECT id FROM login_sessions
    WHERE id = ${sessionId}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
  const login = await tx.loginSession.findFirst({ where: { id: sessionId, userId, epoch } });
  if (!login) throw deny();
  return login;
}

type Login = Awaited<ReturnType<typeof lockLogin>>;
function check(login: Login, now: Date, recent: boolean) {
  if (login.revokedAt || now < login.createdAt || now >= login.expiresAt) throw deny();
  if (recent && (!login.authenticatedAt || now < login.authenticatedAt ||
      now.getTime() - login.authenticatedAt.getTime() >= 300_000)) throw deny();
}

// Internal only. Identity comes from verified access claims, never a request body.
// Keep the lock through the protected DB operation, never through network I/O.
export async function requireHandoffLogin(tx: Tx, identity: Identity, recent = true) {
  const login = await lockLogin(tx, identity);
  const now = await clock(tx);
  check(login, now, recent);
  return { now, expiresAt: login.expiresAt };
}

export class LoginSessionService {
  constructor(private readonly db: PrismaClient) {}

  // Called only after authentication. Epoch must be read before checking credentials.
  async issue(input: SignIn, previous?: string) {
    const refreshSecret = secret();
    return this.db.$transaction(async tx => {
      const prior = previous && await tx.refreshCredential.findUnique({
        where: { verifier: digest(previous) }, select: { session: { select: { id: true, userId: true } } },
      });
      if (prior) {
        // Account switches lock both owners in a stable order before touching sessions.
        await tx.$queryRaw`SELECT id FROM users WHERE id IN
          (${input.userId}::uuid, ${prior.session.userId}::uuid) ORDER BY id FOR UPDATE`;
      }
      const epoch = await lockOwner(tx, input.userId);
      if (epoch !== input.epoch) throw deny();
      const createdAt = await clock(tx);
      if (prior) {
        await tx.loginSession.updateMany({
          where: { id: prior.session.id, revokedAt: null },
          data: { reason: 'REPLACED', revokedAt: createdAt },
        });
      }
      const expiresAt = new Date(createdAt.getTime() + 7 * 86_400_000);
      const login = await tx.loginSession.create({
        data: {
          userId: input.userId, epoch, createdAt, expiresAt,
          provider: input.method === 'google' ? 'GOOGLE' : 'LOCAL',
          authenticatedAt: input.method === 'password' ? createdAt : null,
          credentials: { create: { generation: 0, verifier: digest(refreshSecret), issuedAt: createdAt, expiresAt } },
        },
      });
      return { userId: login.userId, sessionId: login.id, refreshSecret, expiresAt };
    });
  }

  async authorize(claims: JWTPayload) {
    if (claims.purpose !== 'access' || !id.safeParse(claims.sid).success ||
        !id.safeParse(claims.sub).success || !Number.isSafeInteger(claims.exp)) throw deny();
    const [account] = await this.db.$queryRaw<Pick<JWTPayload, 'email' | 'role'>[]>`
      SELECT u.email, u.role FROM users u JOIN login_sessions s ON s."userId" = u.id
      WHERE u.id = ${claims.sub}::uuid AND s.id = ${claims.sid}::uuid
        AND u."disabledAt" IS NULL AND u."sessionEpoch" = s.epoch AND s."revokedAt" IS NULL
        AND s."createdAt" <= clock_timestamp() AND s."expiresAt" > clock_timestamp()
        AND to_timestamp(${claims.exp}::double precision) > clock_timestamp()`;
    if (!account) throw deny();
    return { ...claims, ...account };
  }

  private async credential(tx: Tx, value: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw deny();
    const verifier = digest(value);
    const found = await tx.refreshCredential.findUnique({
      where: { verifier }, select: { session: { select: { id: true, userId: true } } },
    });
    if (!found) throw deny();
    const login = await lockLogin(tx, { userId: found.session.userId, sessionId: found.session.id });
    await tx.$queryRaw`SELECT id FROM refresh_credentials WHERE verifier = ${verifier} FOR UPDATE`;
    const token = await tx.refreshCredential.findUnique({ where: { verifier } });
    if (!token || token.sessionId !== login.id) throw deny();
    return { login, token, now: await clock(tx) };
  }

  async rotate(value: string, expectedSessionId?: string) {
    const result = await this.db.$transaction(async tx => {
      const { login, token, now } = await this.credential(tx, value);
      if (expectedSessionId && expectedSessionId !== login.id) throw deny();
      check(login, now, false);
      if (now < token.issuedAt || now >= token.expiresAt) throw deny();
      if (token.consumedAt) {
        await tx.loginSession.update({ where: { id: login.id }, data: { revokedAt: now, reason: 'REUSE' } });
        return null; // Commit revocation before reporting failure.
      }
      const refreshSecret = secret();
      await tx.refreshCredential.update({ where: { id: token.id }, data: { consumedAt: now } });
      await tx.refreshCredential.create({ data: {
        sessionId: login.id, generation: token.generation + 1, verifier: digest(refreshSecret),
        issuedAt: now, expiresAt: login.expiresAt,
      } });
      return { userId: login.userId, sessionId: login.id, refreshSecret, expiresAt: login.expiresAt };
    });
    if (!result) throw deny();
    return result;
  }

  async logout(value: string, expectedSessionId: string) {
    await this.db.$transaction(async tx => {
      const { login, now } = await this.credential(tx, value);
      if (login.id !== expectedSessionId) throw deny();
      if (!login.revokedAt && now < login.expiresAt) {
        await tx.loginSession.update({ where: { id: login.id }, data: { revokedAt: now, reason: 'LOGOUT' } });
      }
    });
  }

  async logoutAll(identity: Identity) {
    await this.db.$transaction(async tx => {
      const login = await lockLogin(tx, identity);
      const now = await clock(tx);
      check(login, now, true);
      await tx.user.update({ where: { id: login.userId }, data: { sessionEpoch: { increment: 1 } } });
      await tx.loginSession.updateMany({
        where: { userId: login.userId, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now, reason: 'LOGOUT_ALL' },
      });
    });
  }
}
