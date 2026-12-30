import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { AIService, BaseAIProvider, type RawAIResponse } from '@scholaris/ai';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { ScholarshipFetcherService } from '../src/modules/scholarships/scholarship-fetcher.service.js';
import { ScholarshipVerificationService } from '../src/modules/scholarships/scholarship-verification.service.js';
import { buildApp } from '../src/app.js';
import { env } from '../src/config/env.js';

// Only run from the disposable PostgreSQL rehearsal.
it.runIf(process.env.DEADLINE_READ_INTEGRATION === '1')(
  'preserves deadline precision across API reads and repeat verification', async () => {
    const url = new URL(env.DATABASE_URL);
    expect(env.NODE_ENV).toBe('test');
    expect(url.hostname).toBe('127.0.0.1');
    expect(['/fresh', '/upgrade']).toContain(url.pathname);
    expect(Boolean(process.env.POSTGRES_PASSWORD && url.password === process.env.POSTGRES_PASSWORD)).toBe(true);
    const app = await buildApp();
    try {
      const user = await app.prisma.user.create({ data: { email: randomUUID() + '@example.test' } });
      const token = app.jwt.sign({ sub: user.id, email: user.email, role: user.role });
      const get = async (path: string) => {
        const response = await app.inject({
          method: 'GET', url: '/api/v1/' + path, headers: { authorization: 'Bearer ' + token },
        });
        expect(response.statusCode).toBe(200);
        return response.json().data;
      };
      for (const deadlinePrecision of ['DATE_ONLY', 'EXACT', null] as const) {
        const deadline = new Date('2027-03-19T00:00:00Z');
        const scholarship = await app.prisma.scholarship.create({ data: {
          title: 'Precision Scholarship', providerName: 'Fixture', websiteUrl: 'https://example.edu/' + randomUUID(),
          deadline, deadlinePrecision,
        } });
        const application = await app.prisma.application.create({
          data: { userId: user.id, scholarshipId: scholarship.id },
        });
        const expected = { id: scholarship.id, deadline: deadline.toISOString(), deadlinePrecision };
        expect(await get('scholarships')).toContainEqual(expect.objectContaining(expected));
        expect(await get('scholarships/' + scholarship.id)).toMatchObject(expected);
        expect(await get('applications')).toContainEqual(expect.objectContaining({
          id: application.id, scholarship: expect.objectContaining(expected),
        }));
        expect((await get('applications/' + application.id + '/review')).scholarship).toMatchObject(expected);
      }
      const title = 'Merit Scholarship';
      const websiteUrl = 'https://awards.example.edu/merit';
      const { id } = await app.prisma.scholarship.create({ data: {
        title, websiteUrl, providerName: 'Merit University',
      } });
      let candidate = '2096-06-15';
      class DeadlineProvider extends BaseAIProvider {
        readonly name = 'GEMINI';
        readonly defaultModel = 'fixture';
        isAvailable() { return true; }
        async generate(): Promise<RawAIResponse> {
          return {
            rawText: JSON.stringify({
              status: 'VERIFIED', confidenceScore: 95, institutionMatch: true, scamFlags: [],
              summary: 'Apply by ' + candidate, evidenceNotes: 'Deadline: ' + candidate,
              detectedDeadline: candidate,
            }),
            provider: this.name, model: this.defaultModel,
            promptTokens: 10, completionTokens: 10, totalTokens: 20,
          };
        }
      }
      const fetcher = new ScholarshipFetcherService();
      const audit = new AIAuditService(app.prisma, new AIService({}, new DeadlineProvider()));
      const verifier = new ScholarshipVerificationService(app.prisma, audit, fetcher);
      const fetchPage = vi.spyOn(fetcher, 'fetchSafeContent');
      const read = () => app.prisma.scholarship.findUniqueOrThrow({ where: { id } });
      const verify = async (cutoff: string, duringFetch?: () => Promise<unknown>) => {
        fetchPage.mockImplementationOnce(async () => {
          await duringFetch?.();
          const cleanText = 'Merit University invites enrolled undergraduate students to apply for the Merit Scholarship. Submit an academic transcript and a personal statement through the university portal. Merit Scholarship applications close ' + cutoff + '.';
          return { title, cleanText, html: cleanText, finalUrl: websiteUrl, statusCode: 200, contentLengthBytes: cleanText.length };
        });
        await verifier.verifyScholarship(id);
        return read();
      };
      const deadline = new Date('2096-06-15T00:00:00Z');
      expect(await verify('15 June 2096')).toMatchObject({ deadline, deadlinePrecision: 'DATE_ONLY' });
      const exact = { deadline, deadlinePrecision: 'EXACT' };
      expect(await verify('15 June 2096 at 12 am GMT')).toMatchObject({
        ...exact, verificationSummary: expect.stringContaining('00:00 UTC'),
      });
      expect(await verify('15 June 2096')).toMatchObject(exact);
      expect(await verify('15 June 2096 at 1 pm CST')).toMatchObject(exact);
      candidate = '2096-06-16';
      const next = { deadline: new Date('2096-06-16T00:00:00Z'), deadlinePrecision: 'DATE_ONLY' };
      expect(await verify('16 June 2096')).toMatchObject(next);
      await expect(verify('16 June 2096 at 1 pm GMT', () =>
        app.prisma.scholarship.update({ where: { id }, data: { deadlinePrecision: 'EXACT' } })
      )).rejects.toMatchObject({ statusCode: 409 });
      expect(await read()).toMatchObject({ ...next, deadlinePrecision: 'EXACT' });
    } finally {
      await app.close();
    }
  }, 20_000,
);
