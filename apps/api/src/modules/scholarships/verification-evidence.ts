import { AppError } from '@scholaris/shared';
import type { FetchedWebContent, ScholarshipFetcherService } from './scholarship-fetcher.service.js';
import { SSRFProtectionError } from './ssrf-validator.js';

const unreadable = 'Scholaris could not read the scholarship page. Check the current listing with the sponsor.';
const blockedPage = /\b(?:access denied|page not found|forbidden|captcha|login required|authentication required|sign in required|please (?:log|sign) in|enable (?:cookies|javascript)|verify (?:that )?you are human|checking your browser|just a moment|(?:sign|log) in to (?:continue|view|access)|temporarily unavailable|service unavailable)\b/i;

// A navigation menu headed "Scholarships / Eligibility / Deadlines" is insufficient.
const award = /\b(?:scholarships?|fellowships?|bursar(?:y|ies)|grants?|financial aid)\b/i;
const details = [
  /\b(?:full|partial|covers?|paid|annual|monthly)\s+(?:tuition|stipend|funding)\b/i,
  /\b(?:eligible (?:students|applicants|candidates|for)|open to|applicants must|students must|eligibility (?:includes|requires))\b/i,
  /\b(?:deadline|apply by|applications? (?:close|open)|stipend|tuition|award amount)\b.{0,35}\d/i,
];

export async function inspectScholarshipPage(url: string, fetcher: ScholarshipFetcherService) {
  let page: FetchedWebContent | null = null;
  let limitation: string | null = null;
  try {
    page = await fetcher.fetchSafeContent(url);
  } catch (error) {
    if (error instanceof SSRFProtectionError) throw error;
    limitation = error instanceof AppError && error.statusCode === 404
      ? 'The scholarship page was not found (HTTP 404). Ask the sponsor for the current link.'
      : unreadable;
  }

  const target = new URL(page?.finalUrl || url);
  const text = page?.cleanText.trim() || '';
  const readable = !!page && page.statusCode === 200 && !!text && text !== page.title.trim() &&
    !blockedPage.test(`${page.title} ${text}`);
  if (!readable) {
    limitation ??= unreadable;
  } else if (!award.test(text) || !details.some(pattern => pattern.test(text))) {
    limitation = 'The page lacks enough scholarship details to verify this opportunity. Look for eligibility, funding or deadline information.';
  }
  return { page, target, readable, limitation };
}
