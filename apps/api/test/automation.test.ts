import { required } from './support/records.js';
import type * as DB from '@scholaris/database';
import type * as Fixture from './support/records.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { buildApp } from '../src/app.js';
import { PrismaClient } from '@scholaris/database';

describe('Automation & Session Handoff Endpoints (TASK-023)', () => {
  let app: FastifyInstance;

  // In-memory mock tables
  const browserSessionsTable = new Map<string, Partial<DB.BrowserSession>>();
  const automationJobsTable = new Map<string, Partial<DB.AutomationJob>>();
  const notificationsTable = new Map<string, Partial<DB.Notification>>();
  const applicationsTable = new Map<string, Fixture.Application>();

  const testStudentId = randomUUID();
  const otherStudentId = randomUUID();
  let studentToken = '';

  const mockPrisma = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    handoffReservation: { findFirst: async () => null },
    application: {
      findFirst: async ({ where }: { where: { id: string } }) => ({
        scholarship: { websiteUrl: 'https://example.org/', verificationStatus: 'VERIFIED' },
        browserSessions: [...browserSessionsTable.values()].filter(s => s.applicationId === where.id),
      }),
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.Application> }) => applicationsTable.set(where.id, { ...applicationsTable.get(where.id), ...data }),
    },
    browserSession: {
      updateMany: async ({ where, data }: { where: { id: string; sessionStatus: string }; data: Partial<DB.BrowserSession> }) => {
        const session = browserSessionsTable.get(where.id);
        if (session?.sessionStatus !== where.sessionStatus) return { count: 0 };
        Object.assign(session, data);
        return { count: 1 };
      },
      findUnique: async ({ where, include }: { where: { id: string }; include?: DB.Prisma.BrowserSessionInclude }) => {
        const session = browserSessionsTable.get(where.id);
        if (!session) return null;
        const res: Fixture.BrowserSession = { ...session };
        if (include?.automationJob && session.jobId) {
          res.automationJob = automationJobsTable.get(session.jobId) || null;
        }
        if (include?.application && session.applicationId) {
          res.application = applicationsTable.get(session.applicationId) || null;
        }
        return res;
      },
      update: async ({ where, data, include }: { where: { id: string }; data: Partial<DB.BrowserSession>; include?: DB.Prisma.BrowserSessionInclude }) => {
        const existing = browserSessionsTable.get(where.id) || {};
        const updated = { ...existing, ...data, updatedAt: new Date() };
        browserSessionsTable.set(where.id, updated);
        const res: Fixture.BrowserSession = { ...updated };
        if (include?.automationJob && updated.jobId) {
          res.automationJob = automationJobsTable.get(updated.jobId) || null;
        }
        return res;
      },
    },
    automationJob: {
      create: async ({ data }: { data: Partial<DB.AutomationJob> }) => {
        const job = { ...data, id: randomUUID() };
        automationJobsTable.set(job.id, job);
        return job;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.AutomationJob> }) => {
        const existing = automationJobsTable.get(where.id) || {};
        const updated = { ...existing, ...data, updatedAt: new Date() };
        automationJobsTable.set(where.id, updated);
        return updated;
      },
    },
    notification: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        return notificationsTable.get(where.id) || null;
      },
      findMany: async ({ where }: { where: { isRead: boolean; userId: string } }) => {
        let results = Array.from(notificationsTable.values()).filter(
          (n) => n.userId === where.userId
        );
        if (where.isRead !== undefined) {
          results = results.filter((n) => n.isRead === where.isRead);
        }
        return results;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.Notification> }) => {
        const existing = notificationsTable.get(where.id) || {};
        const updated = { ...existing, ...data };
        notificationsTable.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: { where: { type: string; userId: string }; data: Partial<DB.Notification> }) => {
        let count = 0;
        for (const [id, n] of notificationsTable.entries()) {
          if (n.userId === where.userId && n.type === where.type) {
            notificationsTable.set(id, { ...n, ...data });
            count++;
          }
        }
        return { count };
      },
    },
    $transaction: async <T>(fn: (tx: DB.PrismaClient) => Promise<T>) => {
      return fn(mockPrisma);
    },
    $disconnect: async () => {},
  } as unknown as PrismaClient;

  beforeAll(async () => {
    app = await buildApp();
    app.prisma = mockPrisma;
    await app.ready();

    studentToken = app.jwt.sign({
      sub: testStudentId,
      email: 'student@example.com',
      role: 'STUDENT',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/automation/sessions/:id returns session details and attached automation job', async () => {
    const testSessionId = randomUUID();
    const testJobId = randomUUID();
    const testAppId = randomUUID();

    applicationsTable.set(testAppId, {
      id: testAppId,
      userId: testStudentId,
      scholarshipId: randomUUID(),
    });

    automationJobsTable.set(testJobId, {
      id: testJobId, applicationId: testAppId,
      type: 'EXTRACT_FORM',
      status: 'ACTIVE',
    });

    browserSessionsTable.set(testSessionId, {
      id: testSessionId,
      applicationId: testAppId,
      jobId: testJobId,
      workerId: 'worker-1',
      sessionStatus: 'PAUSED_FOR_USER',
      errorMessage: 'CAPTCHA detected',
      lastScreenshotUrl: '/screenshots/job-1.png',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/automation/sessions/${testSessionId}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(testSessionId);
    expect(body.data.sessionStatus).toBe('PAUSED_FOR_USER');
    expect(body.data.automationJob.type).toBe('EXTRACT_FORM');
  });

  it('GET /api/v1/automation/sessions/:id returns 403 when session belongs to another student', async () => {
    const testSessionId = randomUUID();
    const testAppId = randomUUID();

    // Application owned by other student
    applicationsTable.set(testAppId, {
      id: testAppId,
      userId: otherStudentId,
    });

    browserSessionsTable.set(testSessionId, {
      id: testSessionId,
      applicationId: testAppId,
      sessionStatus: 'PAUSED_FOR_USER',
    });

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/automation/sessions/${testSessionId}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });

    expect(response.statusCode).toBe(403);
  });

  it('POST /api/v1/automation/sessions/:id/resume reserves a new check after a pause and resolves notifications', async () => {
    const testSessionId = randomUUID();
    const testJobId = randomUUID();
    const testAppId = randomUUID();

    applicationsTable.set(testAppId, {
      id: testAppId,
      userId: testStudentId,
    });

    automationJobsTable.set(testJobId, {
      id: testJobId, applicationId: testAppId,
      type: 'EXTRACT_FORM',
      status: 'ACTIVE',
    });

    browserSessionsTable.set(testSessionId, {
      id: testSessionId,
      applicationId: testAppId,
      jobId: testJobId,
      sessionStatus: 'PAUSED_FOR_USER',
      errorMessage: 'CAPTCHA challenge active',
    });

    // Add an ACTION_REQUIRED notification
    const testNotifId = randomUUID();
    notificationsTable.set(testNotifId, {
      id: testNotifId,
      userId: testStudentId,
      type: 'ACTION_REQUIRED',
      title: 'Action Required',
      message: 'Please complete CAPTCHA',
      linkUrl: `/automation/sessions/${testSessionId}`,
      isRead: false,
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/automation/sessions/${testSessionId}/resume`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { userConfirmed: true },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
    expect(body.data.dispatched).toBe(false);
    expect(body.data.jobId).not.toBe(testJobId);
    expect(automationJobsTable.get(body.data.jobId)).toMatchObject({ type: 'EXTRACT_FORM', status: 'QUEUED' });
    expect(required(automationJobsTable.get(testJobId)).status).toBe('FAILED');
    expect(required(applicationsTable.get(testAppId)).status).toBe('PREPARING');

    // The closed browser is never reported as running.
    const updated = required(browserSessionsTable.get(testSessionId));
    expect(updated.sessionStatus).toBe('ERROR');

    // Verify notification was marked read
    const notif = required(notificationsTable.get(testNotifId));
    expect(notif.isRead).toBe(true);
  });

  it('POST /api/v1/automation/sessions/:id/resume returns 400 when session is not in PAUSED_FOR_USER state', async () => {
    const testSessionId = randomUUID();
    const applicationId = randomUUID();
    applicationsTable.set(applicationId, { userId: testStudentId });
    browserSessionsTable.set(testSessionId, {
      id: testSessionId, applicationId,
      sessionStatus: 'RUNNING', // not paused
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/automation/sessions/${testSessionId}/resume`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { userConfirmed: true },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error.message).toContain('Only PAUSED_FOR_USER sessions can be resumed');
  });

  it('rejects missing confirmation, orphan sessions and submission replay', async () => {
    const id = randomUUID();
    const applicationId = randomUUID();
    const jobId = randomUUID();
    const retry = (payload: object) => app.inject({
      method: 'POST', url: `/api/v1/automation/sessions/${id}/resume`,
      headers: { authorization: `Bearer ${studentToken}` }, payload,
    });
    browserSessionsTable.set(id, { id, applicationId, jobId, sessionStatus: 'PAUSED_FOR_USER' });
    expect((await retry({})).statusCode).toBe(400);
    expect((await retry({ userConfirmed: false })).statusCode).toBe(400);
    expect((await retry({ userConfirmed: true })).statusCode).toBe(403);
    applicationsTable.set(applicationId, { userId: testStudentId });
    automationJobsTable.set(jobId, { applicationId, status: 'ACTIVE', type: 'SUBMIT_APPLICATION' });
    expect((await retry({ userConfirmed: true })).statusCode).toBe(400);
    expect(required(browserSessionsTable.get(id)).sessionStatus).toBe('PAUSED_FOR_USER');
  });

  it('POST /api/v1/automation/sessions/:id/abort aborts the session and marks it as ERROR', async () => {
    const testSessionId = randomUUID();
    const testJobId = randomUUID();

    const applicationId = randomUUID();
    applicationsTable.set(applicationId, { userId: testStudentId });
    automationJobsTable.set(testJobId, { id: testJobId, applicationId, type: 'EXTRACT_FORM', status: 'ACTIVE' });
    browserSessionsTable.set(testSessionId, {
      id: testSessionId, applicationId,
      jobId: testJobId,
      sessionStatus: 'PAUSED_FOR_USER',
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/automation/sessions/${testSessionId}/abort`,
      headers: { authorization: `Bearer ${studentToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.data.aborted).toBe(true);

    expect(browserSessionsTable.get(testSessionId)?.sessionStatus).toBe('ERROR');
    expect(automationJobsTable.get(testJobId)?.status).toBe('FAILED');
  });

  it('GET /api/v1/automation/notifications lists student notifications', async () => {
    const notifId = randomUUID();
    notificationsTable.set(notifId, {
      id: notifId,
      userId: testStudentId,
      type: 'INFO',
      title: 'Portal Ready',
      message: 'Portal loaded successfully',
      isRead: false,
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/automation/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.some((n: { id: string }) => n.id === notifId)).toBe(true);
  });

  it('PATCH /api/v1/automation/notifications/:id/read marks notification as read', async () => {
    const notifId = randomUUID();
    notificationsTable.set(notifId, {
      id: notifId,
      userId: testStudentId,
      type: 'INFO',
      title: 'Notice',
      message: 'Notice content',
      isRead: false,
    });

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/v1/automation/notifications/${notifId}/read`,
      headers: { authorization: `Bearer ${studentToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.data.isRead).toBe(true);
    expect(notificationsTable.get(notifId)?.isRead).toBe(true);
  });
});
