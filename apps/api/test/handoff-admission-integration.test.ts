import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@scholaris/database';
import { ForbiddenError, UnauthorizedError } from '@scholaris/shared';
import { expect, it } from 'vitest';
import { LoginSessionService, requireHandoffLogin } from '../src/modules/auth/login-session.service.js';
import { checkHandoffAdmission } from '../src/modules/automation/handoff-admission.js';
import { HandoffReservations } from '../src/modules/automation/handoff-reservations.js';

it.runIf(process.env.AUTH_MIGRATION_INTEGRATION === '1')(
  'binds handoff admission to fresh proof, the exact pause and a revocable login', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    expect(process.env.NODE_ENV).toBe('test');
    expect(url.hostname).toBe('127.0.0.1');
    expect(['/fresh', '/upgrade']).toContain(url.pathname);
    expect(Boolean(process.env.POSTGRES_PASSWORD && url.password === process.env.POSTGRES_PASSWORD)).toBe(true);
    const db = new PrismaClient({ datasourceUrl: url.href });
    try {
      const service = new LoginSessionService(db);
      const owner = await db.user.create({ data: { email: randomUUID() + '@example.test' } });
      const other = await db.user.create({ data: { email: randomUUID() + '@example.test' } });
      const signIn = { userId: owner.id, epoch: owner.sessionEpoch, method: 'password' } as const;
      const login = await service.issue(signIn);
      const check = (identity: { userId: string; sessionId: string }) =>
        db.$transaction(tx => requireHandoffLogin(tx, identity));
      for (const method of ['registration', 'google'] as const) {
        const ordinary = await service.issue({ ...signIn, method });
        await expect(check(ordinary)).rejects.toThrow(UnauthorizedError);
      }
      await expect(check({ ...login, userId: other.id })).rejects.toThrow(UnauthorizedError);
      const peer = await service.issue({ ...signIn, userId: other.id });
      const target = 'https://portal.example.test/award';
      const app = await db.application.create({ data: {
        user: { connect: { id: owner.id } }, status: 'REQUIRES_MANUAL_ACTION',
        scholarship: { create: { title: 'Fixture', providerName: 'Test', websiteUrl: target, verificationStatus: 'VERIFIED' } },
      } });
      const job = await db.automationJob.create({ data: { applicationId: app.id, type: 'EXTRACT_FORM', status: 'ACTIVE' } });
      const pause = await db.browserSession.create({ data: {
        applicationId: app.id, jobId: job.id, workerId: 'fixture', sessionStatus: 'PAUSED_FOR_USER',
      } });
      const request = { applicationId: app.id, pauseId: pause.id, consent: true };
      const policies = new Map([[target, 'fixture-v1']]);
      const admit = (identity = login, input = request, allowed = policies) =>
        db.$transaction(tx => checkHandoffAdmission(tx, identity, input, allowed));
      await expect(admit()).resolves.toMatchObject({ origin: 'https://portal.example.test', policy: 'fixture-v1' });
      await expect(admit(peer)).rejects.toThrow(ForbiddenError);
      await expect(admit(login, { ...request, consent: false })).rejects.toThrow();
      await expect(admit(login, request, new Map())).rejects.toThrow(ForbiddenError);
      const viewer = 'https://viewer.example.test';
      const slots = new HandoffReservations(db, policies, viewer);
      const reserve = (identity = login) => slots.reserve(identity, { ...request, requestId: randomUUID() });
      const attach = async (principal: typeof login, slot: Awaited<ReturnType<typeof reserve>>) => {
        const closed = slots.openConnection(viewer);
        closed.close();
        await expect(slots.issueGrant(principal, slot.id, slot.version, closed.connectionId)).rejects.toThrow(ForbiddenError);
        const connection = slots.openConnection(viewer);
        const grant = await slots.issueGrant(principal, slot.id, slot.version, connection.connectionId);
        await expect(slots.openConnection(viewer).attach(grant.grant)).rejects.toThrow(ForbiddenError);
        const result = await connection.attach(grant.grant);
        await expect(connection.attach(grant.grant)).rejects.toThrow(ForbiddenError);
        return result;
      };
      const orphan = await reserve();
      await expect(slots.get(peer, orphan.id)).rejects.toThrow(ForbiddenError);
      await expect(slots.cancel(peer, orphan.id)).rejects.toThrow(ForbiddenError);
      await db.handoffReservation.update({ where: { id: orphan.id }, data: { expiresAt: new Date(0) } });
      await expect(slots.get(login, orphan.id)).resolves.toMatchObject({ state: 'ENDED', reason: 'EXPIRED' });
      const restarted = new HandoffReservations(db, policies, viewer);
      let previous = randomUUID();
      for (const state of ['INTERACTIVE', 'FROZEN', 'READING'] as const) {
        const slot = await reserve();
        const { assignment } = await attach(login, slot);
        if (state !== 'INTERACTIVE') await slots.authorize(assignment, 'freeze');
        if (state === 'READING') await db.handoffReservation.update({ where: { assignment }, data: { state } });
        expect(await restarted.recoverAbandoned(async id => id === previous)).toBe('quarantined');
        await expect(slots.authorize(assignment)).rejects.toThrow();
        await expect(reserve()).rejects.toThrow('already reserved');
        expect(await restarted.recoverAbandoned(async id => id === assignment)).toBe('released');
        expect(await restarted.recoverAbandoned(async () => true)).toBe('empty');
        previous = assignment;
      }
      for (const termination of ['logout', 'expiry', 'cancel']) {
        const principal = await service.issue(signIn);
        const slot = await reserve(principal);
        const { assignment } = await attach(principal, slot);
        await slots.authorize(assignment);
        if (termination === 'logout') await service.logout(principal.refreshSecret, principal.sessionId);
        if (termination === 'expiry') {
          await db.handoffReservation.update({ where: { id: slot.id }, data: { expiresAt: new Date(0) } });
        }
        if (termination === 'cancel') await slots.cancel(principal, slot.id);
        await expect(slots.authorize(assignment)).rejects.toThrow();
        await slots.end(assignment, 'REVOKED');
        await slots.destroyed(randomUUID());
        await expect(reserve()).rejects.toThrow('already reserved');
        await slots.destroyed(assignment);
      }
      for (const interrupt of ['logout', 'cancel', 'expiry', 'unexpected-data', 'teardown']) {
        const principal = await service.issue(signIn);
        const slot = await reserve(principal);
        const { assignment } = await attach(principal, slot);
        await slots.authorize(assignment, 'freeze');
        const { version } = await slots.get(principal, slot.id);
        const consent = { version, consent: true };
        let reads = 0;
        let teardowns = 0;
        const attempt = () => slots.confirm(principal, slot.id, consent, {
          async read() {
            reads++;
            if (interrupt === 'cancel') await slots.cancel(principal, slot.id);
            if (interrupt === 'logout') await service.logout(principal.refreshSecret, principal.sessionId);
            if (interrupt === 'expiry') {
              await db.handoffReservation.update({ where: { id: slot.id }, data: { expiresAt: new Date(0) } });
            }
            const field = { fieldKey: 'student_name', fieldType: 'TEXT', isRequired: true };
            return interrupt === 'unexpected-data' ? { ...field, value: 'must not persist' } : field;
          },
          async destroy() {
            teardowns++;
            if (interrupt === 'teardown') throw new Error('No destruction acknowledgement');
          },
        });
        await expect(slots.get(peer, slot.id)).rejects.toThrow(ForbiddenError);
        await Promise.all([expect(attempt(), interrupt).rejects.toThrow(ForbiddenError),
          expect(attempt(), interrupt).rejects.toThrow(ForbiddenError)]);
        expect([reads, teardowns]).toEqual([1, 1]);
        const record = await db.handoffReservation.findUniqueOrThrow({ where: { id: slot.id } });
        expect(record.state).toBe('ENDED');
        if (interrupt === 'cancel') expect(record.reason).toBe('CANCELLED');
        expect(record.releasedAt === null).toBe(interrupt === 'teardown');
        if (interrupt === 'teardown') {
          await expect(reserve()).rejects.toThrow('already reserved');
          await slots.destroyed(assignment);
        }
        expect(await db.applicationField.count({ where: { applicationId: app.id } })).toBe(0);
        expect((await db.automationJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('ACTIVE');
      }
      await db.application.update({ where: { id: app.id }, data: { userApprovedAt: new Date() } });
      await expect(admit()).rejects.toThrow(ForbiddenError);
      await db.application.update({ where: { id: app.id }, data: { userApprovedAt: null } });
      const field = await db.applicationField.create({ data: {
        applicationId: app.id, fieldKey: 'name', label: 'Name', fieldType: 'TEXT',
      } });
      await expect(admit()).rejects.toThrow(ForbiddenError);
      await db.applicationField.delete({ where: { id: field.id } });
      await db.browserSession.create({ data: { applicationId: app.id, workerId: 'later' } });
      await expect(admit()).rejects.toThrow(ForbiddenError);
      expect(await db.automationJob.count({ where: { applicationId: app.id } })).toBe(1);

      const rotated = await service.rotate(login.refreshSecret);
      expect(rotated.expiresAt).toEqual(login.expiresAt);
      expect(rotated.refreshSecret !== login.refreshSecret).toBe(true);
      await expect(service.logout(rotated.refreshSecret, peer.sessionId)).rejects.toThrow(UnauthorizedError);
      await check(rotated);
      await expect(service.rotate(login.refreshSecret)).rejects.toThrow(UnauthorizedError);
      await expect(check(rotated)).rejects.toThrow(UnauthorizedError);
      await expect(service.rotate(rotated.refreshSecret)).rejects.toThrow(UnauthorizedError);
      const concurrent = await service.issue(signIn);
      const results = await Promise.allSettled([service.rotate(concurrent.refreshSecret), service.rotate(concurrent.refreshSecret)]);
      expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      await expect(check(concurrent)).rejects.toThrow(UnauthorizedError);
      const stale = await service.issue(signIn);
      await db.$executeRaw`UPDATE login_sessions SET "authenticatedAt" = clock_timestamp() - interval '5 minutes'
        WHERE id = ${stale.sessionId}::uuid`;
      const renewed = await service.rotate(stale.refreshSecret);
      await expect(check(renewed)).rejects.toThrow(UnauthorizedError);
      await service.logout(renewed.refreshSecret, renewed.sessionId);
      await service.logout(renewed.refreshSecret, renewed.sessionId);
      await expect(service.rotate(renewed.refreshSecret)).rejects.toThrow(UnauthorizedError);
      const current = await service.issue(signIn);
      const sibling = await service.issue(signIn);
      await service.logoutAll(current);
      await expect(check(sibling)).rejects.toThrow(UnauthorizedError);
      await expect(service.issue(signIn)).rejects.toThrow(UnauthorizedError);
      await check(peer);
      await db.user.update({ where: { id: other.id }, data: { disabledAt: new Date() } });
      await expect(check(peer)).rejects.toThrow(UnauthorizedError);
    } finally {
      await db.$disconnect();
    }
  }, 15_000,
);
