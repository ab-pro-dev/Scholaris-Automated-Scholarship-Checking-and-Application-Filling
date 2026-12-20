import { describe, it, expect, vi } from 'vitest';
import type { PrismaClient } from '@scholaris/database';
import { BrowserPool } from '../src/browser/browser-pool.js';
import { processBrowserAutomationJob } from '../src/queue/automation.worker.js';
import { ChallengeDetector } from '../src/security/challenge-detector.js';
import { ScreenshotService } from '../src/storage/screenshot.service.js';
import { FormFiller } from '../src/automation/form-filler.js';

function setup() {
  const pool = new BrowserPool();
  const goto = vi.fn();
  const page = { goto, title: async () => 'Fixture', screenshot: async () => Buffer.from('test') };
  const context = {
    route: vi.fn(), routeWebSocket: vi.fn(), newPage: async () => page,
    setDefaultTimeout: vi.fn(), setDefaultNavigationTimeout: vi.fn(), close: vi.fn(),
  };
  const newContext = vi.fn().mockResolvedValue(context);
  vi.spyOn(pool, 'getBrowser').mockResolvedValue({ newContext } as never);
  const screenshots = new ScreenshotService();
  vi.spyOn(screenshots, 'saveScreenshot').mockResolvedValue('fixture.png');
  const detector = new ChallengeDetector();
  vi.spyOn(detector, 'detectChallenge').mockResolvedValue({
    detected: false, challengeType: null, reason: null, selectorFound: null, instructions: '',
  });
  const filler = new FormFiller();
  const fill = vi.spyOn(filler, 'fillForm').mockResolvedValue({
    totalMapped: 1, filledCount: 1, failedCount: 0, skippedCount: 0,
    details: [], draftSaved: false, stoppedShortOfSubmission: true, submissionButtonsFound: [],
  });
  const doc = {
    id: 'doc', userId: 'owner', fileKey: 'documents/owner/unique-file.pdf',
    fileUrl: 'https://example.invalid/unused', name: 'File', mimeType: 'application/pdf',
  };
  const application = {
    fieldMappings: [{ field: { fieldType: 'FILE', fieldKey: 'cv' }, mappedValue: 'doc' }],
    applicationDocuments: [{ targetFieldKey: 'cv', document: doc }],
  };
  const prisma = {
    automationJob: { update: vi.fn() },
    browserSession: { create: async () => ({ id: 'session' }), update: vi.fn() },
    application: { findUnique: vi.fn().mockResolvedValue(application), update: vi.fn() },
    document: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const run = (targetUrl = 'https://93.184.216.34/fixture') => processBrowserAutomationJob({
    userId: 'owner', applicationId: 'app', type: 'FILL_FORM', jobId: 'job', targetUrl,
  }, prisma as unknown as PrismaClient, pool, screenshots, undefined, detector, undefined, filler);
  return { run, goto, newContext, context, doc, application, prisma, fill };
}

describe('Worker access boundaries (TASK-038A)', () => {
  it('blocks unsafe initial navigation and installs browser controls before use', async () => {
    const f = setup();
    expect((await f.run('file:///fixture')).success).toBe(false);
    expect(f.goto).not.toHaveBeenCalled();
    expect(f.newContext).toHaveBeenCalledWith(expect.objectContaining({ serviceWorkers: 'block' }));
    const close = vi.fn();
    await f.context.routeWebSocket.mock.calls[0][1]({ url: () => 'wss://example.invalid/', close });
    expect(close).toHaveBeenCalledOnce();
    expect(f.context.close).toHaveBeenCalledOnce();
  });

  it('only forwards document metadata and the owned key to the filler', async () => {
    const f = setup();
    expect((await f.run()).success).toBe(true);
    expect(f.prisma.application.findUnique.mock.calls[0][0].where).toEqual({ id: 'app', userId: 'owner' });
    expect(f.fill.mock.calls[0][1][0].document).toEqual({
      id: 'doc', name: 'File', fileKey: f.doc.fileKey, mimeType: 'application/pdf',
    });
  });

  it.each(['userId', 'fileKey'] as const)('rejects mismatched %s before filling', async field => {
    const f = setup();
    f.doc[field] = field === 'fileKey' ? 'documents/another/file.pdf' : 'another';
    expect((await f.run()).success).toBe(false);
    expect(f.fill).not.toHaveBeenCalled();
    expect(f.prisma.application.update).not.toHaveBeenCalled();
  });

  it('scopes direct document lookup to the application owner', async () => {
    const f = setup();
    f.application.applicationDocuments = [];
    expect((await f.run()).success).toBe(false);
    expect(f.prisma.document.findUnique).toHaveBeenCalledWith({ where: { id: 'doc', userId: 'owner' } });
    expect(f.fill).not.toHaveBeenCalled();
  });

  it('does not mark the application ready after attachment failure', async () => {
    const f = setup();
    f.fill.mockResolvedValueOnce({
      totalMapped: 1, filledCount: 0, failedCount: 1, skippedCount: 0,
      details: [{ fieldKey: 'cv', fieldType: 'FILE', label: 'CV', status: 'FAILED', value: '' }],
      draftSaved: false, stoppedShortOfSubmission: true, submissionButtonsFound: [],
    });
    expect((await f.run()).success).toBe(false);
    expect(f.prisma.application.update).not.toHaveBeenCalled();
  });
});
