import { expect, it, vi } from 'vitest';
import type { PrismaClient } from '@scholaris/database';
import type { BrowserPool } from '../src/browser/browser-pool.js';
import { FormFiller } from '../src/automation/form-filler.js';
import { FormDetectorService } from '../src/detector/form-detector.service.js';
import { processBrowserAutomationJob } from '../src/queue/automation.worker.js';
import { ChallengeDetector } from '../src/security/challenge-detector.js';
import { ScreenshotService } from '../src/storage/screenshot.service.js';

function fixture() {
  const job = {
    type: 'EXTRACT_FORM' as const, userId: 'student', applicationId: 'app',
    jobId: 'job', targetUrl: 'https://93.184.216.34/fixture',
  };
  const scholarship = { applicationUrl: job.targetUrl, verificationStatus: 'VERIFIED' };
  const db = {
    automationJob: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), update: vi.fn() },
    application: {
      findUnique: vi.fn().mockResolvedValue({ scholarship }),
      update: vi.fn(), updateMany: vi.fn(),
    },
    browserSession: { create: vi.fn().mockResolvedValue({ id: 'session' }), update: vi.fn() },
  };
  const page = {
    goto: vi.fn().mockResolvedValue({ ok: () => true }),
    title: vi.fn(), screenshot: vi.fn().mockResolvedValue(Buffer.from('fixture')),
  };
  const cleanup = vi.fn();
  const pool = { createIsolatedContext: vi.fn().mockResolvedValue({ page, cleanup, blockedRequests: [] }) };
  const screenshots = new ScreenshotService();
  vi.spyOn(screenshots, 'saveScreenshot').mockResolvedValue('fixture.png');
  const challenge = new ChallengeDetector();
  vi.spyOn(challenge, 'detectChallenge').mockResolvedValue({
    detected: false, challengeType: null, reason: null, selectorFound: null, instructions: '',
  });
  const detector = new FormDetectorService();
  const fields = [{
    fieldKey: 'email', label: 'Email', fieldType: 'TEXT' as const, isRequired: true, pageNumber: 1,
    options: null, selector: '#email', placeholder: null, defaultValue: 'private portal value',
  }];
  vi.spyOn(detector, 'detectFormFields').mockResolvedValue({
    formTitle: null, fields, hasMultiPageWizard: false, estimatedPages: 1,
    totalFieldsCount: 1, requiredFieldsCount: 1,
  });
  const filler = new FormFiller();
  const fill = vi.spyOn(filler, 'fillForm');
  const run = () => processBrowserAutomationJob(job, db as unknown as PrismaClient,
    pool as unknown as BrowserPool, screenshots, detector, challenge, undefined, filler);
  return { db, job, scholarship, page, pool, cleanup, fields, fill, run };
}

it('claims one owned job and atomically saves an unfilled draft with metadata only', async () => {
  const f = fixture();
  expect(await f.run()).toMatchObject({ success: true, detectedFieldsCount: 1, filledFieldsCount: 0 });
  expect(f.db.automationJob.updateMany.mock.calls[0][0].where).toEqual({
    id: 'job', applicationId: 'app', type: 'EXTRACT_FORM', status: 'QUEUED',
    application: { userId: 'student', status: 'PREPARING', fields: { none: {} } },
  });
  const write = f.db.application.update.mock.calls[0][0];
  expect(write.where).toMatchObject({ id: 'app', userId: 'student', status: 'PREPARING', fields: { none: {} } });
  expect(write.data).toMatchObject({
    status: 'DRAFT',
    automationJobs: { update: { where: { id: 'job', status: 'ACTIVE' }, data: { status: 'COMPLETED' } } },
  });
  expect(write.data.fields.createMany.data).toEqual([
    { fieldKey: 'email', label: 'Email', fieldType: 'TEXT', isRequired: true, pageNumber: 1 },
  ]);
  expect(f.fill).not.toHaveBeenCalled();
  expect(f.cleanup).toHaveBeenCalledOnce();
});

it('does not open a browser for duplicate or unowned work', async () => {
  const f = fixture();
  f.db.automationJob.updateMany.mockResolvedValue({ count: 0 });
  expect((await f.run()).success).toBe(false);
  expect(f.pool.createIsolatedContext).not.toHaveBeenCalled();
  expect(f.db.application.updateMany).not.toHaveBeenCalled();
});

it.each(['changed', 'suspicious', 'empty', 'http error'])('stops on %s and requests manual action', async reason => {
  const f = fixture();
  if (reason === 'changed') f.job.targetUrl += '/other';
  if (reason === 'suspicious') f.scholarship.verificationStatus = 'SUSPICIOUS';
  if (reason === 'empty') f.fields.length = 0;
  if (reason === 'http error') f.page.goto.mockResolvedValue({ ok: () => false });
  expect((await f.run()).success).toBe(false);
  if (reason === 'changed' || reason === 'suspicious') expect(f.page.goto).not.toHaveBeenCalled();
  expect(f.db.application.update).not.toHaveBeenCalled();
  expect(f.db.application.updateMany.mock.calls[0][0].data.status).toBe('REQUIRES_MANUAL_ACTION');
  expect(f.db.automationJob.update.mock.calls[0][0].data.status).toBe('FAILED');
  expect(f.fill).not.toHaveBeenCalled();
});

it('renews only the claimed job while the browser is busy and stops after cleanup', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture();
    let finish!: () => void;
    f.page.goto.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      return { ok: () => true };
    });
    const result = f.run();
    await vi.advanceTimersByTimeAsync(60000);
    expect(f.db.automationJob.updateMany).toHaveBeenCalledTimes(3);
    expect(f.db.automationJob.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'job', applicationId: 'app', type: 'EXTRACT_FORM', status: 'ACTIVE' },
      data: { updatedAt: expect.any(Date) },
    });
    finish();
    expect((await result).success).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(f.db.automationJob.updateMany).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it('stops renewing if a browser never finishes within the maximum run time', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture();
    let release!: () => void;
    f.page.goto.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { release = resolve; });
      throw new Error('Browser stopped');
    });
    const result = f.run();
    await vi.advanceTimersByTimeAsync(600000);
    const calls = f.db.automationJob.updateMany.mock.calls.length;
    await vi.advanceTimersByTimeAsync(180000);
    expect(f.db.automationJob.updateMany).toHaveBeenCalledTimes(calls);
    release();
    expect((await result).success).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
