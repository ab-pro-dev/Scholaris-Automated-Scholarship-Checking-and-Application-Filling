// Run explicitly with --live. Reviewed 2026-12-29. Recheck labels before a new cycle.
import { AISchemaValidationError, type AIExecutionOptions } from '@scholaris/ai';
import type { DeadlinePrecision, PrismaClient } from '@scholaris/database';
import { aiService, hasAIProvider } from '../src/config/ai.js';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { ScholarshipFetcherService } from '../src/modules/scholarships/scholarship-fetcher.service.js';
import {
  ScholarshipVerificationService, scholarshipVerificationOutputSchema,
} from '../src/modules/scholarships/scholarship-verification.service.js';

// null means there is no single current application deadline for the whole page.
const cases = [
  { id: 'sanctuary', providerName: 'University of Bristol', expected: '2027-03-31T00:00:00.000Z', precision: 'DATE_ONLY',
    url: 'https://www.bristol.ac.uk/students/support/finances/scholarships/sanctuary-scholarship/' },
  { id: 'think-big', providerName: 'University of Bristol', expected: '2027-03-19T13:00:00.000Z', precision: 'EXACT',
    url: 'https://www.bristol.ac.uk/students/support/finances/scholarships/think-big-scholarships/' },
  { id: 'regional', providerName: 'Gates Cambridge', expected: null,
    url: 'https://www.gatescambridge.org/apply/timeline/' },
  { id: 'rounds', providerName: 'University of Reading', expected: null,
    url: 'https://www.reading.ac.uk/ready-to-study/study/fees-and-funding/scholarships/undergraduate-scholarships' },
  { id: 'offer', providerName: 'Chevening', expected: null,
    url: 'https://www.chevening.org/scholarships/application-timeline/' },
  { id: 'extension', providerName: 'Black Hawk College', expected: null,
    url: 'https://www.bhc.edu/news/2026/05/scholarship-application-deadline-extended-to-june-5/' },
];

// Observe validated provider output before verification applies its evidence rules.
class EvaluationAudit extends AIAuditService {
  candidate: string | null = null;
  model: string | null = null;

  override async executeStructuredWithAudit<T>(options: AIExecutionOptions<T>) {
    const result = await super.executeStructuredWithAudit(options);
    this.model = result.model;
    this.candidate = scholarshipVerificationOutputSchema.parse(result.data).detectedDeadline ?? null;
    return result;
  }
}

if (!process.argv.includes('--live') || !hasAIProvider) {
  throw new Error('Pass --live with a configured AI provider to evaluate public deadlines.');
}
const ids = process.argv.slice(2).filter(arg => arg !== '--live');
if (ids.some(id => !cases.some(entry => entry.id === id))) throw new Error('Unknown deadline case');

for (const { id, url, expected, providerName, precision = null } of cases) {
  if (ids.length && !ids.includes(id)) continue;
  const fetcher = new ScholarshipFetcherService({ timeoutMs: 20_000 });
  const page = await fetcher.fetchSafeContent(url).catch(() => null);
  if (!page || new URL(page.finalUrl).origin !== new URL(url).origin) {
    console.log(JSON.stringify({ id, expected, error: 'fetch or redirect' }));
    process.exitCode = 1;
    continue;
  }
  fetcher.fetchSafeContent = async () => page;
  let saved: string | null = null;
  let savedPrecision: DeadlinePrecision | null = null;
  const memory = {
    scholarship: {
      findUnique: async () => ({ id, websiteUrl: url, title: page.title, providerName, sources: [] }),
      update: async ({ data }: { data: { deadline?: Date; deadlinePrecision?: DeadlinePrecision } }) => {
        saved = data.deadline?.toISOString() ?? null;
        savedPrecision = data.deadlinePrecision ?? null;
      },
    },
    scholarshipSource: { create: async () => ({}) },
    aIRequest: { create: async () => ({}) },
  } as unknown as PrismaClient;
  const audit = new EvaluationAudit(memory, aiService);
  try {
    const report = await new ScholarshipVerificationService(memory, audit, fetcher).verifyScholarship(id);
    const match = saved === expected && savedPrecision === precision;
    console.log(JSON.stringify({ id, expected, model: audit.model, candidate: audit.candidate,
      status: report.status, saved, savedPrecision, match }));
    if (!match) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ id, expected, error: error instanceof AISchemaValidationError
      ? 'schema failure' : 'verification failure' }));
    process.exitCode = 1;
  }
}
