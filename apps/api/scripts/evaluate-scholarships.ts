// Opt-in live evaluation. Uses public listings only and never connects to a database.
import { AISchemaValidationError } from '@scholaris/ai';
import type { PrismaClient } from '@scholaris/database';
import { aiService, hasAIProvider } from '../src/config/ai.js';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { checkPublicScholarshipUrl } from '../src/modules/scholarships/public-scholarship-check.js';
import { ScholarshipFetcherService } from '../src/modules/scholarships/scholarship-fetcher.service.js';
import { ScholarshipVerificationService } from '../src/modules/scholarships/scholarship-verification.service.js';

const cases = [
  ['Chevening', 'https://www.chevening.org/scholarships/', 'VERIFIED'],
  ['Rhodes Trust', 'https://www.rhodeshouse.ox.ac.uk/scholarships/the-rhodes-scholarship/', 'VERIFIED'],
  ['Gates Cambridge', 'https://www.gatescambridge.org/apply/eligibility/', 'VERIFIED'],
  ['Rhodes Trust', 'https://www.rhodeshouse.ox.ac.uk/contact-staff/rhodes-house-visitor-guide/', 'UNCERTAIN'],
] as const;

if (!process.argv.includes('--live') || !hasAIProvider) {
  throw new Error('This evaluation requires --live and a configured AI provider.');
}

let comparisons = 0;
for (const [providerName, url, expected] of cases) {
  const fetcher = new ScholarshipFetcherService({ timeoutMs: 20_000 });
  const page = await fetcher.fetchSafeContent(url).catch(() => null);
  if (!page || new URL(page.finalUrl).origin !== new URL(url).origin) {
    console.log({ url, expected, result: 'fetch failed or changed origin' });
    process.exitCode = 1;
    continue;
  }
  // All three checks must see identical text even if the listing changes.
  fetcher.fetchSafeContent = async () => page;
  const rules = await checkPublicScholarshipUrl(url, fetcher);
  const assisted = await checkPublicScholarshipUrl(url, fetcher, aiService);
  const record = { websiteUrl: url, title: page.title, providerName, sources: [] };
  const memory = {
    scholarship: { findUnique: async () => record, update: async () => ({}) },
    scholarshipSource: { create: async () => ({}) },
    aIRequest: { create: async () => ({}) },
  } as unknown as PrismaClient;
  const verifier = new ScholarshipVerificationService(memory, new AIAuditService(memory, aiService), fetcher);
  const signed = await verifier.verifyScholarship('evaluation').catch((error: unknown) => {
    process.exitCode = 1;
    return error instanceof AISchemaValidationError ? 'schema failure' : 'verification error';
  });
  const signedAI = typeof signed !== 'string' && signed.aiMetrics.model !== 'not-run';
  if (assisted.checks.aiAnalyzed && signedAI) comparisons++;
  console.log(JSON.stringify({
    url, expected, rules: rules.status, readable: rules.checks.pageFetched,
    publicStatus: assisted.status, publicAI: assisted.checks.aiAnalyzed,
    publicSummary: assisted.summary, signedAI,
    signedStatus: typeof signed === 'string' ? signed : signed.status,
    evidence: typeof signed === 'string' ? undefined : signed.evidenceNotes,
  }));
}
console.log('Pages with both AI responses validated:', comparisons);
if (!comparisons) process.exitCode = 1;
