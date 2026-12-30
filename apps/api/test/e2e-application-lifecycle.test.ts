import { required } from './support/records.js';
import type * as DB from '@scholaris/database';
import type * as Fixture from './support/records.js';
import { describe, vi, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import * as queue from '../src/modules/automation/automation.queue.js';
import { buildApp } from '../src/app.js';

describe('API Full Application Lifecycle E2E Integration (TASK-031)', () => {
  let app: FastifyInstance;

  const scholarshipsTable = new Map<string, Partial<DB.Scholarship>>();
  const applicationsTable = new Map<string, Fixture.Application>();
  const applicationFieldsTable = new Map<string, Partial<DB.ApplicationField>>();
  const fieldMappingsTable = new Map<string, Partial<DB.FieldMapping>>();
  const missingInfoTable = new Map<string, Partial<DB.MissingInformation>>();
  const applicationDocumentsTable = new Map<string, Partial<DB.ApplicationDocument>>();
  const browserSessionsTable = new Map<string, Partial<DB.BrowserSession>>();
  const automationJobsTable = new Map<string, Partial<DB.AutomationJob>>();

  const studentUserId = randomUUID();
  let studentToken = '';

  const mockPrisma = {
    $disconnect: async () => {},
    $transaction: async (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => fn(mockPrisma),
    scholarship: {
      findUnique: async ({ where }: { where: { id: string } }) => scholarshipsTable.get(where.id) || null,
    },
    applicationField: {
      findFirst: async ({ where }: { where: { applicationId: string; id: string } }) =>
        Array.from(applicationFieldsTable.values()).find(
          (f) => f.id === where.id && f.applicationId === where.applicationId
        ) || null,
    },
    application: {
      findFirst: async ({ where }: { where: { scholarshipId: string; userId: string } }) => {
        return (
          Array.from(applicationsTable.values()).find(
            (a) => a.userId === where.userId && a.scholarshipId === where.scholarshipId
          ) || null
        );
      },
      findUnique: async ({ where, include }: { where: { id: string }; include?: DB.Prisma.ApplicationInclude }) => {
        const record = applicationsTable.get(where.id);
        if (!record) return null;
        const res: Fixture.Application = { ...record };
        if (include?.scholarship) {
          res.scholarship = scholarshipsTable.get(required(record.scholarshipId)) || null;
        }
        if (include?.fields) {
          res.fields = Array.from(applicationFieldsTable.values()).filter(
            (f) => f.applicationId === record.id
          );
        }
        if (include?.fieldMappings) {
          res.fieldMappings = Array.from(fieldMappingsTable.values())
            .filter((m) => m.applicationId === record.id)
            .map((m) => ({ ...m, field: applicationFieldsTable.get(required(m.fieldId)) || null }));
        }
        if (include?.missingInformation) {
          res.missingInformation = Array.from(missingInfoTable.values())
            .filter((mi) => mi.applicationId === record.id)
            .map((mi) => ({ ...mi, field: mi.fieldId ? applicationFieldsTable.get(required(mi.fieldId)) : null }));
        }
        if (include?.applicationDocuments) {
          res.applicationDocuments = Array.from(applicationDocumentsTable.values()).filter(
            (ad) => ad.applicationId === record.id
          );
        }
        if (include?.browserSessions) {
          res.browserSessions = Array.from(browserSessionsTable.values()).filter(
            (bs) => bs.applicationId === record.id
          );
        }
        return res;
      },
      findMany: async ({ where }: { where: { userId: string } }) => {
        return Array.from(applicationsTable.values())
          .filter((a) => a.userId === where.userId)
          .map((a) => ({
            ...a,
            scholarship: scholarshipsTable.get(required(a.scholarshipId)) || null,
            missingInformation: Array.from(missingInfoTable.values()).filter(
              (m) => m.applicationId === a.id && !m.isResolved
            ),
            _count: {
              fields: Array.from(applicationFieldsTable.values()).filter((f) => f.applicationId === a.id).length,
              fieldMappings: Array.from(fieldMappingsTable.values()).filter((m) => m.applicationId === a.id).length,
              missingInformation: Array.from(missingInfoTable.values()).filter((m) => m.applicationId === a.id).length,
            },
          }));
      },
      create: async ({ data, include }: { data: Partial<DB.Application>; include?: DB.Prisma.ApplicationInclude }) => {
        const id = randomUUID();
        const record = {
          id,
          ...data,
          userApprovedAt: null,
          submittedAt: null,
          submissionProofUrl: null,
          notes: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        applicationsTable.set(id, record);
        const res: Fixture.Application = { ...record };
        if (include?.scholarship) {
          res.scholarship = scholarshipsTable.get(required(record.scholarshipId)) || null;
        }
        return res;
      },
      update: async ({ where, data, include }: { where: { id: string }; data: Partial<DB.Application>; include?: DB.Prisma.ApplicationInclude }) => {
        const existing = applicationsTable.get(where.id);
        if (!existing) throw new Error('Application not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        applicationsTable.set(where.id, updated);
        const res: Fixture.Application = { ...updated };
        if (include?.scholarship) {
          res.scholarship = scholarshipsTable.get(required(updated.scholarshipId)) || null;
        }
        return res;
      },
    },
    fieldMapping: {
      findFirst: async ({ where }: { where: { applicationId: string; fieldId: string } }) =>
        Array.from(fieldMappingsTable.values()).find(
          (m) => m.applicationId === where.applicationId && m.fieldId === where.fieldId
        ) || null,
      create: async ({ data }: { data: Partial<DB.FieldMapping> }) => {
        const id = randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        fieldMappingsTable.set(id, record);
        return record;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.FieldMapping> }) => {
        const existing = fieldMappingsTable.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date() };
        fieldMappingsTable.set(where.id, updated);
        return updated;
      },
    },
    missingInformation: {
      findUnique: async ({ where }: { where: { id: string } }) => missingInfoTable.get(where.id) || null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.MissingInformation> }) => {
        const existing = missingInfoTable.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date() };
        missingInfoTable.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: { where: { applicationId: string; fieldId: string }; data: Partial<DB.MissingInformation> }) => {
        let count = 0;
        for (const [id, m] of missingInfoTable.entries()) {
          if (m.applicationId === where.applicationId && (!where.fieldId || m.fieldId === where.fieldId)) {
            missingInfoTable.set(id, { ...m, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
      count: async ({ where }: { where: { applicationId: string; isResolved: boolean } }) =>
        Array.from(missingInfoTable.values()).filter(
          (m) =>
            m.applicationId === where.applicationId &&
            (where.isResolved === undefined || m.isResolved === where.isResolved)
        ).length,
    },
    automationJob: {
      create: async ({ data }: { data: Partial<DB.AutomationJob> }) => {
        const id = randomUUID();
        const record = { id, ...data, errorLog: null, createdAt: new Date(), updatedAt: new Date() };
        automationJobsTable.set(id, record);
        return record;
      },
      findFirst: async ({ where }: { where: { applicationId: string; type: string } }) =>
        Array.from(automationJobsTable.values()).find(
          (j) => j.applicationId === where.applicationId && j.type === where.type
        ) || null,
    },
  };

  beforeAll(async () => {
    app = await buildApp();
    app.prisma = mockPrisma as unknown as DB.PrismaClient;
    await app.ready();

    studentToken = app.jwt.sign({
      sub: studentUserId,
      email: 'e2e-student@scholaris.test',
      role: 'STUDENT',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('completes full API lifecycle from creation -> missing info resolution -> review -> explicit approval -> submission & dashboard tracking', async () => {
    const scholarshipId = randomUUID();
    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'E2E Global Merit Award',
      providerName: 'Global Merit Trust',
      websiteUrl: 'https://merit.example.org',
      applicationUrl: 'https://merit.example.org/apply',
      deadline: new Date(Date.now() + 10 * 86400_000),
      verificationStatus: 'VERIFIED',
      fundingType: 'FULL',
    });

    const dispatch = vi.spyOn(queue, 'enqueueAutomationJob').mockResolvedValueOnce(true);
    // 1. Create application
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/applications',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { scholarshipId },
    });
    expect(createRes.statusCode).toBe(201);
    const applicationId = createRes.json().data.id;

    expect(createRes.json().data.status).toBe('PREPARING');
    const jobId = createRes.json().data.extractionJobId;
    expect(automationJobsTable.get(jobId)).toMatchObject({ type: 'EXTRACT_FORM', status: 'QUEUED', applicationId });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      jobId, userId: studentUserId, scholarshipId, applicationId,
      type: 'EXTRACT_FORM', targetUrl: 'https://merit.example.org/apply',
    });
    const repeat = await app.inject({
      method: 'POST', url: '/api/v1/applications',
      headers: { authorization: `Bearer ${studentToken}` }, payload: { scholarshipId },
    });
    expect(repeat.json().data.id).toBe(applicationId);
    expect(dispatch).toHaveBeenCalledOnce();
    dispatch.mockRestore();
    const preparing = await app.inject({
      method: 'GET', url: `/api/v1/applications/${applicationId}/review`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(preparing.json().data).toMatchObject({
      status: 'PREPARING',
      summary: { completionPercentage: 0, totalFieldsCount: 0, canAuthorizeSubmission: false },
    });
    required(applicationsTable.get(applicationId)).status = 'DRAFT';
    required(automationJobsTable.get(jobId)).status = 'COMPLETED';

    // Seed extracted fields + 1 unresolved essay prompt
    const field1Id = randomUUID();
    const field2Id = randomUUID();
    applicationFieldsTable.set(field1Id, {
      id: field1Id,
      applicationId,
      fieldKey: 'full_name',
      label: 'Full Name',
      fieldType: 'TEXT',
      isRequired: true,
      pageNumber: 1,
    });
    applicationFieldsTable.set(field2Id, {
      id: field2Id,
      applicationId,
      fieldKey: 'motivation',
      label: 'Motivation Essay',
      fieldType: 'TEXTAREA',
      isRequired: true,
      pageNumber: 1,
    });
    fieldMappingsTable.set(randomUUID(), {
      id: randomUUID(),
      applicationId,
      fieldId: field1Id,
      mappedValue: 'Amina Hassan',
      sourceType: 'PROFILE',
      confidence: 1.0,
      isEditedByUser: false,
    });
    const missingId = randomUUID();
    missingInfoTable.set(missingId, {
      id: missingId,
      applicationId,
      fieldId: field2Id,
      prompt: 'Provide your motivation statement',
      category: 'ESSAY_RESPONSE',
      isResolved: false,
    });

    // 2. Review before resolution -> canAuthorizeSubmission must be false
    const reviewBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${applicationId}/review`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(reviewBefore.statusCode).toBe(200);
    expect(reviewBefore.json().data.summary.canAuthorizeSubmission).toBe(false);

    // 3. Resolve missing info item -> transitions to READY_FOR_REVIEW
    const resolveRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/applications/${applicationId}/missing-info/${missingId}`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { userResponse: 'I am dedicated to advancing clean energy research.' },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json().data.isAllResolved).toBe(true);

    // 4. Answered fields alone do not authorize submission
    const reviewAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${applicationId}/review`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(reviewAfter.statusCode).toBe(200);
    expect(reviewAfter.json().data.status).toBe('READY_FOR_REVIEW');
    expect(reviewAfter.json().data.summary.canAuthorizeSubmission).toBe(false);
    expect(reviewAfter.json().data.summary.completionPercentage).toBe(100);

    // 5. Attempting submit BEFORE approval must fail with 403 Forbidden
    const unapprovedSubmit = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/submit`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { confirmed: true },
    });
    expect(unapprovedSubmit.statusCode).toBe(403);

    const previewJobId = randomUUID();
    required(applicationsTable.get(applicationId)).automationJobs = [{
      id: previewJobId, type: 'FILL_FORM', status: 'COMPLETED', createdAt: new Date(),
      browserSessions: [{ lastScreenshotUrl: `previews/${studentUserId}/${applicationId}/${previewJobId}-${'a'.repeat(64)}.jpg` }],
    }];
    // 6. Explicit student approval
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/approve`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        consentConfirmed: true,
        consentSignature: 'Amina Hassan',
        previewJobId,
      },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().data.status).toBe('AWAITING_APPROVAL');

    const submitDispatch = vi.spyOn(queue, 'enqueueAutomationJob').mockResolvedValueOnce(true);
    // 7. Trigger submission -> transitions to SUBMITTING
    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${applicationId}/submit`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { confirmed: true },
    });
    submitDispatch.mockRestore();
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().data.status).toBe('SUBMITTING');

    // 8. Simulate browser worker confirmation + verify status & dashboard
    await mockPrisma.application.update({
      where: { id: applicationId },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        submissionProofUrl: 'https://s3.scholaris.app/proofs/e2e-proof.png',
        notes: 'Confirmation reference: SCH-2026-E2E',
      },
    });

    const statusRes = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${applicationId}/submission-status`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().data.status).toBe('SUBMITTED');
    expect(statusRes.json().data.confirmationCode).toBe('SCH-2026-E2E');

    const dashboardRes = await app.inject({
      method: 'GET',
      url: '/api/v1/applications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(dashboardRes.statusCode).toBe(200);
    expect(dashboardRes.json().data).toHaveLength(1);
    expect(dashboardRes.json().data[0].status).toBe('SUBMITTED');
    expect(dashboardRes.json().data[0].completionPercentage).toBe(100);
  });
});
