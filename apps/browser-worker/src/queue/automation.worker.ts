import { Worker, Job } from 'bullmq';
import { AUTOMATION_HEARTBEAT_MS, AUTOMATION_MAX_RUN_MS, SUBMISSION_APPROVAL_MS } from '@scholaris/shared';
import { PrismaClient } from '@scholaris/database';
import {
  BROWSER_AUTOMATION_QUEUE_NAME,
  AutomationJobData,
  AutomationJobResult,
  getRedisConnection,
} from './automation.queue.js';
import { BrowserPool } from '../browser/browser-pool.js';
import { ScreenshotService } from '../storage/screenshot.service.js';
import { SubmissionGuard, MandatorySubmissionApprovalError } from '../security/submission-guard.js';
import { FormDetectorService, type FormDetectionResult } from '../detector/form-detector.service.js';
import { ChallengeDetector } from '../security/challenge-detector.js';
import { HandoffProtocolService } from '../security/handoff-protocol.service.js';
import { FormFiller, FieldToFill } from '../automation/form-filler.js';
import { evaluateRequestSafety } from '../security/network-firewall.js';
import type { DocumentPayload } from '../automation/file-uploader.js';
import { waitForReceipt } from '../automation/submission-confirmation.js';
import { captureReviewedForm, loadReviewedDocuments } from '../automation/reviewed-form.js';
import { env } from '../config/env.js';

export async function processBrowserAutomationJob(
  jobData: AutomationJobData,
  prisma: PrismaClient,
  browserPool: BrowserPool,
  screenshotService: ScreenshotService,
  formDetector: FormDetectorService = new FormDetectorService(prisma),
  challengeDetector: ChallengeDetector = new ChallengeDetector(),
  handoffService: HandoffProtocolService = new HandoffProtocolService(),
  formFiller: FormFiller = new FormFiller()
): Promise<AutomationJobResult> {
  const { jobId, applicationId, type, userApproved, userApprovedAt, userId } = jobData;
  let targetUrl = jobData.targetUrl;
  let extracted: FormDetectionResult | undefined;
  const extractionStatus = jobData.isResumed ? 'REQUIRES_MANUAL_ACTION' : 'PREPARING';

  if (type === 'SUBMIT_APPLICATION') {
    if (!applicationId || !userId || !jobId || jobData.fieldValues || jobData.isResumed ||
        !userApproved || !userApprovedAt || !Number.isFinite(new Date(userApprovedAt).getTime())) {
      return { success: false, error: 'Explicit student authorization required before submitting.', blockedRequestsCount: 0 };
    }
    // A delayed or duplicate delivery must not reopen a completed job or
    // invalidate consent while another worker is submitting.
    const started = await prisma.automationJob.updateMany({
      where: {
        id: jobId, applicationId, type, status: 'QUEUED', attempts: 0,
        application: { userId, status: 'SUBMITTING', userApprovedAt: new Date(userApprovedAt) },
      },
      data: { status: 'ACTIVE' },
    });
    if (!started.count) return { success: false, error: 'Submission unavailable or already claimed.', blockedRequestsCount: 0 };
  } else if (type === 'FILL_FORM') {
    if (!applicationId || !userId || !jobId || jobData.fieldValues || jobData.isResumed || userApproved) {
      return { success: false, error: 'Invalid preview request.', blockedRequestsCount: 0 };
    }
    const claim = await prisma.automationJob.updateMany({
      where: {
        id: jobId, applicationId, type, status: 'QUEUED',
        application: { userId, status: 'PREPARING' },
      },
      data: { status: 'ACTIVE', attempts: { increment: 1 } },
    });
    if (!claim.count) return { success: false, error: 'Preview already claimed or unavailable.', blockedRequestsCount: 0 };
  } else if (type === 'EXTRACT_FORM') {
    // Only a queued job belonging to this student can start a fresh inspection.
    const claim = applicationId && userId && jobId && await prisma.automationJob.updateMany({
      where: {
        id: jobId, applicationId, type, status: 'QUEUED',
        application: { userId, status: extractionStatus, fields: { none: {} } },
      },
      data: { status: 'ACTIVE', attempts: { increment: 1 } },
    });
    if (!claim || !claim.count) {
      return { success: false, error: 'Extraction job unavailable or already claimed.', blockedRequestsCount: 0 };
    }
  } else {
    try {
      await prisma.automationJob.update({
        where: { id: jobId },
        data: { status: 'ACTIVE' },
      });
    } catch {
      console.warn('Could not mark the job active.');
    }
  }

  // Only the worker that won the database claim can renew a job. A heartbeat
  // cannot reopen a job retired by recovery, cancellation or completion.
  const renewUntil = Date.now() + AUTOMATION_MAX_RUN_MS;
  let renewing = false;
  const heartbeat = type === 'VERIFY_URL' ? undefined : setInterval(async () => {
    if (Date.now() >= renewUntil) {
      clearInterval(heartbeat);
      return;
    }
    if (renewing) return;
    renewing = true;
    try {
      await prisma.automationJob.updateMany({
        where: { id: jobId, applicationId, type, status: 'ACTIVE' },
        data: { updatedAt: new Date() },
      });
    } catch {
      console.warn('Automation heartbeat failed. Will retry while the job is active.');
    } finally {
      renewing = false;
    }
  }, AUTOMATION_HEARTBEAT_MS);
  heartbeat?.unref();

  // 2. Create BrowserSession record
  let browserSessionId: string | null = null;
  try {
    const session = await prisma.browserSession.create({
      data: {
        jobId,
        applicationId,
        workerId: `worker-${process.pid}`,
        sessionStatus: 'RUNNING',
      },
    });
    browserSessionId = session.id;
  } catch {
    // Record creation optional in unit tests
  }

  // 3. Obtain isolated ephemeral browser context
  let session: Awaited<ReturnType<BrowserPool['createIsolatedContext']>> | undefined;

  let receipt: string | undefined;
  let reviewed: Awaited<ReturnType<typeof captureReviewedForm>> | undefined;
  let restoring = false;
  let claimedHere = false;
  let submissionAttempted = false;
  try {
    if (type === 'SUBMIT_APPLICATION') {
      await SubmissionGuard.assertCanExecuteAction('SUBMIT', 'final_submit', userApproved === true, userApprovedAt);
    }
    if (type === 'EXTRACT_FORM' || type === 'FILL_FORM' || type === 'SUBMIT_APPLICATION') {
      const application = await prisma.application.findUnique({
        where: { id: applicationId, userId },
        select: { scholarship: { select: { applicationUrl: true, websiteUrl: true, verificationStatus: true } } },
      });
      if (!application || application.scholarship.verificationStatus === 'SUSPICIOUS') {
        throw new Error('Form inspection is unavailable for this scholarship.');
      }
      // The database, not a caller-supplied queue URL, determines the destination.
      targetUrl = application.scholarship.applicationUrl || application.scholarship.websiteUrl;
      if (!jobData.isResumed && targetUrl !== jobData.targetUrl) {
        throw new Error('Scholarship destination changed before inspection.');
      }
    }
    session = await browserPool.createIsolatedContext();
    // 4. Navigate to target URL with firewall protection
    const navigation = await evaluateRequestSafety(targetUrl, true);
    if (!navigation.allowed) throw new Error(`Blocked navigation: ${navigation.reason}`);
    const response = await session.page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: env.BROWSER_TIMEOUT_MS,
    });

    const pageTitle = await session.page.title();

    // 5. Detect Blocking Challenges (CAPTCHA, Login Walls, MFA)
    const challengeResult = await challengeDetector.detectChallenge(session.page);
    if (challengeResult.detected) {
      if (type === 'SUBMIT_APPLICATION') throw new MandatorySubmissionApprovalError('Portal challenge. Review and sign again.');
      if (type === 'FILL_FORM') throw new Error('Portal requires manual verification before preview.');
      if (type === 'EXTRACT_FORM') {
        await prisma.application.update({
          where: {
            id: applicationId, userId, status: extractionStatus,
            automationJobs: { some: { id: jobId, status: 'ACTIVE' } },
          },
          data: { status: 'REQUIRES_MANUAL_ACTION' },
        });
      }
      const handoff = await handoffService.initiateHandoff({
        page: session.page,
        jobData,
        browserSessionId,
        challenge: challengeResult,
        prisma,
        screenshotService,
      });

      return {
        success: false,
        pageTitle,
        detectedFieldsCount: 0,
        filledFieldsCount: 0,
        screenshotPath: handoff.screenshotPath,
        blockedRequestsCount: session.blockedRequests.length,
        isPausedForUser: true,
        pauseReason: handoff.reason,
        challengeType: handoff.challengeType || undefined,
        error: handoff.reason,
      };
    }

    // 6. Execute Job Type Action
    let detectedFieldsCount = 0;
    let filledFieldsCount = 0;

    if (type === 'EXTRACT_FORM') {
      if (!response?.ok()) throw new Error('The portal did not return a readable application page.');
      extracted = await formDetector.detectFormFields(session.page, { timeoutMs: env.BROWSER_TIMEOUT_MS });
      detectedFieldsCount = extracted.fields.length;
      if (!detectedFieldsCount) throw new Error('No application fields found. Check the portal manually.');
    } else if (type === 'FILL_FORM' || type === 'SUBMIT_APPLICATION') {
      restoring = type === 'SUBMIT_APPLICATION';
      if (!response?.ok() || new URL(session.page.url()).href !== new URL(targetUrl).href) {
        throw new Error('The application page changed or could not be loaded.');
      }
      // Keep restoration offline, including any portal autosave handlers.
      await session.context.setOffline(true);
      let released = false;
      const origin = new URL(targetUrl).origin;
      await session.context.route('**/*', route =>
        released && new URL(route.request().url()).origin === origin ? route.fallback() : route.abort()
      );
      let preview: { id: string; key: string; createdAt: Date } | undefined;
      const fieldsToFill: FieldToFill[] = [];

      // 1. Load application field mappings and attached documents from PostgreSQL
      if (applicationId) {
        const application = await prisma.application.findUnique({
          where: {
            id: applicationId, userId,
            ...(restoring ? {
              status: 'SUBMITTING', userApprovedAt: new Date(userApprovedAt!),
              automationJobs: { some: { id: jobId, type: 'SUBMIT_APPLICATION', status: 'ACTIVE', attempts: 0 } },
            } : { status: 'PREPARING' }),
            scholarship: { verificationStatus: { not: 'SUSPICIOUS' } },
            missingInformation: { none: { isResolved: false } },
          },
          include: {
            fields: true,
            automationJobs: {
              where: { type: 'FILL_FORM' }, orderBy: { createdAt: 'desc' }, take: 1,
              include: { browserSessions: { where: { sessionStatus: 'COMPLETED' }, take: 1 } },
            },
            fieldMappings: { include: { field: true } },
            applicationDocuments: { include: { document: true } },
          },
        });
        if (!application) throw new Error('Application unavailable for this student.');

        if (restoring) {
          const fill = application.automationJobs[0];
          const key = fill?.browserSessions[0]?.lastScreenshotUrl;
          if (!fill || fill.status !== 'COMPLETED' || !key ||
              !application.notes?.endsWith(`\nApproved preview: ${fill.id}`) ||
              application.fieldMappings.some(m => m.updatedAt > fill.createdAt)) {
            throw new Error('A current signed preview is required.');
          }
          preview = { id: fill.id, key, createdAt: fill.createdAt };
        }
        if (application.fields.some(f => f.isRequired &&
            !application.fieldMappings.some(m => m.fieldId === f.id && m.mappedValue.trim()))) {
          throw new Error('Required answers are missing.');
        }
        for (const mapping of application.fieldMappings) {
          if (!mapping.mappedValue.trim()) continue;
          if (mapping.field.applicationId !== applicationId ||
              (mapping.sourceType === 'AI_DRAFT' && !mapping.isEditedByUser)) {
            throw new Error('Unconfirmed or unavailable field.');
          }
          let documentPayload: DocumentPayload | null = null;
          if (mapping.field.fieldType === 'FILE' || mapping.sourceType === 'DOCUMENT') {
            const attachment = application.applicationDocuments.find(
              ad => ad.documentId === mapping.mappedValue
            );
            const doc = attachment?.document ?? (mapping.mappedValue
              ? await prisma.document.findUnique({
                  where: { id: mapping.mappedValue, userId: jobData.userId },
                })
              : null);
            if (!doc && mapping.mappedValue) throw new Error('Document unavailable for this student.');
            if (doc) {
              if (doc.userId !== jobData.userId || !doc.fileKey.startsWith(`documents/${jobData.userId}/`)) {
                throw new Error('Document unavailable for this student.');
              }
              documentPayload = { id: doc.id, name: doc.name, mimeType: doc.mimeType, fileKey: doc.fileKey };
            }
          }

          fieldsToFill.push({
            fieldId: mapping.fieldId,
            fieldKey: mapping.field.fieldKey,
            label: mapping.field.label,
            fieldType: mapping.field.fieldType,
            value: mapping.mappedValue,
            options: mapping.field.options as string[] | null,
            pageNumber: mapping.field.pageNumber,
            document: documentPayload,
          });
        }
      }

      if (!fieldsToFill.length) throw new Error('No reviewed answers to preview.');

      await loadReviewedDocuments(fieldsToFill);
      // 3. Execute automated form filling via FormFiller
      const fillSummary = await formFiller.fillForm(session.page, fieldsToFill, {
        typingDelayMs: env.NODE_ENV === 'test' ? 0 : 30,
        autoSaveDraft: false,
        handlePagination: false,
      });

      if (fillSummary.details.some(field => field.fieldType === 'FILE' && field.status === 'FAILED')) {
        throw new Error('Document attachment failed. Check the vault and retry.');
      }
      detectedFieldsCount = fillSummary.totalMapped;
      filledFieldsCount = fillSummary.filledCount;

      if (filledFieldsCount !== fieldsToFill.length || fillSummary.failedCount || fillSummary.skippedCount) {
        throw new Error('Could not preview every saved answer.');
      }
      reviewed = await captureReviewedForm(session.page, fieldsToFill, targetUrl);
      if (type === 'SUBMIT_APPLICATION') {
        if (!preview || !applicationId ||
            preview.key !== `previews/${userId}/${applicationId}/${preview.id}-${reviewed.digest}.jpg`) {
          throw new Error('The form or saved answers changed.');
        }
        const before = await session.page.locator('body').innerText();

        // Keep the request gate closed while reconnecting. Claim the click
        // only after that wait, so a recovered worker cannot act on old state.
        await session.context.setOffline(false);
        // A stalled worker can receive the same BullMQ job again after a click.
        const claim = await prisma.automationJob.updateMany({
          where: {
            id: jobId, applicationId, type, attempts: 0, status: 'ACTIVE',
            application: {
              userId, status: 'SUBMITTING', userApprovedAt: new Date(userApprovedAt!),
              notes: { endsWith: `\nApproved preview: ${preview.id}` },
              fieldMappings: { none: { updatedAt: { gt: preview.createdAt } } },
              missingInformation: { none: { isResolved: false } },
              scholarship: { verificationStatus: { not: 'SUSPICIOUS' }, updatedAt: { lte: preview.createdAt } },
            },
          },
          data: { attempts: { increment: 1 } },
        });
        if (!claim.count) throw new Error('Submission already attempted or job unavailable.');
        claimedHere = true;
        // Navigation and the database claim can outlast a once-valid approval.
        await SubmissionGuard.assertCanExecuteAction('SUBMIT', 'final_submit', userApproved === true, userApprovedAt);
        const remaining = new Date(userApprovedAt!).getTime() + SUBMISSION_APPROVAL_MS - Date.now();
        if (remaining <= 0) throw new MandatorySubmissionApprovalError('Approval expired. Sign again.');
        // The browser must reject a delayed command before the recovery cutoff.
        const clickDeadline = Math.min(Date.now() + AUTOMATION_HEARTBEAT_MS, new Date(userApprovedAt!).getTime() + SUBMISSION_APPROVAL_MS);
        released = true;
        submissionAttempted = true;
        if (!await reviewed.click(clickDeadline)) {
          submissionAttempted = false;
          throw new MandatorySubmissionApprovalError('Form changed. Preview and sign again.');
        }
        restoring = false;
        receipt = await waitForReceipt(session.page, before, Math.min(env.BROWSER_TIMEOUT_MS, 10000));
      }
    }

    // Capture success / filled form / submission proof screenshot
    const screenshotBuffer = await session.page.screenshot(type === 'FILL_FORM'
      ? { fullPage: true, type: 'jpeg', quality: 80 }
      : { fullPage: false });
    const screenshotTag = type === 'SUBMIT_APPLICATION' ? 'submission-proof' : 'progress';
    if (type === 'FILL_FORM' && (!reviewed || !browserSessionId || !await reviewed.unchanged())) {
      throw new Error('The form changed during preview.');
    }
    const screenshotPath = type === 'FILL_FORM' && applicationId
      ? await screenshotService.savePreview(screenshotBuffer, userId, applicationId, jobId, reviewed!.digest)
      : await screenshotService.saveScreenshot(screenshotBuffer, jobId, screenshotTag);

    if (type === 'FILL_FORM' && applicationId) {
      await prisma.application.update({
        where: { id: applicationId, userId, status: 'PREPARING' },
        data: {
          status: 'READY_FOR_REVIEW',
          automationJobs: { update: { where: { id: jobId, status: 'ACTIVE' }, data: {
            status: 'COMPLETED',
            browserSessions: { update: { where: { id: browserSessionId! }, data: {
              sessionStatus: 'COMPLETED', lastScreenshotUrl: screenshotPath,
            } } },
          } } },
        },
      });
    }

    if (extracted && applicationId) {
      // One nested write commits the job, field metadata and draft state. Never
      // replace fields that may already have student answers or mappings.
      await prisma.application.update({
        where: {
          id: applicationId, userId, status: extractionStatus, fields: { none: {} },
          scholarship: { verificationStatus: { not: 'SUSPICIOUS' } },
        },
        data: {
          status: 'DRAFT',
          fields: { createMany: { data: extracted.fields.map(field => ({
            fieldKey: field.fieldKey.slice(0, 255), label: field.label.slice(0, 255),
            fieldType: field.fieldType, isRequired: field.isRequired,
            pageNumber: field.pageNumber, options: field.options ?? undefined,
          })) } },
          automationJobs: { update: { where: { id: jobId, status: 'ACTIVE' }, data: { status: 'COMPLETED' } } },
        },
      });
    }

    // Save proof and status together, preserving the student's consent notes.
    if (type === 'SUBMIT_APPLICATION') {
      if (!applicationId || !receipt) throw new Error('Missing submission evidence.');
      const application = await prisma.application.findUniqueOrThrow({
        where: { id: applicationId, userId: jobData.userId, status: 'SUBMITTING' },
        select: { notes: true },
      });
      await prisma.application.update({
        where: { id: applicationId, userId: jobData.userId, status: 'SUBMITTING' },
        data: {
          status: 'SUBMITTED',
          submittedAt: new Date(),
          submissionProofUrl: screenshotPath,
          notes: [application.notes, `Confirmed with reference: ${receipt}`].filter(Boolean).join('\n'),
        },
      });
    }

    // 6. Update records to COMPLETED
    if (browserSessionId && type !== 'FILL_FORM') {
      try {
        await prisma.browserSession.update({
          where: { id: browserSessionId },
          data: {
            sessionStatus: 'COMPLETED',
            lastScreenshotUrl: screenshotPath,
          },
        });
      } catch {
        console.warn('Could not record browser session completion.');
      }
    }

    if (!extracted && type !== 'FILL_FORM') {
      try {
        await prisma.automationJob.update({
          where: { id: jobId },
          data: { status: 'COMPLETED' },
        });
      } catch {
        console.warn('Could not record automation completion.');
      }
    }

    return {
      success: true,
      pageTitle,
      detectedFieldsCount,
      filledFieldsCount,
      screenshotPath,
      blockedRequestsCount: session.blockedRequests.length,
    };
  } catch (cause) {
    let err = cause instanceof Error ? cause : new Error('Automation failed.');
    // Playwright errors can contain typed values. Keep them out of persisted logs and Redis.
    if (restoring && !(err instanceof MandatorySubmissionApprovalError)) {
      err = new Error('The approved form could not be verified. Preview and sign again.');
    }
    if (type === 'FILL_FORM') err = new Error('Preview failed. Check the portal and your saved answers.');
    let screenshotPath: string | undefined;
    if (type === 'FILL_FORM' && applicationId) {
      await prisma.application.updateMany({
        where: { id: applicationId, userId, status: 'PREPARING', automationJobs: { some: { id: jobId, status: 'ACTIVE' } } },
        data: { status: 'READY_FOR_REVIEW' },
      });
    }

    if (type === 'EXTRACT_FORM' && applicationId) {
      await prisma.application.updateMany({
        where: { id: applicationId, userId, status: extractionStatus, automationJobs: { some: { id: jobId, status: 'ACTIVE' } } },
        data: { status: 'REQUIRES_MANUAL_ACTION' },
      });
    }

    if (type === 'SUBMIT_APPLICATION' && applicationId && !submissionAttempted &&
        userApprovedAt &&
        Number.isFinite(new Date(userApprovedAt).getTime())) {
      // A delayed job must never invalidate a newer signature.
      try {
        await prisma.application.updateMany({
          where: {
            id: applicationId,
            userId: jobData.userId,
            status: 'SUBMITTING',
            userApprovedAt: new Date(userApprovedAt),
            automationJobs: { some: { id: jobId, attempts: claimedHere ? 1 : 0 } },
          },
          data: { status: 'READY_FOR_REVIEW', userApprovedAt: null },
        });
      } catch {
        console.error(`Could not restore review for expired submission job ${jobId}`);
      }
    }
    if (submissionAttempted && applicationId) {
      // A click can reach the portal even when Playwright or proof storage fails.
      // Never replay it or overwrite an already confirmed submission.
      try {
        await prisma.application.updateMany({
          where: { id: applicationId, userId: jobData.userId, status: 'SUBMITTING' },
          data: { status: 'REQUIRES_MANUAL_ACTION', userApprovedAt: null },
        });
      } catch {
        console.error(`Could not persist manual review for submission job ${jobId}`);
      }
    }

    // Capture emergency error screenshot
    if (session && type !== 'FILL_FORM' && !restoring) {
      try {
        const errorBuffer = await session.page.screenshot({ fullPage: false });
        screenshotPath = await screenshotService.saveScreenshot(errorBuffer, jobId, 'error');
      } catch {
        // A disconnected browser cannot provide an error screenshot.
      }
    }

    const isSecurityError = err instanceof MandatorySubmissionApprovalError;
    const sessionStatus = isSecurityError ? 'PAUSED_FOR_USER' : 'ERROR';

    if (browserSessionId) {
      try {
        await prisma.browserSession.update({
          where: { id: browserSessionId },
          data: {
            sessionStatus,
            errorMessage: err.message,
            lastScreenshotUrl: screenshotPath,
          },
        });
      } catch {
        console.warn('Could not record browser session failure.');
      }
    }

    try {
      await prisma.automationJob.update({
        where: { id: jobId, status: 'ACTIVE' },
        data: {
          status: 'FAILED',
          errorLog: err.message,
        },
      });
    } catch {
      console.warn('Could not record automation failure.');
    }

    return {
      success: false,
      error: err.message,
      screenshotPath,
      blockedRequestsCount: session?.blockedRequests.length ?? 0,
    };
  } finally {
    clearInterval(heartbeat);
    // 7. Guaranteed Ephemeral Context Cleanup (0 leaks)
    await session?.cleanup();
  }
}

export function createBrowserWorker(
  prisma: PrismaClient,
  browserPool: BrowserPool = new BrowserPool(),
  screenshotService: ScreenshotService = new ScreenshotService()
): Worker<AutomationJobData, AutomationJobResult> {
  const connection = getRedisConnection();

  const worker = new Worker<AutomationJobData, AutomationJobResult>(
    BROWSER_AUTOMATION_QUEUE_NAME,
    async (job: Job<AutomationJobData>) => {
      return processBrowserAutomationJob(job.data, prisma, browserPool, screenshotService);
    },
    {
      connection,
      concurrency: env.BROWSER_WORKER_CONCURRENCY,
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`Browser Automation Job [${job?.id}] failed: ${err.message}`);
  });

  return worker;
}
