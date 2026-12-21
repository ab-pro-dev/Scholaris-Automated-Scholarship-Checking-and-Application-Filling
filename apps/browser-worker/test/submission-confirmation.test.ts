import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@scholaris/database';
import type { BrowserPool } from '../src/browser/browser-pool.js';
import type { ScreenshotService } from '../src/storage/screenshot.service.js';
import { ChallengeDetector } from '../src/security/challenge-detector.js';
import * as reviewed from '../src/automation/reviewed-form.js';
import { FormFiller } from '../src/automation/form-filler.js';
import { processBrowserAutomationJob } from '../src/queue/automation.worker.js';

const receipt = 'Application Submitted Successfully\nConfirmation Reference: SCH-2026-E2E';

function fixture(after: string, before = 'Submit Application') {
  vi.useFakeTimers();

  const detector = new ChallengeDetector();
  vi.spyOn(detector, 'detectChallenge').mockResolvedValue({
    detected: false, challengeType: null, reason: null, selectorFound: null, instructions: '',
  });
  const click = vi.fn().mockResolvedValue(true);
  vi.spyOn(reviewed, 'captureReviewedForm').mockResolvedValue({ digest: 'digest', click, unchanged: vi.fn() });
  vi.spyOn(FormFiller.prototype, 'fillForm').mockResolvedValue({
    totalMapped: 1, filledCount: 1, failedCount: 0, skippedCount: 0, details: [],
    draftSaved: false, stoppedShortOfSubmission: true, submissionButtonsFound: [],
  });
  const invalid = vi.fn().mockResolvedValue(0);
  const page = {
    goto: vi.fn().mockResolvedValue({ ok: () => true }), url: () => 'https://93.184.216.34/apply', title: async () => 'Test portal', screenshot: async () => Buffer.from('fixture'),
    locator: (selector: string) => {
      if (selector === 'body') return { innerText: async () => click.mock.calls.length ? after : before };
      return { count: invalid };
    },
  };
  const pool = { createIsolatedContext: async () => ({ page, context: { setOffline: vi.fn(), route: vi.fn() }, blockedRequests: [], cleanup: vi.fn() }) };
  const saveScreenshot = vi.fn().mockResolvedValue('proof.png');
  const application = {
    findUnique: async () => ({
      scholarship: { websiteUrl: page.url(), verificationStatus: 'VERIFIED' },
      notes: 'Signed\nApproved preview: preview',
      automationJobs: [{ id: 'preview', status: 'COMPLETED', createdAt: new Date(),
        browserSessions: [{ lastScreenshotUrl: 'previews/student/app/preview-digest.jpg' }] }],
      fields: [], fieldMappings: [{ mappedValue: 'Test', field: { applicationId: 'app', fieldType: 'TEXT' } }],
    }),
    findUniqueOrThrow: async () => ({ notes: 'Consent recorded' }),
    update: vi.fn(), updateMany: vi.fn(),
  };
  const automationJob = { update: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
  const browserSession = { create: async () => ({ id: 'session' }), update: vi.fn() };
  async function run() {
    const result = processBrowserAutomationJob({
      jobId: 'job', applicationId: 'app', userId: 'student', targetUrl: 'https://93.184.216.34/apply',
      type: 'SUBMIT_APPLICATION', userApproved: true, userApprovedAt: new Date(),
    }, { application, automationJob, browserSession } as unknown as PrismaClient,
    pool as unknown as BrowserPool, { saveScreenshot } as unknown as ScreenshotService,
    undefined, detector);
    await vi.runAllTimersAsync();
    return result;
  }
  return { run, click, application, automationJob, invalid, saveScreenshot, pool, browserSession };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Submission outcomes (TASK-034)', () => {
  it('restores review without clicking when the remote context is unavailable', async () => {
    const f = fixture(receipt);
    vi.spyOn(f.pool, 'createIsolatedContext').mockRejectedValueOnce(new Error('Browser offline'));
    expect(await f.run()).toMatchObject({ success: false, error: 'Browser offline', blockedRequestsCount: 0 });
    expect(f.click).not.toHaveBeenCalled();
    expect(f.application.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: 'student', id: 'app', status: 'SUBMITTING', userApprovedAt: expect.any(Date),
        automationJobs: { some: { id: 'job', attempts: 0 } },
      }),
      data: { status: 'READY_FOR_REVIEW', userApprovedAt: null },
    });
    expect(f.browserSession.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sessionStatus: 'ERROR' }),
    }));
    expect(f.automationJob.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });

  it('stores new evidence together with status and preserves consent', async () => {
    const f = fixture(receipt);
    expect((await f.run()).success).toBe(true);
    expect(f.click).toHaveBeenCalledTimes(1);
    expect(f.application.update).toHaveBeenCalledWith({
      where: { id: 'app', userId: 'student', status: 'SUBMITTING' },
      data: {
        status: 'SUBMITTED', submittedAt: expect.any(Date), submissionProofUrl: 'proof.png',
        notes: 'Consent recorded\nConfirmed with reference: SCH-2026-E2E',
      },
    });
    expect(f.application.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['no response', 'Submit Application', 'Submit Application'],
    ['generic thank-you', 'Thank you!\nReference: ABCD', ''],
    ['pending confirmation', 'Application received\nConfirmation: Pending', ''],
    ['missing reference', 'Application received', ''],
    ['old receipt', receipt, receipt],
    ['draft reference', receipt, 'Application ID: SCH-2026-E2E'],
    ['conflicting error', receipt + '\nEmail is required', ''],
    ['portal error', receipt + '\nError: missing document', ''],
    ['validation error', 'Please correct the errors', ''],
  ])('requires manual review for %s', async (_, after, before) => {
    const f = fixture(after, before);
    expect((await f.run()).success).toBe(false);
    expect(f.application.update).not.toHaveBeenCalled();
    expect(f.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'app', userId: 'student', status: 'SUBMITTING' },
      data: { status: 'REQUIRES_MANUAL_ACTION', userApprovedAt: null },
    });
    expect(f.automationJob.update).toHaveBeenLastCalledWith({
      where: { id: 'job', status: 'ACTIVE' }, data: { status: 'FAILED', errorLog: expect.any(String) },
    });
    expect(f.saveScreenshot).toHaveBeenCalledWith(expect.any(Buffer), 'job', 'error');
  });

  it('rejects a receipt alongside invalid controls', async () => {
    const f = fixture(receipt);
    f.invalid.mockResolvedValue(1);
    expect((await f.run()).success).toBe(false);
    expect(f.application.update).not.toHaveBeenCalled();
  });

  it('rejects a transient receipt followed by a validation error', async () => {
    const f = fixture(receipt);
    f.invalid.mockResolvedValueOnce(0).mockResolvedValue(1);
    expect((await f.run()).success).toBe(false);
    expect(f.application.update).not.toHaveBeenCalled();
  });

  it('bounds the click deadline even with most of the consent window remaining', async () => {
    const f = fixture(receipt);
    const started = Date.now();
    await f.run();
    expect(f.click).toHaveBeenCalledWith(started + 30000);
  });

  it('limits the browser click wait to the remaining consent window', async () => {
    const f = fixture(receipt);
    const deadline = Date.now() + 600000;
    f.automationJob.updateMany.mockResolvedValueOnce({ count: 1 }).mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 599000);
      return { count: 1 };
    });
    await f.run();
    expect(f.click).toHaveBeenCalledWith(deadline);
  });

  it('requires a new signature when approval expires during the job claim', async () => {
    const f = fixture(receipt);
    const signed = new Date();
    f.automationJob.updateMany.mockResolvedValueOnce({ count: 1 }).mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 600000);
      return { count: 1 };
    });
    expect((await f.run()).success).toBe(false);
    expect(f.click).not.toHaveBeenCalled();
    expect(f.automationJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ application: expect.objectContaining({ userId: 'student', status: 'SUBMITTING', userApprovedAt: signed }) }),
    }));
    expect(f.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'app', userId: 'student', status: 'SUBMITTING', userApprovedAt: signed,
        automationJobs: { some: { id: 'job', attempts: 1 } } },
      data: { status: 'READY_FOR_REVIEW', userApprovedAt: null },
    });
  });

  it('restores review when the final browser check rejects a changed form', async () => {
    const f = fixture(receipt);
    f.click.mockResolvedValue(false);
    expect((await f.run()).success).toBe(false);
    expect(f.application.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'READY_FOR_REVIEW', userApprovedAt: null },
    }));
  });

  it('does not click again when the attempt was already claimed', async () => {
    const f = fixture(receipt);
    f.automationJob.updateMany.mockResolvedValue({ count: 0 });
    expect((await f.run()).success).toBe(false);
    expect(f.click).not.toHaveBeenCalled();
  });

  it.each(['click', 'saveScreenshot'] as const)('handles %s failure without replay', async (step) => {
    const f = fixture(receipt);
    f[step].mockRejectedValueOnce(new Error('Interrupted'));
    expect((await f.run()).success).toBe(false);
    expect(f.click).toHaveBeenCalledTimes(1);
    expect(f.application.updateMany).toHaveBeenCalledOnce();
    expect(f.application.update).not.toHaveBeenCalled();
  });
});
