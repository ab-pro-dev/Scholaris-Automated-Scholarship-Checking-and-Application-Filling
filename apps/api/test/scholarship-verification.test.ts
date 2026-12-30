import { required } from './support/records.js';
import type * as Fixture from './support/records.js';
import type * as DB from '@scholaris/database';
import { verificationCases } from './verification-cases.js';
import { selectVerificationEvidence } from '../src/modules/scholarships/verification-evidence.js';
import { supportedFunding } from '../src/modules/scholarships/verification-funding.js';
import { checkPublicScholarshipUrl } from '../src/modules/scholarships/public-scholarship-check.js';
import { AppError } from '@scholaris/shared';
import { describe, vi, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { buildApp } from '../src/app.js';
import { evaluateDomainCredibility } from '../src/modules/scholarships/domain-verifier.js';
import {
  ScholarshipVerificationService,
  scholarshipVerificationOutputSchema,
  scanHeuristicRedFlags,
  ScholarshipVerificationOutput,
} from '../src/modules/scholarships/scholarship-verification.service.js';
import { ScholarshipFetcherService, FetchedWebContent } from '../src/modules/scholarships/scholarship-fetcher.service.js';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { sharedAILimiter } from '../src/modules/ai/ai-rate-limiter.js';
import { BaseAIProvider, AIService, RawAIResponse, AIExecutionOptions } from '@scholaris/ai';
import { PrismaClient } from '@scholaris/database';

class MockVerificationAIProvider extends BaseAIProvider {
  constructor(
    readonly name: 'GEMINI' | 'OPENROUTER',
    readonly defaultModel: string,
    private mockJson: string = '{}'
  ) {
    super();
  }

  isAvailable() {
    return true;
  }

  setMockJson(json: string) {
    this.mockJson = json;
  }

  async generate(_options: AIExecutionOptions): Promise<RawAIResponse> {
    return {
      rawText: this.mockJson,
      provider: this.name,
      model: this.defaultModel,
      promptTokens: 1200,
      completionTokens: 350,
      totalTokens: 1550,
    };
  }
}

describe('AI Authenticity Verification Engine (TASK-016)', () => {
  let app: FastifyInstance;

  // In-memory mock database
  const usersTable = new Map<string, Partial<DB.User> & { id: string }>();
  const scholarshipsTable = new Map<string, Fixture.Scholarship>();
  const scholarshipSourcesTable = new Map<string, Partial<DB.ScholarshipSource>>();
  const aiRequestsTable = new Map<string, Partial<DB.AIRequest>>();

  const mockPrisma = {
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.id) return usersTable.get(where.id) || null;
        if (where.email) {
          return Array.from(usersTable.values()).find((u) => u.email === where.email) || null;
        }
        return null;
      },
      create: async ({ data }: { data: Partial<DB.User> }) => {
        const id = randomUUID();
        const user = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        usersTable.set(id, user);
        return user;
      },
    },
    userProfile: {
      create: async ({ data }: { data: Partial<DB.UserProfile> & { userId: string } }) => {
        const id = randomUUID();
        const profile = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        return profile;
      },
    },
    scholarship: {
      findFirst: async ({ where }: { where: { websiteUrl: string } }) => {
        const items = Array.from(scholarshipsTable.values());
        if (where.websiteUrl) {
          const found = items.find((s) => s.websiteUrl === where.websiteUrl);
          if (!found) return null;
          const sources = Array.from(scholarshipSourcesTable.values()).filter(
            (src) => src.scholarshipId === found.id
          );
          return { ...found, sources };
        }
        return null;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = scholarshipsTable.get(where.id);
        if (!found) return null;
        const sources = Array.from(scholarshipSourcesTable.values()).filter(
          (src) => src.scholarshipId === found.id
        );
        return { ...found, sources };
      },
      create: async ({ data }: { data: Fixture.ScholarshipInput }) => {
        const id = randomUUID();
        const { sources, ...rest } = data;
        const record = {
          id,
          ...rest,
          createdAt: new Date(),
          updatedAt: new Date(),
          sources: [] as Partial<DB.ScholarshipSource>[],
        };
        if (sources?.create) {
          const sourceId = randomUUID();
          const sourceRecord = {
            id: sourceId,
            scholarshipId: id,
            ...sources.create,
            createdAt: new Date(),
          };
          scholarshipSourcesTable.set(sourceId, sourceRecord);
          record.sources.push(sourceRecord);
        }
        scholarshipsTable.set(id, record);
        return record;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.Scholarship> }) => {
        const existing = scholarshipsTable.get(where.id);
        if (!existing) throw new Error('Scholarship not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        scholarshipsTable.set(where.id, updated);
        return updated;
      },
    },
    scholarshipSource: {
      create: async ({ data }: { data: Partial<DB.ScholarshipSource> }) => {
        const id = randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        scholarshipSourcesTable.set(id, record);
        return record;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<DB.ScholarshipSource> }) => {
        const existing = scholarshipSourcesTable.get(where.id);
        if (!existing) throw new Error('Source not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        scholarshipSourcesTable.set(where.id, updated);
        return updated;
      },
    },
    aIRequest: {
      create: async ({ data }: { data: Partial<DB.AIRequest> }) => {
        const id = randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        aiRequestsTable.set(id, record);
        return record;
      },
    },
    $transaction: async <T>(callback: (tx: DB.PrismaClient) => Promise<T>) => callback(mockPrisma),
    $disconnect: async () => {},
  } as unknown as PrismaClient;

  class MockVerificationFetcher extends ScholarshipFetcherService {
    async fetchSafeContent(targetUrl: string): Promise<FetchedWebContent> {
      return {
        html: `<html><body>Extracted page for ${targetUrl}</body></html>`,
        cleanText: targetUrl.includes('global-scholarship-awards.net')
          ? 'Pay a processing fee to receive the scholarship.'
          : 'Merit scholarship for eligible graduate students. The award covers full tuition. Apply by 15 June.',
        title: 'Scholarship Details',
        finalUrl: targetUrl,
        statusCode: 200,
        contentLengthBytes: 250,
      };
    }
  }

  it.each([
    ['No application fee, but transfer USD 50 to our agent.', 'FEE_REQUIRED'],
    ['Application fees are waived. Pay $25 to claim your scholarship.', 'FEE_REQUIRED'],
    ['Send 100 birr to unlock the award.', 'FEE_REQUIRED'],
    ['Never send money to claim an award. Pay $49.95 to secure a place.', 'FEE_REQUIRED'],
    ['Enter your email password to claim funding.', 'CREDENTIAL_OR_BANKING_REQUEST'],
    ['Never share your password. Email us your password instead.', 'CREDENTIAL_OR_BANKING_REQUEST'],
    ['Do not send your bank account PIN, but provide your email password.', 'CREDENTIAL_OR_BANKING_REQUEST'],
    ['Please submit your account password for verification.', 'CREDENTIAL_OR_BANKING_REQUEST'],
  ])('detects a demand in %s', (text, flag) => {
    expect(scanHeuristicRedFlags(text, 'example.edu')).toContain(flag);
  });

  it.each([
    'The application fee has been waived.',
    'We do not charge a registration fee.',
    'Do not pay a processing fee.',
    'We will never ask for your online banking password.',
    'Never send your bank account PIN to anyone.',
    'Create a password to sign in. Reset your password here.',
    'Enter your password to sign in.',
    'Never send money to claim an award.',
    'We will transfer $500 to the recipient each month.',
  ])('preserves legitimate instructions in %s', text => {
    expect(scanHeuristicRedFlags(text, 'example.edu')).toEqual([]);
  });

  it('measures labeled scholarship evidence against the Phase 2 baseline', async () => {
    for (const fixture of verificationCases) {
      const host = fixture.host ?? 'awards.example.edu';
      const url = `https://${host}/award`;
      const finalHost = fixture.redirect ?? host;
      const fetcher = new MockVerificationFetcher();
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({
        title: 'Student services', cleanText: fixture.text, html: fixture.text,
        finalUrl: `https://${finalHost}/award`, statusCode: 200,
        contentLengthBytes: Buffer.byteLength(fixture.text),
      });
      const result = await checkPublicScholarshipUrl(url, fetcher);
      expect(result.domain, fixture.name).toBe(finalHost);
      expect(result.checks.aiAnalyzed).toBe(false);

      // Stress the signed-in safeguards with a model that always trusts the page.
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture', JSON.stringify({
        status: 'VERIFIED', institutionMatch: true, confidenceScore: 99, scamFlags: [],
        summary: 'Fixture model trusts this page.', evidenceNotes: 'Fixture model assumes a match.',
      }));
      const audit = new AIAuditService(mockPrisma, new AIService({}, provider));
      const id = randomUUID();
      scholarshipsTable.set(id, { id, websiteUrl: url, title: 'Student award', providerName: host });
      const report = await new ScholarshipVerificationService(mockPrisma, audit, fetcher).verifyScholarship(id);
      const source = required([...scholarshipSourcesTable.values()].find(row => row.scholarshipId === id));
      expect(source, fixture.name).toMatchObject({
        sourceDomain: finalHost, scamFlagsDetected: report.scamFlags, evidenceNotes: report.evidenceNotes,
      });
      expect(required(scholarshipsTable.get(id)).verificationStatus).toBe(report.status);
      expect(result.canApply).toBe(result.status !== 'SUSPICIOUS');
      expect(report.isEligibleForAutoFill).toBe(report.status !== 'SUSPICIOUS');
      if (fixture.flag) {
        expect(report.aiMetrics.model, fixture.name).toBe('not-run');
        expect(result.scamFlags, fixture.name).toContain(fixture.flag);
        expect(source.scamFlagsDetected, fixture.name).toContain(fixture.flag);
      }
      if (fixture.limitation) {
        expect(report.aiMetrics.model, fixture.name).toBe('not-run');
        expect(result.summary, fixture.name).toMatch(fixture.limitation);
        expect(source.evidenceNotes, fixture.name).toMatch(fixture.limitation);
      }
      expect(result.status, fixture.name).toBe(fixture.expected);
      expect(report.status, fixture.name).toBe(fixture.expected);
    }
  });

  describe('Live verification evidence (TASK-037)', () => {
    const url = 'https://awards.example.edu/apply';
    it.each([
      ['Merit Scholarship applications close 15 June 2096.', 'VERIFIED', true],
      ['Arts Scholarship applications close 15 June 2096.', 'VERIFIED', false],
      ['Merit Scholarship interview deadline: 15 June 2096.', 'VERIFIED', false],
      ['Merit Scholarship applications close 15 June 2096.', 'UNCERTAIN', false],
      ['Merit Scholarship applications close 15 June 2096.', 'SUSPICIOUS', false],
    ] as const)('checks the saved deadline for %s (%s)', async (sentence, status, accepted) => {
      const id = randomUUID();
      const title = 'Merit Scholarship 2096';
      const previous = new Date('2096-06-01T12:30:00Z');
      scholarshipsTable.set(id, { id, title, websiteUrl: url, deadline: previous });
      const fetcher = new MockVerificationFetcher();
      const page = await fetcher.fetchSafeContent(url);
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({
        ...page, title, cleanText: 'Merit Scholarship open to graduates. ' + sentence,
      });
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture', JSON.stringify({
        status, institutionMatch: true, confidenceScore: 90, scamFlags: [],
        summary: 'Apply by 15 June 2096.', evidenceNotes: 'Deadline: 2096-06-15.',
        detectedDeadline: '2096-06-15',
      }));
      const audit = new AIAuditService(mockPrisma, new AIService({}, provider));
      await new ScholarshipVerificationService(mockPrisma, audit, fetcher).verifyScholarship(id, randomUUID());
      const saved = required(scholarshipsTable.get(id));
      expect(saved.deadline).toEqual(accepted ? new Date('2096-06-15T00:00:00Z') : previous);
      const source = required([...scholarshipSourcesTable.values()].find(row => row.scholarshipId === id));
      if (!accepted) {
        expect(saved.verificationSummary).not.toContain('2096');
        expect(source.evidenceNotes).not.toContain('2096');
      }
    });

    it.each([
      ['Merit Scholarship is fully funded.', 'FULL'],
      ['Merit Scholarship provides partial funding.', 'PARTIAL'],
      ['Merit Scholarship covers tuition only.', 'TUITION_ONLY'],
      ['Merit Scholarship provides a stipend only.', 'STIPEND_ONLY'],
      ['Merit Scholarship covers full tuition.', undefined],
      ['Merit Scholarship is not fully funded.', undefined],
      ['Merit Scholarship is fully funded only for selected students.', undefined],
      ['Merit Scholarship is fully funded. Merit Scholarship is partially funded.', undefined],
      ['Another Scholarship is fully funded.', undefined],
      ['International Merit Scholarship is fully funded.', undefined],
      ['The Merit Scholarship is fully funded but only for returning students.', undefined],
    ])('checks explicit award terms in %s', (body, expected) => {
      expect(supportedFunding('Merit Scholarship', body, body)).toBe(expected);
    });

    it('requires matching body, excerpt and saved award identity', () => {
      const body = 'Merit Scholarship is fully funded.';
      expect(supportedFunding('Merit Scholarship', body, 'Apply now')).toBeUndefined();
      expect(supportedFunding('Merit Scholarship', 'Apply now', body)).toBeUndefined();
      expect(supportedFunding('Merit Scholarship', body, body, 'Arts Scholarship')).toBeUndefined();
    });

    it.each([
      ['Courses with full funding are excluded.', false],
      ['The Science Scholarship is fully funded.', false],
      ['The Merit Scholarship is not fully funded.', false],
      ['The Merit Scholarship is fully funded.', true],
    ])('guards displayed and saved AI claims for %s', async (terms, supported) => {
      const title = 'Merit Scholarship';
      const fetcher = new MockVerificationFetcher();
      const page = await fetcher.fetchSafeContent(url);
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({
        ...page, title, cleanText: title + ' open to graduates. ' + terms,
      });
      const summary = 'Fully funded, including a $9000 stipend.';
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture');
      const ai = new AIService({}, provider);
      provider.setMockJson(JSON.stringify({ verdict: 'VERIFIED', summary }));
      const result = await checkPublicScholarshipUrl(url, fetcher, ai);
      expect(result.checks.aiAnalyzed).toBe(true);
      const id = randomUUID();
      scholarshipsTable.set(id, { id, title, websiteUrl: url, fundingType: 'PARTIAL' });
      provider.setMockJson(JSON.stringify({
        status: 'VERIFIED', confidenceScore: 95, institutionMatch: true, scamFlags: [],
        detectedFundingType: 'FULL', summary, evidenceNotes: 'Tuition and travel expenses covered.',
      }));
      const report = await new ScholarshipVerificationService(mockPrisma, new AIAuditService(mockPrisma, ai), fetcher)
        .verifyScholarship(id);
      const saved = required(scholarshipsTable.get(id));
      const source = required([...scholarshipSourcesTable.values()].find(row => row.scholarshipId === id));
      expect(saved.fundingType).toBe(supported ? 'FULL' : 'PARTIAL');
      for (const text of [result.summary, report.summary, report.evidenceNotes, saved.verificationSummary, source.evidenceNotes]) {
        expect(text).not.toMatch(/9000|stipend|travel/i);
        expect(/fully funded/i.test(required(text))).toBe(supported);
      }
    });

    it('masks credentials before selecting a passage that starts inside a credential', () => {
      const source = 'Menu '.repeat(820) + 'Bearer private-token ' + 'News '.repeat(29) +
        'Annual stipend of £900. ' + 'News '.repeat(400);
      const excerpt = selectVerificationEvidence(source);
      expect(excerpt).toContain('Annual stipend of £900');
      expect(excerpt).not.toContain('private-token');
    });

    it('preserves short pages and keeps overlapping evidence in source order once', () => {
      const facts = 'The scholarship covers full tuition. Applicants must be enrolled. Apply by 15 June.';
      expect(selectVerificationEvidence(facts)).toBe(facts);
      const source = 'Menu '.repeat(810) + facts + ' News'.repeat(500) + ' Annual stipend of £900.';
      const excerpt = selectVerificationEvidence(source);
      expect(excerpt.length).toBeLessThanOrEqual(3500);
      expect(excerpt.split(facts)).toHaveLength(2);
      expect(excerpt.indexOf('Annual stipend')).toBeGreaterThan(excerpt.indexOf(facts));
    });

    it('sends late evidence to both providers even after repetitive funding text', async () => {
      const fetcher = new MockVerificationFetcher();
      const page = await fetcher.fetchSafeContent(url);
      const cleanText = 'Research scholarship covers full tuition. '.repeat(95) +
        'Applicants must be residents of Canada. Contact: student@example.test ' +
        'News '.repeat(180) + 'Applications close 15 June. ' +
        'News '.repeat(180) + 'Send money to a private wallet.';
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({ ...page, cleanText });
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture');
      const generate = vi.spyOn(provider, 'generate');
      const ai = new AIService({}, provider);
      provider.setMockJson(JSON.stringify({ verdict: 'UNCERTAIN', summary: 'Review the payment.' }));
      await checkPublicScholarshipUrl(url, fetcher, ai);
      const id = randomUUID();
      scholarshipsTable.set(id, { id, websiteUrl: url });
      provider.setMockJson(JSON.stringify({
        status: 'UNCERTAIN', institutionMatch: false, confidenceScore: 45, scamFlags: [],
        summary: 'Review the payment.', evidenceNotes: 'Private wallet mentioned.',
      }));
      await new ScholarshipVerificationService(mockPrisma, new AIAuditService(mockPrisma, ai), fetcher)
        .verifyScholarship(id);
      expect(generate).toHaveBeenCalledTimes(2);
      for (const [request] of generate.mock.calls) {
        expect(request.prompt).toContain('covers full tuition');
        expect(request.prompt).toContain('Applicants must be residents of Canada');
        expect(request.prompt).toContain('Applications close 15 June');
        expect(request.prompt).toContain('Send money to a private wallet');
        expect(request.prompt).not.toContain('student@example.test');
      }
    });

    it('sends the signed-in output contract and rejects malformed verdicts before saving', async () => {
      const id = randomUUID();
      scholarshipsTable.set(id, { id, websiteUrl: url, verificationStatus: 'UNCERTAIN' });
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture', JSON.stringify({
        status: 'VERIFIED', summary: 'Looks legitimate.', confidenceScore: '99',
        institutionMatch: 'true', scamFlags: 'none',
      }));
      const generate = vi.spyOn(provider, 'generate');
      const audit = new AIAuditService(mockPrisma, new AIService({}, provider));
      const verifier = new ScholarshipVerificationService(mockPrisma, audit, new MockVerificationFetcher());
      await expect(verifier.verifyScholarship(id)).rejects.toMatchObject({ name: 'AISchemaValidationError' });
      expect(required(scholarshipsTable.get(id)).verificationStatus).toBe('UNCERTAIN');
      expect([...scholarshipSourcesTable.values()].some(row => row.scholarshipId === id)).toBe(false);
      const prompt = generate.mock.calls[0][0].prompt;
      for (const key of Object.keys(scholarshipVerificationOutputSchema.shape)) {
        expect(prompt).toContain(`"${key}":`);
      }
      expect(prompt).toContain('"confidenceScore": number');
      expect(prompt).toContain('"institutionMatch": boolean');
      expect(prompt).toContain('"scamFlags": array');
      expect(prompt).toContain('"evidenceNotes": nonempty string');
    });

    it('keeps private URL components and page contacts out of public AI checks', async () => {
      const fetcher = new MockVerificationFetcher();
      const link = url + '/private-path?token=private-query#private-fragment';
      const page = await fetcher.fetchSafeContent(link);
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({
        ...page, cleanText: page.cleanText + ' Contact: student@example.test',
      });
      const provider = new MockVerificationAIProvider('GEMINI', 'fixture');
      provider.setMockJson(JSON.stringify({ verdict: 'UNCERTAIN', summary: 'Check details.' }));
      const generate = vi.spyOn(provider, 'generate');
      const result = await checkPublicScholarshipUrl(link, fetcher, new AIService({}, provider));
      expect(result.checks.aiAnalyzed).toBe(true);
      const prompt = generate.mock.calls[0][0].prompt;
      expect(prompt).toContain('awards.example.edu');
      expect(prompt).toContain('full tuition');
      expect(prompt).not.toMatch(/private-path|private-query|private-fragment|student@example\.test/);
    });

    it('keeps public evidence checks available without more AI calls when the public budget is exhausted', async () => {
      const ai = new AIService({}, new MockVerificationAIProvider('GEMINI', 'fixture'));
      const generate = vi.spyOn(ai, 'generateText');
      const fetcher = new MockVerificationFetcher();
      const baseline = await checkPublicScholarshipUrl(url, fetcher);
      sharedAILimiter.reset();
      try {
        const quota = await sharedAILimiter.getQuotaStatus('public-checker');
        await sharedAILimiter.run('public-checker', 300, async () => ({
          provider: 'GEMINI', model: 'fixture', promptTokens: quota.maxTokensPerDay,
          completionTokens: 0, totalTokens: quota.maxTokensPerDay,
        }));
        expect(await checkPublicScholarshipUrl(url, fetcher, ai)).toEqual(baseline);
        expect(generate).not.toHaveBeenCalled();
        expect((await sharedAILimiter.getQuotaStatus(randomUUID())).isAllowed).toBe(true);
      } finally {
        sharedAILimiter.reset();
      }
    });
    it.each([
      ['timeout', new Error('internal timeout details')],
      ['missing page', new AppError('missing', 404)],
      ['blank body', '  '],
      ['login wall', 'Scholarships with full tuition. Please sign in to see the listing.'],
      ['navigation only', 'Scholarships | Eligibility | Deadlines | Tuition | Home'],
      ['application link', 'You can apply for the research scholarship online.'],
      ['generic condition', 'You can apply for this scholarship if you are interested.'],
      ['account instructions', 'Scholarship. You can apply if you have an account.'],
      ['different subject', 'Scholarships. You can apply for parking if you are a student.'],
      ['unrelated condition', 'Scholarships | Parking | You can apply if you are a resident.'],
      ['tuition schedule', 'Scholarships Tuition 2027 payment schedule'],
      ['unrelated deadline', 'Scholarships | Library | Parking permit deadline 15 June'],
      ['separate announcement', 'Explore scholarships. The library is open to visitors.'],
      ['unrelated eligibility', 'Financial aid | Parking permits are open to staff'],
      ['distant text', 'Scholarships ' + 'Campus news '.repeat(30) + 'applications close 5 May'],
      ['captcha', 'Scholarship deadline June 15. Complete the CAPTCHA.'],
      ['challenge', 'Verify you are human to view scholarship eligibility and deadlines.'],
      ['unrelated content', 'Welcome to our university library.'],
      ['title only', 'Scholarship Details'],
    ] as const)('does not endorse a trusted host with %s', async (_, response) => {
      const fetcher = new MockVerificationFetcher();
      const page = await fetcher.fetchSafeContent(url);
      const fetch = vi.spyOn(fetcher, 'fetchSafeContent');
      if (response instanceof Error) fetch.mockRejectedValue(response);
      else fetch.mockResolvedValue({ ...page, cleanText: response });
      const ai = new AIService({}, mockAiProvider);
      const generate = vi.spyOn(ai, 'generateText');
      const result = await checkPublicScholarshipUrl(url, fetcher, ai);
      expect(result.status).toBe('UNCERTAIN');
      expect(result.confidenceScore).toBeLessThan(70);
      expect(result.checks.aiAnalyzed).toBe(false);
      expect(generate).not.toHaveBeenCalled();
      expect(result.summary).not.toContain('internal timeout details');
      if (response instanceof AppError) expect(result.summary).toContain('404');
      if (response instanceof Error) expect(result.checks.pageFetched).toBe(false);

      const id = randomUUID();
      scholarshipsTable.set(id, {
        id, websiteUrl: url, verificationStatus: 'VERIFIED',
        verificationSummary: 'Formerly verified scholarship with full tuition and eligibility details.',
      });
      const audit = new AIAuditService(mockPrisma, ai);
      const execute = vi.spyOn(audit, 'executeStructuredWithAudit');
      const report = await new ScholarshipVerificationService(mockPrisma, audit, fetcher).verifyScholarship(id);
      expect(report.status).toBe('UNCERTAIN');
      expect(report.institutionMatch).toBe(false);
      expect(required(scholarshipsTable.get(id)).verificationStatus).toBe('UNCERTAIN');
      expect(execute).not.toHaveBeenCalled();
    });

    it.each([
      'Research fellowship. Applicants must be enrolled full time.',
      'You can apply for a research scholarship if you are: a citizen of another country.',
      'Merit scholarship. You may apply if you are enrolled in a graduate course.',
      'Travel grant: You can apply if you hold a degree in biology.',
      'Merit scholarship. The award covers full tuition.',
      'Merit scholarship | Apply by 15 June.',
      'Full tuition scholarship for engineering students.',
      'Graduate bursary: annual stipend of $5000.',
      'Scholarships | Library | Research grant applications close 5 May.',
    ])('recognizes supporting details in %s', async cleanText => {
      const fetcher = new MockVerificationFetcher();
      const page = await fetcher.fetchSafeContent(url);
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue({ ...page, cleanText });
      expect((await checkPublicScholarshipUrl(url, fetcher)).status).toBe('VERIFIED');
    });

    it.each([
      ['<nav><a>Scholarships</a></nav><main>Parking applications close 5 May.</main>', 'UNCERTAIN'],
      ['<title>Scholarships</title><main>Library open to visitors.</main>', 'UNCERTAIN'],
      ['<nav>Scholarships</nav><main>Research fellowship open to students.</main>', 'VERIFIED'],
      ['<nav>Pay a processing fee</nav><main>Research fellowship open to students.</main>', 'SUSPICIOUS'],
    ])('separates navigation from evidence in %s', async (html, expected) => {
      const fetcher = new ScholarshipFetcherService({ customDnsResolver: async () => ['93.184.216.34'] });
      const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(html));
      try {
        const result = await checkPublicScholarshipUrl(url, fetcher);
        expect(result.checks.pageFetched).toBe(true);
        expect(result.status).toBe(expected);
      } finally {
        request.mockRestore();
      }
    });

    it('limits a stalled response body even after HTTP 200 headers', async () => {
      const fetcher = new ScholarshipFetcherService({
        timeoutMs: 30, customDnsResolver: async () => ['93.184.216.34'],
      });
      const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, options) =>
        new Response(new ReadableStream({
          start(controller) {
            options?.signal?.addEventListener('abort', () =>
              controller.error(new DOMException('Timed out', 'AbortError')));
          },
        }))
      );
      try {
        const result = await checkPublicScholarshipUrl(url, fetcher);
        expect(request).toHaveBeenCalledOnce();
        expect(result.status).toBe('UNCERTAIN');
        expect(result.checks.pageFetched).toBe(false);
      } finally {
        request.mockRestore();
      }
    });

    it('keeps existing fraud warnings when a recheck fails', async () => {
      const id = randomUUID();
      scholarshipsTable.set(id, { id, websiteUrl: url, verificationStatus: 'SUSPICIOUS' });
      const sourceId = randomUUID();
      scholarshipSourcesTable.set(sourceId, { id: sourceId, scholarshipId: id, scamFlagsDetected: ['FEE_REQUIRED'] });
      const fetcher = new MockVerificationFetcher();
      vi.spyOn(fetcher, 'fetchSafeContent').mockRejectedValue(new Error('timeout'));
      const audit = new AIAuditService(mockPrisma, new AIService({}, mockAiProvider));
      const report = await new ScholarshipVerificationService(mockPrisma, audit, fetcher).verifyScholarship(id);
      expect(report.status).toBe('SUSPICIOUS');
      expect(report.isEligibleForAutoFill).toBe(false);
      expect(report.scamFlags).toContain('FEE_REQUIRED');
    });

    it('does not transfer domain trust across redirects or allow AI to replace it', async () => {
      const fetcher = new MockVerificationFetcher();
      const destination = await fetcher.fetchSafeContent('https://unconfirmed.example/apply');
      vi.spyOn(fetcher, 'fetchSafeContent').mockResolvedValue(destination);
      const provider = new MockVerificationAIProvider('GEMINI', 'test-model');
      provider.setMockJson(JSON.stringify({ verdict: 'VERIFIED', summary: 'Completely safe.' }));
      const ai = new AIService({}, provider);
      const result = await checkPublicScholarshipUrl(url, fetcher, ai);
      expect(result.checks.aiAnalyzed).toBe(true);
      expect(result.domain).toBe('unconfirmed.example');
      expect(result.status).toBe('UNCERTAIN');
      expect(result.summary).not.toContain('Completely safe');
    });
  });

  let testUserToken: string;
  let mockAiProvider: MockVerificationAIProvider;

  beforeAll(async () => {
    app = await buildApp();
    app.prisma = mockPrisma;

    mockAiProvider = new MockVerificationAIProvider('GEMINI', 'gemini-1.5-flash');
    const customAiService = new AIService({}, mockAiProvider);
    const customAiAuditService = new AIAuditService(mockPrisma, customAiService);
    const customFetcher = new MockVerificationFetcher();

    app.aiAuditService = customAiAuditService;
    app.scholarshipFetcherService = customFetcher;

    // Register test student
    const userRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'verifier.student@oxford.ac.uk',
        password: 'Password123!',
        firstName: 'Grace',
        lastName: 'Hopper',
      },
    });

    const userBody = JSON.parse(userRes.body);
    testUserToken = userBody.data.tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Domain Credibility Evaluator (domain-verifier.ts)', () => {
    it('classifies accredited university TLDs (.edu, .ac.uk, .edu.au) as ACADEMIC', () => {
      const ox = evaluateDomainCredibility('ox.ac.uk');
      expect(ox.category).toBe('ACADEMIC');
      expect(ox.isAcademicTld).toBe(true);
      expect(ox.baseCredibilityScore).toBeGreaterThanOrEqual(45);

      const harvard = evaluateDomainCredibility('scholarships.harvard.edu');
      expect(harvard.category).toBe('ACADEMIC');
      expect(harvard.isAcademicTld).toBe(true);

      const melbourne = evaluateDomainCredibility('unimelb.edu.au');
      expect(melbourne.category).toBe('ACADEMIC');
    });

    it('classifies government TLDs (.gov, .gov.uk, .europa.eu) as GOVERNMENT', () => {
      const gov = evaluateDomainCredibility('education.gov.uk');
      expect(gov.category).toBe('GOVERNMENT');
      expect(gov.isGovernmentTld).toBe(true);
      expect(gov.baseCredibilityScore).toBe(45);

      const eu = evaluateDomainCredibility('erasmus-plus.ec.europa.eu');
      expect(eu.isKnownScholarshipProvider || eu.isGovernmentTld).toBe(true);
    });

    it('recognizes verified international bodies (DAAD, Fulbright, Chevening, Rhodes)', () => {
      const daad = evaluateDomainCredibility('daad.de');
      expect(daad.category).toBe('VERIFIED_PROVIDER');
      expect(daad.isKnownScholarshipProvider).toBe(true);
      expect(daad.baseCredibilityScore).toBe(50);

      const chevening = evaluateDomainCredibility('chevening.org');
      expect(chevening.category).toBe('VERIFIED_PROVIDER');
      expect(chevening.isKnownScholarshipProvider).toBe(true);

      const rhodes = evaluateDomainCredibility('rhodeshouse.ox.ac.uk');
      expect(rhodes.category).toBe('VERIFIED_PROVIDER');
    });

    it('marks generic commercial or unverified domains as GENERAL', () => {
      const generic = evaluateDomainCredibility('free-scholarships-worldwide.com');
      expect(generic.category).toBe('GENERAL');
      expect(generic.baseCredibilityScore).toBe(10);
    });
  });

  describe('ScholarshipVerificationService Pipeline', () => {
    it('verifies legitimate university scholarship with VERIFIED status and high score', async () => {
      // Create pending scholarship in database
      const scholarship = await mockPrisma.scholarship.create({
        data: {
          title: 'Clarendon Fund Scholarship 2026',
          providerName: 'University of Oxford',
          websiteUrl: 'https://ox.ac.uk/clarendon',
          applicationUrl: 'https://ox.ac.uk/clarendon',
          verificationStatus: 'PENDING',
          verificationSummary: 'Full tuition and living grant funded by Oxford University Press.',
          sources: {
            create: {
              sourceUrl: 'https://ox.ac.uk/clarendon',
              sourceDomain: 'ox.ac.uk',
              institutionMatch: false,
              scamFlagsDetected: [],
            },
          },
        },
      });

      // AI response for verified scholarship
      const verifiedOutput: ScholarshipVerificationOutput = {
        status: 'VERIFIED',
        confidenceScore: 95,
        institutionMatch: true,
        scamFlags: [],
        summary:
          'Official University of Oxford Clarendon Scholarship. Fully corroborated on primary ox.ac.uk academic domain.',
        evidenceNotes:
          'No fees required. Clear academic eligibility criteria. Validated against official Oxford academic registry.',
        detectedDeadline: '2026-12-15',
        detectedFundingType: 'FULL',
      };
      mockAiProvider.setMockJson(JSON.stringify(verifiedOutput));

      const aiService = new AIService({}, mockAiProvider);
      const auditService = new AIAuditService(mockPrisma, aiService);
      const service = new ScholarshipVerificationService(mockPrisma, auditService, new MockVerificationFetcher());

      const result = await service.verifyScholarship(scholarship.id);

      expect(result.status).toBe('VERIFIED');
      expect(result.confidenceScore).toBe(95);
      expect(result.institutionMatch).toBe(true);
      expect(result.scamFlags).toEqual([]);
      expect(result.isEligibleForAutoFill).toBe(true);

      // Verify updated database state
      const updated = await mockPrisma.scholarship.findUnique({ where: { id: scholarship.id }, include: { sources: true } });
      expect(updated?.verificationStatus).toBe('VERIFIED');
      expect(updated?.verificationScore).toBe(95);
      // This fixture promises full tuition, not full funding.
      expect(updated?.fundingType).toBeUndefined();
      // The page gives a month and day only, and the model proposed a different date.
      expect(updated?.deadline).toBeUndefined();

      const source = updated?.sources[0];
      if (!source) throw new Error('Expected verification evidence');
      expect(source.institutionMatch).toBe(true);
      expect(source.scamFlagsDetected).toEqual([]);
    });

    it('identifies scam scholarship demanding upfront fee and enforces SUSPICIOUS + blocking auto-fill', async () => {
      const scamScholarship = await mockPrisma.scholarship.create({
        data: {
          title: 'International Student Merit Award',
          providerName: 'Global Foundation LLC',
          websiteUrl: 'https://global-scholarship-awards.net/apply',
          applicationUrl: 'https://global-scholarship-awards.net/apply',
          verificationStatus: 'PENDING',
          verificationSummary:
            'Guaranteed $25,000 scholarship. Please pay a non-refundable $75 application fee via Western Union or crypto to unlock your grant.',
          sources: {
            create: {
              sourceUrl: 'https://global-scholarship-awards.net/apply',
              sourceDomain: 'global-scholarship-awards.net',
              institutionMatch: false,
              scamFlagsDetected: [],
            },
          },
        },
      });

      const scamOutput: ScholarshipVerificationOutput = {
        status: 'SUSPICIOUS',
        confidenceScore: 12,
        institutionMatch: false,
        scamFlags: ['FEE_REQUIRED', 'UNREALISTIC_GUARANTEE'],
        summary: 'FRAUD ALERT: Demands $75 upfront application fee and promises guaranteed awards.',
        evidenceNotes: 'Legitimate scholarships never charge application fees to disburse awards.',
      };
      mockAiProvider.setMockJson(JSON.stringify(scamOutput));

      const aiService = new AIService({}, mockAiProvider);
      const auditService = new AIAuditService(mockPrisma, aiService);
      const service = new ScholarshipVerificationService(mockPrisma, auditService, new MockVerificationFetcher());

      const result = await service.verifyScholarship(scamScholarship.id);

      expect(result.status).toBe('SUSPICIOUS');
      expect(result.confidenceScore).toBeLessThanOrEqual(30);
      expect(result.scamFlags).toContain('FEE_REQUIRED');

      // MANDATORY SUBMISSION / AUTO-FILL SAFETY RULE:
      // Form filling must be STRICTLY PREVENTED for suspicious scholarships!
      expect(result.isEligibleForAutoFill).toBe(false);

      const updated = await mockPrisma.scholarship.findUnique({ where: { id: scamScholarship.id }, include: { sources: true } });
      expect(updated?.verificationStatus).toBe('SUSPICIOUS');
      expect(updated?.verificationScore).toBeLessThanOrEqual(30);

      const source = updated?.sources[0];
      if (!source) throw new Error('Expected verification evidence');
      expect(source.scamFlagsDetected).toContain('FEE_REQUIRED');
    });

    it('classifies third-party directory without clear proof as UNCERTAIN', async () => {
      const uncertainScholarship = await mockPrisma.scholarship.create({
        data: {
          title: 'Community Leadership Bursary',
          providerName: 'Regional Youth Club',
          websiteUrl: 'https://local-leadership-blog.org/bursary',
          applicationUrl: 'https://local-leadership-blog.org/bursary',
          verificationStatus: 'PENDING',
          verificationSummary: 'Small regional bursary mentioned on community blog.',
          sources: {
            create: {
              sourceUrl: 'https://local-leadership-blog.org/bursary',
              sourceDomain: 'local-leadership-blog.org',
              institutionMatch: false,
              scamFlagsDetected: [],
            },
          },
        },
      });

      const uncertainOutput: ScholarshipVerificationOutput = {
        status: 'UNCERTAIN',
        confidenceScore: 55,
        institutionMatch: false,
        scamFlags: [],
        summary:
          'Informational listing on third-party blog. No scam detected, but institutional affiliation could not be verified.',
        evidenceNotes: 'Applicant should independently cross-verify with host organization.',
      };
      mockAiProvider.setMockJson(JSON.stringify(uncertainOutput));

      const aiService = new AIService({}, mockAiProvider);
      const auditService = new AIAuditService(mockPrisma, aiService);
      const service = new ScholarshipVerificationService(mockPrisma, auditService, new MockVerificationFetcher());

      const result = await service.verifyScholarship(uncertainScholarship.id);

      expect(result.status).toBe('UNCERTAIN');
      expect(result.confidenceScore).toBe(55);
      expect(result.isEligibleForAutoFill).toBe(true); // allowed with caution
    });
  });

  describe('HTTP Endpoints (POST /api/v1/scholarships/:id/verify)', () => {
    it('returns 401 Unauthorized without JWT token', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/scholarships/${randomUUID()}/verify`,
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns 404 for unknown scholarship UUID', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/scholarships/${randomUUID()}/verify`,
        headers: {
          authorization: `Bearer ${testUserToken}`,
        },
      });
      expect(res.statusCode).toBe(404);
    });

    it('returns 200 OK with full verification report and updates database', async () => {
      // Ingest scholarship first
      const ingestRes = await app.inject({
        method: 'POST',
        url: '/api/v1/scholarships/analyze',
        headers: {
          authorization: `Bearer ${testUserToken}`,
        },
        payload: {
          url: 'https://daad.de/en/study-and-research-in-germany/scholarships',
          title: 'DAAD Helmut-Schmidt-Programme',
          providerName: 'DAAD',
        },
      });

      const scholarshipId = JSON.parse(ingestRes.body).data.scholarship.id;

      const verifyOutput: ScholarshipVerificationOutput = {
        status: 'VERIFIED',
        confidenceScore: 98,
        institutionMatch: true,
        scamFlags: [],
        summary: 'Fully verified DAAD national scholarship on verified government portal.',
        evidenceNotes: 'German Academic Exchange Service official funding database.',
        detectedDeadline: '2026-10-31',
        detectedFundingType: 'FULL',
      };
      mockAiProvider.setMockJson(JSON.stringify(verifyOutput));

      const verifyRes = await app.inject({
        method: 'POST',
        url: `/api/v1/scholarships/${scholarshipId}/verify`,
        headers: {
          authorization: `Bearer ${testUserToken}`,
        },
      });

      expect(verifyRes.statusCode).toBe(200);
      const body = JSON.parse(verifyRes.body);
      expect(body.success).toBe(true);
      expect(body.data.status).toBe('VERIFIED');
      expect(body.data.confidenceScore).toBe(98);
      expect(body.data.institutionMatch).toBe(true);
      expect(body.data.isEligibleForAutoFill).toBe(true);
      expect(body.data.aiMetrics).toBeDefined();
      expect(body.data.aiMetrics.model).toBe('gemini-1.5-flash');
    });
  });

  describe('POST /api/v1/scholarships/check-public (Unauthenticated Link Check)', () => {
    it('verifies a recognized .edu link publicly without Authorization header', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/scholarships/check-public',
        payload: {
          url: 'https://fellowships.stanford.edu/apply',
        },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.data.status).toBe('VERIFIED');
      expect(body.data.confidenceScore).toBeGreaterThanOrEqual(80);
      expect(body.data.canApply).toBe(true);
      expect(body.data.requiresLoginToApply).toBe(true);
    });

    it('flags a page with upfront fee text as SUSPICIOUS and blocks applying', async () => {
      const prevFetcher = app.scholarshipFetcherService;
      app.scholarshipFetcherService = new (class extends ScholarshipFetcherService {
        async fetchSafeContent(targetUrl: string): Promise<FetchedWebContent> {
          return {
            html: '<html><body>Pay an application fee via wire transfer</body></html>',
            cleanText: 'Submit your $50 processing fee via Western Union to claim award.',
            title: 'Fast Scholarship Award',
            finalUrl: targetUrl,
            statusCode: 200,
            contentLengthBytes: 120,
          };
        }
      })();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/scholarships/check-public',
        payload: {
          url: 'https://instant-award-portal.org/pay',
        },
      });

      app.scholarshipFetcherService = prevFetcher;

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.status).toBe('SUSPICIOUS');
      expect(body.data.scamFlags).toContain('FEE_REQUIRED');
      expect(body.data.canApply).toBe(false);
    });

    it('blocks localhost SSRF targets cleanly on the public endpoint', async () => {
      const prevFetcher = app.scholarshipFetcherService;
      app.scholarshipFetcherService = new ScholarshipFetcherService();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/scholarships/check-public',
        payload: {
          url: 'http://127.0.0.1:3001/api/v1/admin/metrics',
        },
      });

      app.scholarshipFetcherService = prevFetcher;
      expect(res.statusCode).toBe(400);
    });
  });
});
