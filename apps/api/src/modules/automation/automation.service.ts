import { type Prisma, PrismaClient } from '@scholaris/database';
import { NotFoundError, ForbiddenError, ValidationError } from '@scholaris/shared';
import { ResumeSessionInput } from '@scholaris/validation';
import { applicationUrl } from '../applications/application-url.js';
import { enqueueAutomationJob } from './automation.queue.js';
import { releaseInactiveReservations } from './handoff-reservations.js';

export class AutomationService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Retrieves a browser session and verifies student ownership.
   */
  async getSession(userId: string, sessionId: string) {
    const session = await this.prisma.browserSession.findUnique({
      where: { id: sessionId },
      include: {
        automationJob: true,
        application: {
          select: { id: true, userId: true, scholarshipId: true },
        },
      },
    });

    if (!session) {
      throw new NotFoundError('Browser session not found');
    }

    // Tenant isolation: verify user owns the associated application if attached
    if (session.application?.userId !== userId || (session.automationJob && session.automationJob.applicationId !== session.applicationId)) {
      throw new ForbiddenError('You do not have permission to view this session');
    }

    return session;
  }

  // A challenge closes the ephemeral context. Only a new, read-only extraction
  // may be requested. Never replay a preview or a possible submission.
  private async closePause(userId: string, sessionId: string, retry: boolean) {
    const session = await this.getSession(userId, sessionId);
    if (session.sessionStatus !== 'PAUSED_FOR_USER') {
      throw new ValidationError('Only PAUSED_FOR_USER sessions can be resumed or cancelled.');
    }
    const job = session.automationJob;
    const applicationId = session.applicationId;
    if (!applicationId || !job || job.applicationId !== applicationId ||
        job.type !== 'EXTRACT_FORM' || job.status !== 'ACTIVE') {
      throw new ValidationError('This session is not a paused form check.');
    }

    return this.prisma.$transaction(async tx => {
      // Serialize with private admission before checking the live slot.
      await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid
        AND "userId" = ${userId}::uuid FOR UPDATE`;
      await releaseInactiveReservations(tx);
      if (await tx.handoffReservation.findFirst({ where: { applicationId, releasedAt: null } })) {
        throw new ValidationError('End the private browser before changing this form check.');
      }
      const app = await tx.application.findFirst({
        where: {
          id: applicationId, userId, status: 'REQUIRES_MANUAL_ACTION',
          userApprovedAt: null, submittedAt: null, fields: { none: {} },
        },
        select: {
          scholarship: { select: { applicationUrl: true, websiteUrl: true, verificationStatus: true } },
          browserSessions: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true } },
        },
      });
      if (!app || app.browserSessions[0]?.id !== sessionId ||
          (retry && app.scholarship.verificationStatus === 'SUSPICIOUS')) {
        throw new ValidationError('This form check is no longer available. Refresh your application.');
      }
      const targetUrl = retry ? applicationUrl(app.scholarship) : '';
      const message = retry ? 'Replaced by a new form check.' : 'Session aborted by student.';
      const claim = await tx.browserSession.updateMany({
        where: { id: sessionId, applicationId, jobId: job.id, sessionStatus: 'PAUSED_FOR_USER' },
        data: { sessionStatus: 'ERROR', errorMessage: message },
      });
      if (!claim.count) throw new ValidationError('This pause has already been handled.');
      await tx.automationJob.update({
        where: { id: job.id, applicationId, status: 'ACTIVE', type: 'EXTRACT_FORM' },
        data: { status: 'FAILED', errorLog: message },
      });
      await tx.application.update({
        where: { id: applicationId, userId, status: 'REQUIRES_MANUAL_ACTION',
          fields: { none: {} }, submittedAt: null, userApprovedAt: null },
        data: { status: retry ? 'PREPARING' : 'DRAFT' },
      });
      await tx.notification.updateMany({
        where: {
          userId, type: 'ACTION_REQUIRED', isRead: false,
          linkUrl: { in: [`/automation/sessions/${sessionId}`, `/applications/${applicationId}`, `/applications/${applicationId}/review`] },
        },
        data: { isRead: true },
      });
      if (!retry) return null;
      const next = await tx.automationJob.create({
        data: { applicationId, type: 'EXTRACT_FORM', status: 'QUEUED' },
      });
      return { jobId: next.id, applicationId, userId, targetUrl, type: 'EXTRACT_FORM' as const };
    });
  }

  async resumeSession(userId: string, sessionId: string, input: ResumeSessionInput) {
    if (!input.userConfirmed) throw new ValidationError('Confirm the new form check first.');
    const request = await this.closePause(userId, sessionId, true);
    if (!request) throw new ValidationError('Form check unavailable.');
    // Recovery can safely republish the stable queued ID after a lost acknowledgement.
    const dispatched = await enqueueAutomationJob(request);
    return {
      jobId: request.jobId, dispatched,
      message: dispatched ? 'A new form check was queued.' : 'Form check saved. Waiting for the queue.',
    };
  }

  async abortSession(userId: string, sessionId: string) {
    await this.closePause(userId, sessionId, false);
    return { aborted: true, message: 'Form check cancelled. Your draft is saved.' };
  }

  /**
   * Lists notifications for a student.
   */
  async getNotifications(userId: string, options: { unreadOnly?: boolean } = {}) {
    const where: Prisma.NotificationWhereInput = { userId };
    if (options.unreadOnly) {
      where.isRead = false;
    }

    return this.prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /**
   * Marks a notification as read.
   */
  async markNotificationRead(userId: string, notificationId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new NotFoundError('Notification not found');
    }

    if (notification.userId !== userId) {
      throw new ForbiddenError('You do not have permission to modify this notification');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }
}
