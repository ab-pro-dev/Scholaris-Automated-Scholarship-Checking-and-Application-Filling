import { required } from './support/records.js';
import type * as DB from '@scholaris/database';
import type * as Fixture from './support/records.js';
import { describe, vi, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import * as queue from '../src/modules/automation/automation.queue.js';
import { buildApp } from '../src/app.js';

describe('Explicit User Authorization & Submission Execution (TASK-028)', () => {
  let app: FastifyInstance;

  // In-memory mock tables
  const scholarshipsTable = new Map<string, Partial<DB.Scholarship>>();
  const applicationsTable = new Map<string, Fixture.Application>();
  const missingInfoTable = new Map<string, Partial<DB.MissingInformation>>();
  const automationJobsTable = new Map<string, Partial<DB.AutomationJob>>();

  const studentUserId = randomUUID();
  const otherUserId = randomUUID();
  let studentToken = '';
  let otherToken = '';

  const previewJobId = randomUUID();
  const mockPrisma = {
    $disconnect: async () => {},
    $transaction: async (fn: (db: unknown) => Promise<unknown>): Promise<unknown> => fn(mockPrisma),
    scholarship: {
      findUnique: async ({ where }: { where: { id: string } }) => scholarshipsTable.get(where.id) || null,
    },
    application: {
      findUnique: async ({ where, include }: { where: { id: string }; include?: DB.Prisma.ApplicationInclude }) => {
        const appRecord = applicationsTable.get(where.id);
        if (!appRecord) return null;
        const res: Fixture.Application = {
          ...appRecord, fieldMappings: [], missingInformation: [],
          automationJobs: [{ id: previewJobId, type: 'FILL_FORM', status: 'COMPLETED', createdAt: new Date(0),
            browserSessions: [{ lastScreenshotUrl: `previews/${appRecord.userId}/${appRecord.id}/${previewJobId}-${'a'.repeat(64)}.jpg` }],
          }],
        };
        if (include?.scholarship) {
          res.scholarship = scholarshipsTable.get(required(appRecord.scholarshipId)) || null;
        }
        return res;
      },
      update: async ({ where, data, include }: { where: { id: string }; data: Partial<DB.Application>; include?: DB.Prisma.ApplicationInclude }) => {
        const existing = applicationsTable.get(where.id);
        if (!existing) throw new Error('Not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        applicationsTable.set(where.id, updated);
        const res: Fixture.Application = { ...updated };
        if (include?.scholarship) {
          res.scholarship = scholarshipsTable.get(required(updated.scholarshipId)) || null;
        }
        return res;
      },
    },
    missingInformation: {
      count: async ({ where }: { where: { applicationId: string; isResolved: boolean } }) => {
        return Array.from(missingInfoTable.values()).filter(
          (m) =>
            m.applicationId === where.applicationId &&
            (where.isResolved === undefined || m.isResolved === where.isResolved)
        ).length;
      },
    },
    automationJob: {
      create: async ({ data }: { data: Partial<DB.AutomationJob> }) => {
        const id = randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        automationJobsTable.set(id, record);
        return record;
      },
      findFirst: async ({ where }: { where: { applicationId: string; type: string } }) => {
        return (
          Array.from(automationJobsTable.values())
            .filter((j) => {
              if (where.applicationId && j.applicationId !== where.applicationId) return false;
              if (where.type && j.type !== where.type) return false;
              return true;
            })
            .sort((a, b) => required(b.createdAt).getTime() - required(a.createdAt).getTime())[0] || null
        );
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.AutomationJob> }) => {
        const existing = automationJobsTable.get(where.id);
        if (!existing) throw new Error('Not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        automationJobsTable.set(where.id, updated);
        return updated;
      },
    },
  };

  beforeAll(async () => {
    vi.spyOn(queue, 'enqueueAutomationJob').mockResolvedValue(true);
    app = await buildApp();
    app.prisma = mockPrisma as unknown as DB.PrismaClient;
    await app.ready();

    studentToken = app.jwt.sign({ sub: studentUserId, email: 'student@scholaris.test', role: 'STUDENT' });
    otherToken = app.jwt.sign({ sub: otherUserId, email: 'other@scholaris.test', role: 'STUDENT' });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  // =========================================================================
  // Authorization Gate (POST /api/v1/applications/:id/approve)
  // =========================================================================

  it('1. Blocks approval with 400 UNRESOLVED_REQUIREMENTS when unresolved items exist', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'STEM Excellence Award',
      providerName: 'STEM Foundation',
      verificationStatus: 'VERIFIED',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'READY_FOR_REVIEW',
      userApprovedAt: null,
      notes: null,
    });

    // Add an unresolved missing info item
    const missingId = randomUUID();
    missingInfoTable.set(missingId, {
      id: missingId,
      applicationId,
      prompt: 'Upload Official Transcript',
      category: 'DOCUMENT_UPLOAD',
      isResolved: false,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/approve`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        consentConfirmed: true,
        consentSignature: 'Jane Doe', previewJobId,
        consentHash: 'SCHOLARIS_CONSENT_HASH_123',
      },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNRESOLVED_REQUIREMENTS');
    expect(body.error.message).toContain('mandatory requirements remain unresolved');
  });

  it('2. Successfully approves application and records digital consent when all items resolved', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'Global Leaders Grant',
      providerName: 'World Leaders Forum',
      verificationStatus: 'VERIFIED',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'READY_FOR_REVIEW',
      userApprovedAt: null,
      notes: null,
    });

    // Ensure all missing items are resolved
    missingInfoTable.clear();

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/approve`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        consentConfirmed: true,
        consentSignature: 'Alexander Wright', previewJobId,
        consentHash: 'SCHOLARIS_CONSENT_ALEX_99',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('AWAITING_APPROVAL');
    expect(body.data.userApprovedAt).not.toBeNull();
    expect(body.data.notes).toContain('Alexander Wright');

    // Verify DB update
    const updated = required(applicationsTable.get(applicationId));
    expect(updated.status).toBe('AWAITING_APPROVAL');
    expect(updated.userApprovedAt).toBeInstanceOf(Date);
  });

  it('3. Rejects approval with 400 when signature is shorter than 3 characters', async () => {
    const applicationId = randomUUID();
    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId: randomUUID(),
      status: 'READY_FOR_REVIEW',
      userApprovedAt: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/approve`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        consentConfirmed: true,
        consentSignature: 'AB', // < 3 chars
      },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.success).toBe(false);
  });

  it('4. Rejects approval with 404/403 for unauthorized user (tenant isolation)', async () => {
    const applicationId = randomUUID();
    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId: randomUUID(),
      status: 'READY_FOR_REVIEW',
      userApprovedAt: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/approve`,
      headers: {
        authorization: `Bearer ${otherToken}`,
        'content-type': 'application/json',
      },
      payload: {
        consentConfirmed: true,
        consentSignature: 'Intruder User',
      },
    });

    expect(res.statusCode).toBe(403);
  });

  // =========================================================================
  // Mandatory Submission Rule Invariant (POST /api/v1/applications/:id/submit)
  // =========================================================================

  it('5. Mandatory Submission Rule: Strictly blocks submission with 403 Forbidden if unapproved', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'Future Tech Fellowship',
      providerName: 'Tech Alliance',
      verificationStatus: 'VERIFIED',
      websiteUrl: 'https://example.com/portal',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'DRAFT',
      userApprovedAt: null, // UNAPPROVED!
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/submit`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        confirmed: true,
      },
    });

    expect(res.statusCode).toBe(403);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('FORBIDDEN');
    expect(body.error.message).toContain('Explicit student authorization required before submitting');
  });

  it('6. Rejects submission with 400 SCHOLARSHIP_SUSPICIOUS if scholarship is flagged suspicious', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'Suspicious Giveaway Scholarship',
      providerName: 'Phishing Entity',
      verificationStatus: 'SUSPICIOUS',
      websiteUrl: 'https://phishing.example.com',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'AWAITING_APPROVAL',
      userApprovedAt: new Date(), // Has approval, but scholarship is suspicious
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/submit`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        confirmed: true,
      },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('SCHOLARSHIP_SUSPICIOUS');
  });

  it.each(['expired', 'future', 'already submitting'])('blocks %s approval before creating a job', async (reason) => {
    const id = randomUUID();
    const scholarshipId = randomUUID();
    scholarshipsTable.set(scholarshipId, { id: scholarshipId, verificationStatus: 'VERIFIED', websiteUrl: 'https://example.org/' });
    applicationsTable.set(id, {
      id, userId: studentUserId, scholarshipId,
      status: reason === 'already submitting' ? 'SUBMITTING' : 'AWAITING_APPROVAL',
      userApprovedAt: new Date(Date.now() + (reason === 'expired' ? -600000 : reason === 'future' ? 60000 : 0)),
    });
    const count = automationJobsTable.size;
    const headers = { authorization: `Bearer ${studentToken}` };
    const submit = () => app.inject({
      method: 'POST', url: `/api/v1/applications/${id}/submit`, headers, payload: { confirmed: true },
    });
    expect((await submit()).statusCode).toBe(403);
    expect(automationJobsTable.size).toBe(count);
    const renewal = await app.inject({
      method: 'POST', url: `/api/v1/applications/${id}/approve`, headers,
      payload: { consentConfirmed: true, consentSignature: 'Jane Doe', previewJobId },
    });
    if (reason === 'already submitting') {
      expect(renewal.statusCode).toBe(403);
    } else {
      expect(renewal.statusCode).toBe(200);
      expect((await submit()).statusCode).toBe(200);
    }
  });

  it.each([
    ['approve', { consentSignature: 'Jane Doe', previewJobId }],
    ['approve', { consentConfirmed: true, consentSignature: '   ' }],
    ['submit', {}],
    ['submit', undefined],
  ] as const)('requires explicit consent for %s', async (action, payload) => {
    const response = await app.inject({
      method: 'POST', url: `/api/v1/applications/${randomUUID()}/${action}`,
      headers: { authorization: `Bearer ${studentToken}` }, payload,
    });
    expect(response.statusCode).toBe(400);
  });

  it('7. Successfully enqueues SUBMIT_APPLICATION job and transitions status to SUBMITTING when approved', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'Merit Scholars Program',
      providerName: 'Merit Institute',
      verificationStatus: 'VERIFIED',
      websiteUrl: 'https://merit.example.org/apply',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'AWAITING_APPROVAL',
      notes: `Signed\nApproved preview: ${previewJobId}`,
      userApprovedAt: new Date(),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/submit`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'content-type': 'application/json',
      },
      payload: {
        confirmed: true,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('SUBMITTING');
    expect(body.data.jobId).toBeDefined();

    // Verify DB update
    const updated = required(applicationsTable.get(applicationId));
    expect(updated.status).toBe('SUBMITTING');

    // Verify automation job was created
    const createdJob = required(automationJobsTable.get(body.data.jobId));
    expect(createdJob).toBeDefined();
    expect(createdJob.type).toBe('SUBMIT_APPLICATION');
    expect(createdJob.applicationId).toBe(applicationId);
  });

  // =========================================================================
  // Live Submission Status & Proof (GET /api/v1/applications/:id/submission-status)
  // =========================================================================

  it('8. Returns live submission status with proof screenshot URL and confirmation code', async () => {
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();
    const submittedTime = new Date();

    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'National Honors Fellowship',
      providerName: 'Honors Council',
      verificationStatus: 'VERIFIED',
    });

    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId,
      status: 'SUBMITTED',
      userApprovedAt: new Date(Date.now() - 30000),
      submittedAt: submittedTime,
      submissionProofUrl: 'https://s3.scholaris.app/proofs/submitted-app-123.png',
      notes: 'Submission confirmation reference: HONORS-98721-CONFIRMED',
    });

    // Add associated automation job
    const jobId = randomUUID();
    automationJobsTable.set(jobId, {
      id: jobId,
      applicationId,
      type: 'SUBMIT_APPLICATION',
      status: 'COMPLETED',
      createdAt: submittedTime,
      errorLog: null,
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${applicationId}/submission-status`,
      headers: {
        authorization: `Bearer ${studentToken}`,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('SUBMITTED');
    expect(body.data.submissionProofUrl).toBe('https://s3.scholaris.app/proofs/submitted-app-123.png');
    expect(body.data.submittedAt).toBe(submittedTime.toISOString());
    expect(body.data.confirmationCode).toContain('HONORS-98721');
    expect(body.data.jobId).toBe(jobId);
    expect(body.data.jobStatus).toBe('COMPLETED');
  });

  it('9. Enforces tenant isolation on submission status endpoint', async () => {
    const applicationId = randomUUID();
    applicationsTable.set(applicationId, {
      id: applicationId,
      userId: studentUserId,
      scholarshipId: randomUUID(),
      status: 'SUBMITTED',
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${applicationId}/submission-status`,
      headers: {
        authorization: `Bearer ${otherToken}`,
      },
    });

    expect(res.statusCode).toBe(403);
  });
});
