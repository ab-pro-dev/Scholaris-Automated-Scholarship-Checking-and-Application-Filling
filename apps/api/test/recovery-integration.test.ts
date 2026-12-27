import { AutomationService } from '../src/modules/automation/automation.service.js';
import { ApplicationService } from '../src/modules/applications/application.service.js';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { PrismaClient, type AutomationJobType } from '@scholaris/database';
import { env } from '../src/config/env.js';
import { getAutomationQueue, getRedisConnection } from '../src/modules/automation/automation.queue.js';
import { recoverInterruptedJobs } from '../src/modules/automation/job-recovery.js';

it.runIf(process.env.EXTRACTION_INTEGRATION === '1')(
  'repairs interrupted preparation and never republishes a submission', async () => {
    expect(env.NODE_ENV).toBe('test');
    expect(process.env.DATABASE_URL).toMatch(/^postgresql:\/\/ci:ci@(?:localhost:5432|127\.0\.0\.1:55439)\/scholaris$/);
    expect(env.REDIS_URL).toMatch(/^redis:\/\/127\.0\.0\.1:(?:6379|56379)\/14$/);
    const prisma = new PrismaClient();
    const queue = getAutomationQueue();
    const now = new Date();
    const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);
    const userId = randomUUID();
    const targetUrl = 'https://93.184.216.34/fixture';

    async function fixture(type: AutomationJobType, status: 'QUEUED' | 'ACTIVE', attempts: number,
      options: { paused?: boolean; fresh?: boolean; changed?: boolean; timedOut?: boolean } = {}) {
      const submit = type === 'SUBMIT_APPLICATION';
      const createdAt = ago(options.timedOut ? 700 : 180);
      const app = await prisma.application.create({
        data: {
          user: { connect: { id: userId } },
          scholarship: { create: {
            title: 'Recovery', providerName: 'Fixture', websiteUrl: targetUrl,
            verificationStatus: 'VERIFIED', updatedAt: ago(options.changed ? 10 : 900),
          } },
          status: options.paused ? 'REQUIRES_MANUAL_ACTION' : submit ? 'SUBMITTING' : 'PREPARING',
          updatedAt: createdAt, userApprovedAt: submit ? ago(190) : null,
          fields: type === 'FILL_FORM' ? { create: {
            fieldType: 'TEXT', fieldKey: 'name', label: 'Name', isRequired: true,
          } } : undefined,
          automationJobs: { create: {
            type, status, attempts, createdAt, updatedAt: options.fresh ? ago(5) : createdAt,
          } },
        },
        include: { automationJobs: true },
      });
      const job = app.automationJobs[0];
      const session = await prisma.browserSession.create({ data: {
        jobId: job.id, applicationId: app.id, workerId: 'fixture', updatedAt: createdAt,
        sessionStatus: options.paused ? 'PAUSED_FOR_USER' : 'RUNNING',
      } });
      return {
        id: app.id, jobId: job.id,
        read: () => prisma.application.findUniqueOrThrow({
          where: { id: app.id }, include: { automationJobs: { orderBy: { createdAt: 'asc' } } },
        }),
        session: () => prisma.browserSession.findUniqueOrThrow({ where: { id: session.id } }),
      };
    }

    try {
      env.NODE_ENV = 'development';
      await prisma.user.create({ data: { id: userId, email: randomUUID() + '@example.test' } });
      const orphan = await fixture('EXTRACT_FORM', 'QUEUED', 0);
      await prisma.automationJob.delete({ where: { id: orphan.jobId } });
      const unknown = await fixture('SUBMIT_APPLICATION', 'ACTIVE', 1);
      await prisma.automationJob.delete({ where: { id: unknown.jobId } });
      const missing = await fixture('EXTRACT_FORM', 'QUEUED', 0);
      const interrupted = await fixture('FILL_FORM', 'ACTIVE', 1);
      const exhausted = await fixture('EXTRACT_FORM', 'ACTIVE', 2);
      const blocked = await fixture('EXTRACT_FORM', 'ACTIVE', 1, { changed: true });
      const timeout = await fixture('FILL_FORM', 'QUEUED', 0, { timedOut: true });
      const fresh = await fixture('EXTRACT_FORM', 'ACTIVE', 1, { fresh: true });
      const paused = await fixture('EXTRACT_FORM', 'ACTIVE', 1, { paused: true });
      const queued = await fixture('SUBMIT_APPLICATION', 'QUEUED', 0);
      const beforeClick = await fixture('SUBMIT_APPLICATION', 'ACTIVE', 0);
      const uncertain = await fixture('SUBMIT_APPLICATION', 'ACTIVE', 1);

      await Promise.all([recoverInterruptedJobs(prisma, now), recoverInterruptedJobs(prisma, now)]);
      await recoverInterruptedJobs(prisma, now);
      expect((await orphan.read()).status).toBe('DRAFT');
      expect((await orphan.session()).sessionStatus).toBe('ERROR');
      expect(await unknown.read()).toMatchObject({ status: 'REQUIRES_MANUAL_ACTION', userApprovedAt: null });
      const dispatched = await queue.getJob(missing.jobId);
      expect(dispatched?.data).toMatchObject({ type: 'EXTRACT_FORM', applicationId: missing.id, userId, targetUrl });
      const result = await interrupted.read();
      expect(result.automationJobs).toMatchObject([
        { id: interrupted.jobId, status: 'FAILED' }, { status: 'QUEUED', type: 'FILL_FORM', attempts: 1 },
      ]);
      const replacement = await queue.getJob(result.automationJobs[1].id);
      expect(replacement?.data).toMatchObject({ applicationId: interrupted.id, userId, targetUrl });
      expect((await interrupted.session()).sessionStatus).toBe('ERROR');
      expect((await prisma.automationJob.updateMany({
        where: { id: interrupted.jobId, status: 'ACTIVE' }, data: { status: 'COMPLETED' },
      })).count).toBe(0);
      expect((await fresh.read()).automationJobs).toMatchObject([{ status: 'ACTIVE' }]);
      expect((await paused.session()).sessionStatus).toBe('PAUSED_FOR_USER');
      expect((await paused.read()).status).toBe('REQUIRES_MANUAL_ACTION');
      for (const example of [exhausted, blocked]) {
        expect(await example.read()).toMatchObject({ status: 'DRAFT', automationJobs: [{ status: 'FAILED' }] });
      }
      expect((await timeout.read()).status).toBe('READY_FOR_REVIEW');
      for (const example of [queued, beforeClick, uncertain]) {
        expect(await queue.getJob(example.jobId)).toBeUndefined();
        expect(await example.read()).toMatchObject({
          status: example === uncertain ? 'REQUIRES_MANUAL_ACTION' : 'READY_FOR_REVIEW',
          userApprovedAt: null, automationJobs: [{ status: 'FAILED' }],
        });
      }
      const service = new AutomationService(prisma);
      const review = await new ApplicationService(prisma).getApplicationReview(userId, paused.id);
      const sessionId = (await paused.session()).id;
      expect(review).toMatchObject({ portalUrl: targetUrl, pausedSessionId: sessionId });
      const retry = () => service.resumeSession(userId, sessionId, { userConfirmed: true });
      const results = await Promise.allSettled([retry(), retry()]);
      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      const retried = await paused.read();
      expect(retried.status).toBe('PREPARING');
      expect(retried.automationJobs).toMatchObject([
        { id: paused.jobId, status: 'FAILED' }, { type: 'EXTRACT_FORM', status: 'QUEUED', attempts: 0 },
      ]);
      const check = await queue.getJob(retried.automationJobs[1].id);
      expect(check?.data).toEqual({ jobId: retried.automationJobs[1].id, type: 'EXTRACT_FORM',
        applicationId: paused.id, userId, targetUrl });
      expect((await paused.session()).sessionStatus).toBe('ERROR');
      await check?.remove();
      await dispatched?.remove();
      await replacement?.remove();
    } finally {
      env.NODE_ENV = 'test';
      await Promise.all([prisma.$disconnect(), queue.close()]);
      getRedisConnection().disconnect();
    }
  }, 30000
);
