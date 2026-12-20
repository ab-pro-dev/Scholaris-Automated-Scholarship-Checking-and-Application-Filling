import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { PrismaClient } from '@scholaris/database';
import { env } from '../src/config/env.js';
import { ApplicationService } from '../src/modules/applications/application.service.js';
import { getAutomationQueue, getRedisConnection } from '../src/modules/automation/automation.queue.js';
import { BrowserPool } from '../../browser-worker/src/browser/browser-pool.js';
import { processBrowserAutomationJob } from '../../browser-worker/src/queue/automation.worker.js';
import { ScreenshotService } from '../../browser-worker/src/storage/screenshot.service.js';
import { fixturePage } from '../../browser-worker/test/fixture-page.js';

it.runIf(process.env.EXTRACTION_INTEGRATION === '1')(
  'dispatches concurrent starts once and persists fields from the queued payload', async () => {
    expect(env.NODE_ENV).toBe('test');
    expect(process.env.DATABASE_URL).toBe('postgresql://ci:ci@localhost:5432/scholaris');
    expect(env.REDIS_URL).toBe('redis://127.0.0.1:6379/14');
    const prisma = new PrismaClient();
    const service = new ApplicationService(prisma);
    const pool = new BrowserPool();
    const dir = await mkdtemp(join(tmpdir(), 'scholaris-extraction-'));
    const queue = getAutomationQueue();
    try {
      // Enable the real producer only in this isolated CI test.
      env.NODE_ENV = 'development';
      const websiteUrl = fixturePage(pool, '<form><label>Student name<input name="student" required></label></form>');
      const user = await prisma.user.create({ data: { email: randomUUID() + '@example.test' } });
      const scholarship = await prisma.scholarship.create({
        data: { title: 'Fixture', providerName: 'Fixture', websiteUrl, verificationStatus: 'VERIFIED' },
      });
      const start = () => service.createApplication(user.id, { scholarshipId: scholarship.id });
      const [first, second] = await Promise.all([start(), start()]);
      expect(first.id).toBe(second.id);
      const jobs = await prisma.automationJob.findMany({ where: { applicationId: first.id } });
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({ status: 'QUEUED', type: 'EXTRACT_FORM' });
      const queued = await queue.getJob(jobs[0].id);
      if (!queued) throw new Error('Missing extraction in Redis');
      const result = await processBrowserAutomationJob(queued.data, prisma, pool, new ScreenshotService(dir));
      expect(result.success, result.error).toBe(true);
      await queued.remove();
      expect(await start()).toMatchObject({ id: first.id, status: 'DRAFT' });
      const draft = await prisma.application.findUniqueOrThrow({
        where: { id: first.id }, include: { fields: true, automationJobs: true, fieldMappings: true },
      });
      expect(draft.fields).toMatchObject([{ fieldKey: 'student', isRequired: true }]);
      expect(draft.automationJobs).toMatchObject([{ status: 'COMPLETED', attempts: 1 }]);
      expect(draft.fieldMappings).toHaveLength(0);
      expect(draft.submittedAt).toBeNull();
    } finally {
      env.NODE_ENV = 'test';
      await Promise.all([pool.close(), prisma.$disconnect(), queue.close(), rm(dir, { recursive: true })]);
      getRedisConnection().disconnect();
    }
  }, 60000
);
