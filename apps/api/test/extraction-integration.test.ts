import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { PrismaClient } from '@scholaris/database';
import { buildApp } from '../src/app.js';
import * as producer from '../src/modules/automation/automation.queue.js';
import { env } from '../src/config/env.js';
import { matchExtractedDrafts } from '../src/modules/applications/extracted-drafts.js';
import { S3Service } from '../src/modules/documents/s3.service.js';
import { ApplicationService } from '../src/modules/applications/application.service.js';
import { getAutomationQueue, getRedisConnection } from '../src/modules/automation/automation.queue.js';
import { BrowserPool } from '../../browser-worker/src/browser/browser-pool.js';
import { processBrowserAutomationJob } from '../../browser-worker/src/queue/automation.worker.js';
import { ScreenshotService } from '../../browser-worker/src/storage/screenshot.service.js';
import { fixturePage } from '../../browser-worker/test/fixture-page.js';

it.runIf(process.env.EXTRACTION_INTEGRATION === '1')(
  'extracts, matches, accepts answers and verifies a separate, explicitly approved local submission', async () => {
    expect(env.NODE_ENV).toBe('test');
    expect(process.env.DATABASE_URL).toMatch(/^postgresql:\/\/ci:ci@(?:localhost:5432|127\.0\.0\.1:55439)\/scholaris$/);
    expect(env.REDIS_URL).toMatch(/^redis:\/\/127\.0\.0\.1:(?:6379|56379)\/14$/);
    expect(env.S3_ENDPOINT).toBe('http://127.0.0.1:59039');
    expect(env.S3_BUCKET).toBe('ci-previews');
    await new S3Service().ensureBucketExists();
    const prisma = new PrismaClient();
    const app = await buildApp();
    app.prisma = prisma;
    await app.ready();
    const service = new ApplicationService(prisma);
    const pool = new BrowserPool();
    const dir = await mkdtemp(join(tmpdir(), 'scholaris-extraction-'));
    const queue = getAutomationQueue();
    try {
      // Enable the real producer only in this isolated CI test.
      env.NODE_ENV = 'development';
      const html = '<form><label>First name<input name="first_name" required></label><label>Portfolio<input name="portfolio" required></label><label>Transcript<input type="file" name="transcript" required></label><button type="submit">Submit</button></form>';
      const websiteUrl = fixturePage(pool, html);
      const user = await prisma.user.create({ data: { email: randomUUID() + '@example.test' } });
      await prisma.userProfile.create({ data: {
        userId: user.id, firstName: 'Test', lastName: 'Student', fullName: 'Test Student',
        nationality: 'Ethiopia', residenceCountry: 'Ethiopia', city: 'Addis Ababa',
      } });
      const client = new S3Client({
        region: env.S3_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: true,
        credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
      });
      const fileKey = `documents/${user.id}/transcript.pdf`;
      const put = (content: string) => client.send(new PutObjectCommand({
        Bucket: env.S3_BUCKET, Key: fileKey, Body: content,
      }));
      const original = 'reviewed transcript';
      await put(original);
      await prisma.document.create({ data: {
        userId: user.id, name: 'Transcript.pdf', category: 'TRANSCRIPT', fileKey,
        mimeType: 'application/pdf', sizeBytes: original.length, checksum: 'a'.repeat(64),
      } });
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
      expect(draft.fields).toHaveLength(3);
      expect(draft.automationJobs).toMatchObject([{ status: 'COMPLETED', attempts: 1 }]);
      expect(draft.fieldMappings).toHaveLength(0);
      expect(draft.submittedAt).toBeNull();
      expect((await service.getApplicationReview(user.id, first.id)).matchingPending).toBe(true);
      expect(await matchExtractedDrafts(prisma)).toBe(0);
      expect(await matchExtractedDrafts(prisma)).toBe(0);
      const review = await service.getApplicationReview(user.id, first.id);
      expect(review).toMatchObject({
        status: 'WAITING_FOR_INPUT', matchingPending: false,
        summary: { totalFieldsCount: 3, filledFieldsCount: 2, unresolvedCount: 1 },
      });
      expect(review.sections.flatMap(s => s.fields)).toContainEqual(
        expect.objectContaining({ fieldKey: 'first_name', mappedValue: 'Test' })
      );
      await expect(service.fillApplication(user.id, first.id)).rejects.toMatchObject({ code: 'FILL_NOT_READY' });
      await service.resolveMissingInfo(user.id, first.id, {
        missingInfoId: review.unresolvedMissingItems[0].id, userResponse: 'Reviewed answer',
      });
      await expect(service.approveApplication(user.id, first.id, { consentConfirmed: true, consentSignature: 'Test Student' }))
        .rejects.toMatchObject({ code: 'PREVIEW_REQUIRED' });
      const requestFill = (sub: string, payload = {}) => app.inject({
        method: 'POST', url: `/api/v1/applications/${first.id}/fill`, payload,
        headers: { authorization: 'Bearer ' + app.jwt.sign({ sub, email: user.email, role: 'STUDENT' }) },
      });
      expect((await requestFill(randomUUID())).statusCode).toBe(403);
      expect((await requestFill(user.id, { fieldValues: { first_name: 'Override' } })).statusCode).toBe(400);
      const outage = vi.spyOn(producer, 'enqueueAutomationJob').mockResolvedValueOnce(false);
      try {
        expect((await requestFill(user.id)).statusCode).toBe(503);
        expect(await service.getApplicationReview(user.id, first.id)).toMatchObject({
          status: 'READY_FOR_REVIEW', fillStatus: 'FAILED',
        });
      } finally {
        outage.mockRestore();
      }
      const response = await requestFill(user.id);
      expect(response.statusCode).toBe(202);
      const requested = response.json().data;
      await expect(service.fillApplication(user.id, first.id)).rejects.toMatchObject({ code: 'FILL_NOT_READY' });
      const fill = await queue.getJob(requested.jobId);
      if (!fill) throw new Error('Missing preview in Redis');
      expect(JSON.stringify(fill.data)).not.toContain('Reviewed answer');
      expect(fill.data.userApproved).toBeUndefined();
      expect((await service.getApplicationReview(user.id, first.id)).fillStatus).toBe('QUEUED');
      fixturePage(pool, html);
      let submitted = false;
      const context = pool.createIsolatedContext.bind(pool);
      pool.createIsolatedContext = async () => {
        const session = await context();
        await session.page.exposeFunction('reportSubmit', () => { submitted = true; });
        await session.page.addInitScript(() => {
          document.addEventListener('submit', event => {
            event.preventDefault();
            void (window as unknown as { reportSubmit: () => Promise<void> }).reportSubmit();
          }, true);
        });
        return session;
      };
      const preview = await processBrowserAutomationJob(fill.data, prisma, pool, new ScreenshotService(dir));
      expect(preview.success, preview.error).toBe(true);
      expect(preview.filledFieldsCount).toBe(3);
      expect(submitted).toBe(false);
      await fill.remove();
      let ready = await service.getApplicationReview(user.id, first.id);
      expect(ready).toMatchObject({ status: 'READY_FOR_REVIEW', fillStatus: 'COMPLETED', userApprovedAt: null });
      expect(ready.summary.canAuthorizeSubmission).toBe(true);
      expect(ready.previewScreenshotUrl).toMatch(/^data:image\/jpeg;base64,/);
      await expect(service.getApplicationReview(randomUUID(), first.id)).rejects.toMatchObject({ statusCode: 403 });
      const sign = (previewJobId: string) => service.approveApplication(user.id, first.id, {
        consentConfirmed: true, consentSignature: 'Test Student', previewJobId,
      });
      const oldPreview = ready.previewJobId!;
      const portfolio = draft.fields.find(field => field.fieldKey === 'portfolio')!;
      await service.updateFieldMapping(user.id, first.id, { fieldId: portfolio.id, mappedValue: 'Edited answer' });
      expect(await service.getApplicationReview(user.id, first.id)).toMatchObject({
        fillStatus: 'STALE', previewScreenshotUrl: null, summary: { canAuthorizeSubmission: false },
      });
      await expect(sign(oldPreview)).rejects.toMatchObject({ code: 'PREVIEW_REQUIRED' });
      const replacement = await service.fillApplication(user.id, first.id);
      const replacementJob = await queue.getJob(replacement.jobId);
      if (!replacementJob) throw new Error('Missing replacement preview');
      fixturePage(pool, html);
      const refreshed = await processBrowserAutomationJob(replacementJob.data, prisma, pool, new ScreenshotService(dir));
      expect(refreshed.success, refreshed.error).toBe(true);
      await replacementJob.remove();
      ready = await service.getApplicationReview(user.id, first.id);
      expect(ready.previewJobId).toBe(replacement.jobId);
      await expect(sign(oldPreview)).rejects.toMatchObject({ code: 'PREVIEW_REQUIRED' });
      await sign(ready.previewJobId!);
      const unavailable = vi.spyOn(producer, 'enqueueAutomationJob').mockResolvedValueOnce(false);
      try {
        await expect(service.submitApplication(user.id, first.id)).rejects.toMatchObject({ code: 'SUBMISSION_QUEUE_UNAVAILABLE' });
      } finally {
        unavailable.mockRestore();
      }
      await expect(service.submitApplication(user.id, first.id)).rejects.toMatchObject({ statusCode: 403 });
      const runSubmission = async (markup: string) => {
        await sign(ready.previewJobId!);
        const dispatch = await service.submitApplication(user.id, first.id);
        const queued = await queue.getJob(dispatch.jobId);
        if (!queued) throw new Error('Missing submission job');
        expect(JSON.stringify(queued.data)).not.toContain('Edited answer');
        // Playwright intercepts every URL. Only this in-memory form can receive the event.
        fixturePage(pool, markup + `<script>
          document.querySelector('form').onsubmit = event => {
            event.preventDefault();
            const values = new FormData(event.target);
            if (values.get('first_name') === 'Test' && values.get('portfolio') === 'Edited answer'
                && values.get('transcript').name === 'Transcript.pdf') {
              document.body.innerHTML = '<p>Application submitted successfully</p><p>Confirmation Reference: TEST-1234</p>';
            }
          };
        </script>`);
        const outcome = await processBrowserAutomationJob(queued.data, prisma, pool, new ScreenshotService(dir));
        await queued.remove();
        if (outcome.success) {
          const repeat = await processBrowserAutomationJob(queued.data, prisma, pool, new ScreenshotService(dir));
          expect(repeat.success).toBe(false);
          expect(await prisma.automationJob.findUnique({ where: { id: dispatch.jobId } }))
            .toMatchObject({ status: 'COMPLETED', attempts: 1 });
        }
        return outcome;
      };
      await put('modified transcript');
      expect((await runSubmission(html)).success).toBe(false);
      expect(await prisma.application.findUnique({ where: { id: first.id } }))
        .toMatchObject({ status: 'READY_FOR_REVIEW', userApprovedAt: null });
      await put(original);
      expect((await runSubmission(html.replace('Portfolio', 'Different question'))).success).toBe(false);
      await expect(service.submitApplication(user.id, first.id)).rejects.toMatchObject({ statusCode: 403 });
      const completed = await runSubmission(html);
      expect(completed.success, completed.error).toBe(true);
      expect(await prisma.application.findUnique({ where: { id: first.id } }))
        .toMatchObject({ status: 'SUBMITTED', notes: expect.stringContaining('TEST-1234') });
      client.destroy();
    } finally {
      env.NODE_ENV = 'test';
      await Promise.all([pool.close(), app.close(), queue.close(), rm(dir, { recursive: true })]);
      getRedisConnection().disconnect();
    }
  }, 60000
);
