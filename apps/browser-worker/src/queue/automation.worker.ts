import { Worker, Job } from 'bullmq';
import { SUBMISSION_APPROVAL_MS } from '@scholaris/shared';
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

  if (type === 'EXTRACT_FORM') {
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
    } catch {}
  }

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
  let claimedHere = false;
  let submissionAttempted = false;
  try {
    if (type === 'EXTRACT_FORM') {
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
    // Enforce safety invariant for submission
    if (type === 'SUBMIT_APPLICATION') {
      await SubmissionGuard.assertCanExecuteAction(
        'SUBMIT',
        'final_submit_button',
        userApproved === true,
        userApprovedAt
      );
    }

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
      if (type === 'EXTRACT_FORM') {
        await prisma.application.update({
          where: { id: applicationId, userId, status: extractionStatus },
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
    } else if (type === 'FILL_FORM') {
      const fieldsToFill: FieldToFill[] = [];

      // 1. Load application field mappings and attached documents from PostgreSQL
      if (applicationId) {
        const application = await prisma.application.findUnique({
          where: { id: applicationId, userId: jobData.userId },
          include: {
            fieldMappings: { include: { field: true } },
            applicationDocuments: { include: { document: true } },
          },
        });
        if (!application) throw new Error('Application unavailable for this student.');

        for (const mapping of application.fieldMappings) {
          let documentPayload: DocumentPayload | null = null;
          if (mapping.field.fieldType === 'FILE' || mapping.sourceType === 'DOCUMENT') {
            const attachment = application.applicationDocuments.find(
              ad => ad.targetFieldKey === mapping.field.fieldKey || ad.documentId === mapping.mappedValue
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

      // 2. Incorporate direct fieldValues overrides if provided
      if (jobData.fieldValues) {
        const sanitizedFields = challengeDetector.sanitizeFieldValues(jobData.fieldValues);
        for (const [key, val] of Object.entries(sanitizedFields)) {
          const existing = fieldsToFill.find((f) => f.fieldKey === key);
          if (existing) {
            existing.value = val;
          } else {
            fieldsToFill.push({
              fieldKey: key,
              label: key,
              fieldType: 'TEXT',
              value: val,
            });
          }
        }
      }

      // 3. Execute automated form filling via FormFiller
      const fillSummary = await formFiller.fillForm(session.page, fieldsToFill, {
        typingDelayMs: env.NODE_ENV === 'test' ? 0 : 30,
        autoSaveDraft: true,
        handlePagination: true,
      });

      if (fillSummary.details.some(field => field.fieldType === 'FILE' && field.status === 'FAILED')) {
        throw new Error('Document attachment failed. Check the vault and retry.');
      }
      detectedFieldsCount = fillSummary.totalMapped;
      filledFieldsCount = fillSummary.filledCount;

      // 4. Update application status to READY_FOR_REVIEW upon successful form filling
      if (applicationId) {
        try {
          await prisma.application.update({
            where: { id: applicationId, userId: jobData.userId },
            data: { status: 'READY_FOR_REVIEW' },
          });
        } catch {
          // Prisma update optional in unit tests
        }
      }
    } else if (type === 'SUBMIT_APPLICATION') {
      // 1. Enforce Mandatory Submission Approval Invariant
      await SubmissionGuard.assertCanExecuteAction(
        'SUBMIT',
        'final_submit',
        userApproved === true,
        userApprovedAt
      );

      // 2. Locate final submission trigger buttons on page
      const submissionButtons = await SubmissionGuard.findSubmissionButtons(session.page);
      let submitButtonLocator = null;

      if (submissionButtons.length > 0) {
        submitButtonLocator = session.page.locator(submissionButtons[0].selector).first();
      } else {
        const fallbackSelectors = [
          'button[type="submit"]',
          'input[type="submit"]',
          'button:has-text("Submit")',
          'button:has-text("Apply")',
          'a[role="button"]:has-text("Submit")',
        ];
        for (const sel of fallbackSelectors) {
          const loc = session.page.locator(sel).first();
          if ((await loc.count()) > 0) {
            submitButtonLocator = loc;
            break;
          }
        }
      }

      if (!submitButtonLocator || (await submitButtonLocator.count()) === 0) {
        throw new Error('Could not find final submission button on scholarship application page.');
      }

      if (!applicationId) throw new Error('Submission requires an application ID.');
      await submitButtonLocator.scrollIntoViewIfNeeded();
      const before = await session.page.locator('body').innerText();

      // A stalled worker can receive the same BullMQ job again after a click.
      const claim = await prisma.automationJob.updateMany({
        where: {
          id: jobId, applicationId, type, attempts: 0,
          application: { userId: jobData.userId, status: 'SUBMITTING', userApprovedAt },
        },
        data: { attempts: { increment: 1 } },
      });
      if (!claim.count) throw new Error('Submission already attempted or job unavailable.');
      claimedHere = true;
      // Navigation and the database claim can outlast a once-valid approval.
      await SubmissionGuard.assertCanExecuteAction('SUBMIT', 'final_submit', userApproved === true, userApprovedAt);
      const remaining = new Date(userApprovedAt!).getTime() + SUBMISSION_APPROVAL_MS - Date.now();
      if (remaining <= 0) throw new MandatorySubmissionApprovalError('Approval expired. Sign again.');
      submissionAttempted = true;
      await submitButtonLocator.click({ timeout: Math.min(remaining, env.BROWSER_TIMEOUT_MS) });
      receipt = await waitForReceipt(session.page, before, Math.min(env.BROWSER_TIMEOUT_MS, 10000));
    }

    // Capture success / filled form / submission proof screenshot
    const screenshotBuffer = await session.page.screenshot({ fullPage: false });
    const screenshotTag =
      type === 'SUBMIT_APPLICATION'
        ? 'submission-proof'
        : type === 'FILL_FORM'
        ? 'filled'
        : 'progress';
    const screenshotPath = await screenshotService.saveScreenshot(
      screenshotBuffer,
      jobId,
      screenshotTag
    );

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
    if (browserSessionId) {
      try {
        await prisma.browserSession.update({
          where: { id: browserSessionId },
          data: {
            sessionStatus: 'COMPLETED',
            lastScreenshotUrl: screenshotPath,
          },
        });
      } catch {}
    }

    if (!extracted) {
      try {
        await prisma.automationJob.update({
          where: { id: jobId },
          data: { status: 'COMPLETED' },
        });
      } catch {}
    }

    return {
      success: true,
      pageTitle,
      detectedFieldsCount,
      filledFieldsCount,
      screenshotPath,
      blockedRequestsCount: session.blockedRequests.length,
    };
  } catch (err: any) {
    let screenshotPath: string | undefined;

    if (type === 'EXTRACT_FORM' && applicationId) {
      await prisma.application.updateMany({
        where: { id: applicationId, userId, status: extractionStatus, automationJobs: { some: { id: jobId, status: 'ACTIVE' } } },
        data: { status: 'REQUIRES_MANUAL_ACTION' },
      });
    }

    if (type === 'SUBMIT_APPLICATION' && applicationId && !submissionAttempted &&
        (err instanceof MandatorySubmissionApprovalError || !session || session.page.isClosed?.()) && userApprovedAt &&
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
    if (session) {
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
      } catch {}
    }

    try {
      await prisma.automationJob.update({
        where: { id: jobId, ...(type === 'EXTRACT_FORM' && { status: 'ACTIVE' }) },
        data: {
          status: 'FAILED',
          errorLog: err.message,
        },
      });
    } catch {}

    return {
      success: false,
      error: err.message,
      screenshotPath,
      blockedRequestsCount: session?.blockedRequests.length ?? 0,
    };
  } finally {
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
      connection: connection as any,
      concurrency: env.BROWSER_WORKER_CONCURRENCY,
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`Browser Automation Job [${job?.id}] failed: ${err.message}`);
  });

  return worker;
}
