import { required } from './support/records.js';
import type * as DB from '@scholaris/database';
import type * as Fixture from './support/records.js';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { buildApp } from '../src/app.js';
import { validateUrlForSSRF, SSRFProtectionError } from '../src/modules/scholarships/ssrf-validator.js';
import { FieldMatcherService } from '../src/modules/applications/field-matcher.service.js';
import { EssayDrafterService } from '../src/modules/applications/essay-drafter.service.js';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { AIService } from '@scholaris/ai';

describe('Security & Privacy Audit Penetration Suite (TASK-032)', () => {
  let app: FastifyInstance;

  const documentsTable = new Map<string, Partial<DB.Document>>();
  const applicationsTable = new Map<string, Fixture.Application>();
  const scholarshipsTable = new Map<string, Partial<DB.Scholarship>>();
  const educationTable = new Map<string, Partial<DB.EducationRecord>>();

  const victimUserId = randomUUID();
  const attackerUserId = randomUUID();
  let victimToken = '';
  let attackerToken = '';

  const mockPrisma = {
    $disconnect: async () => {},
    document: {
      findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
        Array.from(documentsTable.values()).find(
          (d) => d.id === where.id && (!where.userId || d.userId === where.userId)
        ) || null,
      findUnique: async ({ where }: { where: { id: string } }) => documentsTable.get(where.id) || null,
      findMany: async () => [],
      delete: async ({ where }: { where: { id: string } }) => documentsTable.delete(where.id),
    },
    application: {
      findUnique: async ({ where, include }: { where: { id: string }; include?: DB.Prisma.ApplicationInclude }) => {
        const rec = applicationsTable.get(where.id);
        if (!rec) return null;
        const res: Fixture.Application = { ...rec };
        if (include?.scholarship) res.scholarship = scholarshipsTable.get(required(rec.scholarshipId)) || null;
        if (include?.fields) res.fields = [];
        if (include?.fieldMappings) res.fieldMappings = [];
        if (include?.missingInformation) res.missingInformation = [];
        if (include?.applicationDocuments) res.applicationDocuments = [];
        if (include?.browserSessions) res.browserSessions = [];
        return res;
      },
    },
    educationRecord: {
      findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
        Array.from(educationTable.values()).find(
          (e) => e.id === where.id && (!where.userId || e.userId === where.userId)
        ) || null,
      findUnique: async ({ where }: { where: { id: string } }) => educationTable.get(where.id) || null,
      findMany: async () => [],
      delete: async ({ where }: { where: { id: string } }) => educationTable.delete(where.id),
    },
    scholarship: {
      findUnique: async ({ where }: { where: { id: string } }) => scholarshipsTable.get(where.id) || null,
    },
  };

  beforeAll(async () => {
    app = await buildApp();
    app.prisma = mockPrisma as unknown as DB.PrismaClient;
    await app.ready();

    victimToken = app.jwt.sign({ sub: victimUserId, email: 'victim@scholaris.test', role: 'STUDENT' });
    attackerToken = app.jwt.sign({ sub: attackerUserId, email: 'attacker@scholaris.test', role: 'STUDENT' });
  });

  afterAll(async () => {
    await app.close();
  });

  // =========================================================================
  // 1. Cross-User Tenant Isolation Penetration Attempts
  // =========================================================================

  it('1. Blocks cross-user document download, deletion, and S3 key spoofing with 403 Forbidden', async () => {
    const victimDocId = randomUUID();
    documentsTable.set(victimDocId, {
      id: victimDocId,
      userId: victimUserId,
      name: 'victim-passport.pdf',
      category: 'PASSPORT',
      fileKey: `documents/${victimUserId}/secret-passport.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      checksum: 'abc',
      ocrStatus: 'COMPLETED',
      extractedText: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Attacker tries to download victim's document
    const downloadRes = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${victimDocId}/download`,
      headers: { authorization: `Bearer ${attackerToken}` },
    });
    expect([403, 404]).toContain(downloadRes.statusCode);

    // Attacker tries to delete victim's document
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${victimDocId}`,
      headers: { authorization: `Bearer ${attackerToken}` },
    });
    expect([403, 404]).toContain(deleteRes.statusCode);
    expect(documentsTable.has(victimDocId)).toBe(true);

    // Attacker tries to register a document pointing to victim's S3 prefix
    const spoofRes = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/confirm-upload',
      headers: { authorization: `Bearer ${attackerToken}` },
      payload: {
        fileKey: `documents/${victimUserId}/stolen.pdf`,
        name: 'stolen.pdf',
        category: 'PASSPORT',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      },
    });
    expect(spoofRes.statusCode).toBe(403);
  });

  it('2. Blocks cross-user profile record mutation and cross-user application access with 403 Forbidden', async () => {
    const eduId = randomUUID();
    educationTable.set(eduId, {
      id: eduId,
      userId: victimUserId,
      institution: 'Oxford',
    });

    const delEduRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/profile/education/${eduId}`,
      headers: { authorization: `Bearer ${attackerToken}` },
    });
    expect([403, 404]).toContain(delEduRes.statusCode);
    expect(educationTable.has(eduId)).toBe(true);

    const scholarshipId = randomUUID();
    scholarshipsTable.set(scholarshipId, {
      id: scholarshipId,
      title: 'Protected Scholarship',
      providerName: 'Trust',
      verificationStatus: 'VERIFIED',
    });

    const appId = randomUUID();
    applicationsTable.set(appId, {
      id: appId,
      userId: victimUserId,
      scholarshipId,
      status: 'READY_FOR_REVIEW',
    });

    const reviewRes = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${appId}/review`,
      headers: { authorization: `Bearer ${attackerToken}` },
    });
    expect(reviewRes.statusCode).toBe(403);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/applications/${appId}/approve`,
      headers: { authorization: `Bearer ${attackerToken}` },
      payload: { consentConfirmed: true, consentSignature: 'Attacker' },
    });
    expect(approveRes.statusCode).toBe(403);
  });

  // =========================================================================
  // 2. SSRF Payload Blocking Against Internal & Metadata Subnets
  // =========================================================================

  it('3. Blocks all SSRF payloads targeting localhost, AWS/GCP metadata, private RFC1918 subnets, and file:// schemes', async () => {
    const ssrfPayloads = [
      'http://127.0.0.1:3001/api/v1/admin/metrics',
      'http://localhost:5432/',
      'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
      'http://10.0.0.1/internal',
      'http://172.16.0.12/admin',
      'http://192.168.1.1/router',
      'http://[::1]:8080/',
      'file:///etc/passwd',
      'ftp://internal.corp/secret',
    ];

    for (const payload of ssrfPayloads) {
      await expect(validateUrlForSSRF(payload)).rejects.toThrow(SSRFProtectionError);
    }

    // Verify API endpoint rejects SSRF payload cleanly
    const apiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/scholarships/analyze',
      headers: { authorization: `Bearer ${victimToken}` },
      payload: { url: 'http://169.254.169.254/latest/meta-data/' },
    });
    expect(apiRes.statusCode).toBe(400);
  });

  // =========================================================================
  // 3. AI Prompt PII Masking Audit
  // =========================================================================

  it('4. Masks contact and passport fixtures in matching and essay requests to both providers', async () => {
    const sensitivePassport = 'PII_SECRET_PASSPORT_998877';
    const scholarshipId = randomUUID();
    const applicationId = randomUUID();
    const fieldId = randomUUID();

    const email = 'student-canary@example.test';
    const phone = '+251 91 234 5678';
    const passport = 'AB12345678';
    const bodies: string[] = [];
    const hosts: string[] = [];
    const auditRows: unknown[] = [];
    const service = new AIService({ geminiApiKey: 'fixture-primary', openRouterApiKey: 'fixture-fallback' });

    const auditPrisma = {
      aIRequest: { create: async ({ data }: { data: unknown }) => auditRows.push(data) },
      $transaction: async <T>(fn: (tx: DB.PrismaClient) => Promise<T>) => fn(auditPrisma),
      application: {
        findUnique: async () => ({
          id: applicationId,
          status: 'DRAFT',
          userId: victimUserId,
          scholarshipId,
          scholarship: {
            id: scholarshipId,
            title: 'AI Ethics Fellowship',
            providerName: 'Open Science Institute',
            verificationStatus: 'VERIFIED',
          },
          fields: [
            {
              id: fieldId,
              applicationId,
              fieldKey: 'research_focus',
              label: 'Primary Research Focus Area',
              fieldType: 'TEXT',
              options: [],
              isRequired: true,
              pageNumber: 1,
            },
          ],
        }),
        update: async ({ data }: { data: Partial<DB.Application> }) => data,
      },
      userProfile: {
        findUnique: async () => ({
          userId: victimUserId,
          fullName: 'Amina Hassan',
          dateOfBirth: new Date('2001-04-28'),
          address: 'Canary Street',
          firstName: 'Amina',
          lastName: 'Hassan',
          nationality: 'Kenyan',
          residenceCountry: 'Kenya',
          passportNumberEncrypted: sensitivePassport,
          altEmail: email,
          phone,
          financialStatement: 'Low-income background',
        }),
      },
      educationRecord: {
        findMany: async () => [
          {
            level: 'MASTER',
            institution: 'University of Nairobi',
            degree: 'MSc',
            fieldOfStudy: 'Computer Science',
            gpa: 3.9,
            maxGpa: 4.0,
            honors: 'Summa Cum Laude',
            isCurrent: true,
          },
        ],
      },
      languageSkill: { findMany: async () => [] },
      achievement: { findMany: async () => [] },
      experience: { findMany: async () => [] },
      document: { findMany: async () => [{ id: 'private-doc-id', name: 'private-file.pdf', category: 'CV' }] },
      fieldMapping: {
        findMany: async () => [],
        findFirst: async () => null,
        deleteMany: async () => ({ count: 0 }),
        create: async ({ data }: { data: Partial<DB.FieldMapping> }) => ({ id: randomUUID(), ...data }),
        update: async ({ data }: { data: Partial<DB.FieldMapping> }) => data,
        createMany: async () => ({ count: 1 }),
      },
      missingInformation: {
        findMany: async () => [],
        deleteMany: async () => ({ count: 0 }),
        create: async ({ data }: { data: Partial<DB.MissingInformation> }) => ({ id: randomUUID(), ...data }),
        createMany: async () => ({ count: 1 }),
      },
    } as unknown as DB.PrismaClient;

    // Capture serialized HTTP bodies, not the pre-anonymization service inputs.
    const audit = new AIAuditService(auditPrisma, service);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const host = new URL(url).hostname;
      hosts.push(host);
      bodies.push(String(init.body));
      if (host === 'generativelanguage.googleapis.com') {
        return Response.json({ error: { message: 'synthetic-provider-error' } }, { status: 503 });
      }
      const content = bodies.length === 2 ? { matches: [] } : {
        essayDraft: 'Synthetic research goals. '.repeat(6), wordCount: 18,
        keyHighlightsUsed: [], suggestedEdits: [],
      };
      return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
    });
    try {
      await new FieldMatcherService(auditPrisma, audit).matchApplicationFields(applicationId, victimUserId);
      await new EssayDrafterService(auditPrisma, audit).draftEssay(victimUserId, applicationId, {
        fieldId, prompt: `Amina Hassan, Canary Street, 2001-04-28. Contact: ${email}, ${phone}. Passport: ${passport}.
Password: private-password
Bank account: private-account`,
        wordLimit: 300, targetTone: 'ACADEMIC',
      });
      const pair = ['generativelanguage.googleapis.com', 'openrouter.ai'];
      expect(hosts).toEqual([...pair, ...pair]);
      expect(auditRows).toHaveLength(2);
      for (const row of auditRows) expect(row).toMatchObject({ status: 'FALLBACK', provider: 'OPENROUTER' });
      for (const body of bodies) {
        expect(body).toContain('Computer Science');
        expect(body).not.toContain(victimUserId);
      }
      const observed = JSON.stringify([bodies, auditRows, warn.mock.calls]);
      for (const secret of [sensitivePassport, 'passportNumberEncrypted', email, phone, passport, 'synthetic-provider-error',
        'Amina', 'Hassan', 'Canary Street', '2001-04-28', 'Low-income background', 'private-password',
        'private-account', 'private-doc-id', 'private-file.pdf']) {
        expect(observed).not.toContain(secret);
      }
      expect(JSON.stringify(auditRows)).not.toContain('research goals');
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
  });
});
