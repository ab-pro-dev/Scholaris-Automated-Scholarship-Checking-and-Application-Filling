// Test-only transaction model. Run via login-migration.sh on its temporary cluster.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaClient, type Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;
type Action = 'refresh' | 'logout' | 'all' | 'disable' | 'signin' | 'hold';
const url = new URL(process.env.DATABASE_URL ?? '');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/upgrade');
assert.ok(process.env.POSTGRES_PASSWORD && url.password === process.env.POSTGRES_PASSWORD);
url.searchParams.set('connection_limit', '1');
const client = () => new PrismaClient({ datasourceUrl: url.href });
const first = client();
const second = client();
const observer = client();
const options = { timeout: 15_000, isolationLevel: 'ReadCommitted' as const };

async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<{ time: Date }[]>`SELECT clock_timestamp()::timestamptz(3) AS time`;
  return row.time;
}

async function login(tx: Tx, userId: string, epoch: bigint, lifetime = 60_000) {
  const createdAt = await clock(tx);
  const expiresAt = new Date(createdAt.getTime() + lifetime);
  return tx.loginSession.create({
    data: {
      userId, epoch, provider: 'LOCAL', createdAt, expiresAt,
      credentials: { create: { generation: 0, issuedAt: createdAt, expiresAt, verifier: Buffer.from(randomUUID()) } },
    },
    include: { credentials: true },
  });
}

type Login = Awaited<ReturnType<typeof login>>;

async function act(tx: Tx, action: Action, original: Login) {
  const { userId, id } = original;
  await tx.$executeRaw`SET LOCAL lock_timeout = '8s'`;
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  if (action === 'hold') return 'held';
  if (user.disabledAt || user.sessionEpoch !== original.epoch) return 'denied';
  if (action === 'signin') {
    await login(tx, userId, user.sessionEpoch);
    return 'created';
  }
  if (action === 'all' || action === 'disable') {
    await tx.$queryRaw`SELECT id FROM login_sessions WHERE "userId" = ${userId}::uuid ORDER BY id FOR UPDATE`;
    const now = await clock(tx);
    await tx.user.update({
      where: { id: userId },
      data: { sessionEpoch: { increment: 1 }, disabledAt: action === 'disable' ? now : null },
    });
    await tx.loginSession.updateMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now, reason: action === 'disable' ? 'DISABLED' : 'LOGOUT_ALL' },
    });
    return 'revoked';
  }
  await tx.$queryRaw`SELECT id FROM login_sessions WHERE id = ${id}::uuid FOR UPDATE`;
  const verifier = original.credentials[0].verifier;
  await tx.$queryRaw`SELECT id FROM refresh_credentials WHERE verifier = ${verifier} FOR UPDATE`;
  const session = await tx.loginSession.findUniqueOrThrow({ where: { id } });
  const token = await tx.refreshCredential.findUniqueOrThrow({ where: { verifier } });
  const now = await clock(tx);
  if (session.userId !== userId || session.epoch !== user.sessionEpoch || session.revokedAt ||
      token.sessionId !== id || now >= session.expiresAt || now >= token.expiresAt) return 'denied';
  if (action === 'logout' || token.consumedAt) {
    // Return normally so that reuse detection commits the revocation.
    await tx.loginSession.update({
      where: { id }, data: { revokedAt: now, reason: action === 'logout' ? 'LOGOUT' : 'REUSE' },
    });
    return action === 'logout' ? 'revoked' : 'reuse';
  }
  await tx.refreshCredential.update({ where: { verifier }, data: { consumedAt: now } });
  await tx.refreshCredential.create({
    data: { sessionId: id, generation: token.generation + 1, issuedAt: now,
      expiresAt: session.expiresAt, verifier: Buffer.from(randomUUID()) },
  });
  return 'rotated';
}

async function pid(db: PrismaClient) {
  return (await db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
}

async function race(a: Action, b: Action, expected: string[]) {
  const createOwner = () => observer.user.create({ data: { email: randomUUID() + '@example.test' } });
  const owner = await createOwner();
  const peer = await createOwner();
  const other = await login(observer, owner.id, owner.sessionEpoch);
  const unrelated = await login(observer, peer.id, peer.sessionEpoch);
  const target = await login(observer, owner.id, owner.sessionEpoch, a === 'hold' ? 1500 : 60_000);
  const [leader, waiter, reader] = await Promise.all([pid(first), pid(second), pid(observer)]);
  assert.equal(new Set([leader, waiter, reader]).size, 3);

  let release!: () => void;
  const locked = new Promise<void>(resolve => { release = resolve; });
  const leading = first.$transaction(async tx => {
    const outcome = await act(tx, a, target);
    release();
    // Do not commit until the observer sees the precise lock dependency.
    const timeout = Date.now() + 5000;
    while (true) {
      const [row] = await observer.$queryRaw<{ blocked: boolean }[]>`
        SELECT ${leader}::int = ANY(pg_blocking_pids(${waiter}::int)) AS blocked`;
      if (row.blocked) break;
      assert.ok(Date.now() < timeout, 'Expected a blocked second connection');
      await delay(10);
    }
    if (a === 'hold') {
      assert.ok(await clock(tx) < target.expiresAt, 'Wait must begin before expiry');
      while (await clock(tx) < target.expiresAt) await delay(20);
    }
    return outcome;
  }, options);
  await Promise.race([locked, leading]);
  const waiting = second.$transaction(tx => act(tx, b, target), options);
  assert.deepEqual(await Promise.all([leading, waiting]), expected);

  const account = await observer.user.findUniqueOrThrow({
    where: { id: owner.id },
    include: { loginSessions: { include: { credentials: { orderBy: { generation: 'asc' } } } } },
  });
  const global = [a, b].find(action => action === 'all' || action === 'disable');
  assert.equal(account.sessionEpoch, global ? 1n : 0n);
  assert.equal(Boolean(account.disabledAt), global === 'disable');
  assert.equal(account.loginSessions.length, a === 'signin' ? 3 : 2);
  const current = account.loginSessions.find(s => s.id === target.id)!;
  const rotated = expected.includes('rotated');
  assert.equal(current.credentials.length, rotated ? 2 : 1);
  assert.equal(Boolean(current.credentials[0].consumedAt), rotated);
  assert.equal(current.credentials.at(-1)?.generation, rotated ? 1 : 0);
  assert.equal(current.credentials.at(-1)?.consumedAt, null);
  assert.deepEqual(current.credentials.at(-1)?.expiresAt, target.expiresAt);
  const reason = global === 'disable' ? 'DISABLED' : global ? 'LOGOUT_ALL' :
    a === 'hold' ? null : b === 'refresh' && a === 'refresh' ? 'REUSE' : 'LOGOUT';
  for (const session of account.loginSessions) {
    assert.equal(session.reason, global || session.id === target.id ? reason : null);
  }
  const active = await observer.loginSession.findMany({
    where: {
      userId: { in: [owner.id, peer.id] }, revokedAt: null, expiresAt: { gt: await clock(observer) },
      user: { disabledAt: null }, credentials: { some: { consumedAt: null } },
    },
    include: { user: { select: { sessionEpoch: true } } },
  });
  const ids = active.filter(s => s.epoch === s.user.sessionEpoch).map(s => s.id);
  assert.deepEqual(ids.sort(), (global ? [unrelated.id] : [other.id, unrelated.id]).sort());
  // Present the surviving credential, including a successor issued before logout.
  const latest = { ...current, credentials: current.credentials.slice(-1) };
  assert.equal(await observer.$transaction(tx => act(tx, 'refresh', latest), options), 'denied');
  if (global === 'disable') {
    await observer.user.update({ where: { id: owner.id }, data: { disabledAt: null } });
    assert.equal(await observer.$transaction(tx => act(tx, 'signin', target), options), 'denied');
    assert.equal(await observer.$transaction(tx => act(tx, 'refresh', latest), options), 'denied');
  }
  console.log(`passed: ${a} then ${b}`);
}

async function run() {
  await race('refresh', 'refresh', ['rotated', 'reuse']);
  for (const event of ['logout', 'all', 'disable'] as const) {
    await race('refresh', event, ['rotated', 'revoked']);
    await race(event, 'refresh', ['revoked', 'denied']);
    if (event !== 'logout') {
      await race('signin', event, ['created', 'revoked']);
      await race(event, 'signin', ['revoked', 'denied']);
    }
  }
  await race('hold', 'refresh', ['held', 'denied']);
}

run().finally(() => Promise.all([first, second, observer].map(db => db.$disconnect())));
