import { AUTOMATION_STALE_MS } from '@scholaris/shared';
import { Prisma, type PrismaClient } from '@scholaris/database';
import { applicationUrl } from '../applications/application-url.js';
import { enqueueAutomationJob, type AutomationJobPayload } from './automation.queue.js';

const MAX_QUEUE_MS = 600_000;
const BATCH_SIZE = 20;

type Recovery = { dispatch?: AutomationJobPayload } | null;

// Re-read inside a serializable transaction. A heartbeat, worker claim or newer
// application transition wins over a recovery scan based on an earlier state.
async function reconcile(tx: Prisma.TransactionClient, id: string, now: Date, cutoff: Date): Promise<Recovery> {
  const app = await tx.application.findUnique({
    where: { id, status: { in: ['PREPARING', 'SUBMITTING'] }, updatedAt: { lt: cutoff } },
    select: {
      status: true, userId: true, userApprovedAt: true,
      scholarship: { select: { applicationUrl: true, websiteUrl: true, verificationStatus: true, updatedAt: true } },
      _count: { select: { fields: true } },
      automationJobs: {
        where: { type: { not: 'VERIFY_URL' } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
        select: { id: true, type: true, status: true, attempts: true, createdAt: true, updatedAt: true },
      },
    },
  });
  if (!app) return null;
  const job = app.automationJobs[0];
  if (job && job.updatedAt >= cutoff) return null;
  const submitting = app.status === 'SUBMITTING';
  const live = job && (job.status === 'QUEUED' || job.status === 'ACTIVE');
  const safeType = job?.type === 'EXTRACT_FORM' || job?.type === 'FILL_FORM';
  const { userId, scholarship } = app;
  let targetUrl: string | undefined;
  if (!submitting && live && safeType && scholarship.verificationStatus !== 'SUSPICIOUS' &&
      scholarship.updatedAt <= job.createdAt &&
      (job.type === 'EXTRACT_FORM' ? !app._count.fields : app._count.fields > 0)) {
    try {
      targetUrl = applicationUrl(scholarship);
    } catch {
      // A blocked destination is never republished.
    }
  }

  // A publish acknowledgement can be lost. The stable BullMQ ID and the
  // worker's QUEUED -> ACTIVE claim make re-offering an existing job safe.
  if (targetUrl && job.status === 'QUEUED' && now.getTime() - job.createdAt.getTime() < MAX_QUEUE_MS) {
    await tx.automationJob.update({ where: { id: job.id, status: 'QUEUED' }, data: { updatedAt: now } });
    return { dispatch: { jobId: job.id, applicationId: id, userId, type: job.type, targetUrl } };
  }

  const message = 'Automation interrupted. The previous worker no longer owns this job.';
  if (live) {
    await tx.automationJob.update({
      where: { id: job.id, status: job.status, attempts: job.attempts, updatedAt: job.updatedAt },
      data: { status: 'FAILED', errorLog: message },
    });
  }
  await tx.browserSession.updateMany({
    where: {
      applicationId: id, sessionStatus: { in: ['INITIALIZING', 'RUNNING'] },
      OR: [
        ...(job ? [{ jobId: job.id }] : []),
        { jobId: null, updatedAt: { lt: cutoff } },
      ],
    },
    data: { sessionStatus: 'ERROR', errorMessage: message },
  });

  // Never reuse an active job ID. A worker that comes back late must fail its
  // original ACTIVE guard, even if a replacement has already started.
  if (targetUrl && job.status === 'ACTIVE' && job.attempts === 1) {
    const replacement = await tx.automationJob.create({
      data: { applicationId: id, type: job.type, status: 'QUEUED', attempts: 1 },
    });
    return { dispatch: { jobId: replacement.id, applicationId: id, userId, type: job.type, targetUrl } };
  }

  // The submission worker increments attempts before the final click. With
  // missing or inconsistent evidence, assume the portal may have received it.
  const definitelyBeforeClick = job?.type === 'SUBMIT_APPLICATION' && job.attempts === 0 &&
    job.status !== 'COMPLETED' && app.userApprovedAt && job.createdAt >= app.userApprovedAt;
  const status = submitting
    ? definitelyBeforeClick ? 'READY_FOR_REVIEW' : 'REQUIRES_MANUAL_ACTION'
    : app._count.fields ? 'READY_FOR_REVIEW' : 'DRAFT';
  await tx.application.update({
    where: { id, userId, status: app.status, userApprovedAt: app.userApprovedAt },
    data: { status, userApprovedAt: null },
  });
  return {};
}

export async function recoverInterruptedJobs(prisma: PrismaClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - AUTOMATION_STALE_MS);
  const candidates = await prisma.application.findMany({
    where: {
      status: { in: ['PREPARING', 'SUBMITTING'] }, updatedAt: { lt: cutoff },
      automationJobs: { none: { type: { not: 'VERIFY_URL' }, updatedAt: { gte: cutoff } } },
    },
    orderBy: { updatedAt: 'asc' }, select: { id: true }, take: BATCH_SIZE,
  });
  const counts = { dispatched: 0, released: 0, deferred: 0 };
  for (const { id } of candidates) {
    try {
      const action = await prisma.$transaction(tx => reconcile(tx, id, now, cutoff), {
        isolationLevel: 'Serializable',
      });
      if (!action) continue;
      if (!action.dispatch) counts.released++;
      else if (await enqueueAutomationJob(action.dispatch)) counts.dispatched++;
      else counts.deferred++;
    } catch {
      // Includes serialization conflicts with a concurrent scan or live worker.
      // Leave committed queue reservations available for the next pass.
      counts.deferred++;
    }
  }
  return counts;
}
