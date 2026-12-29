import { anonymizePII } from '@scholaris/ai';
import { AppError } from '@scholaris/shared';
import type { FetchedWebContent, ScholarshipFetcherService } from './scholarship-fetcher.service.js';
import { SSRFProtectionError } from './ssrf-validator.js';

const unreadable = 'Scholaris could not read the scholarship page. Check the current listing with the sponsor.';
const blockedPage = /\b(?:access denied|page not found|forbidden|captcha|login required|authentication required|sign in required|please (?:log|sign) in|enable (?:cookies|javascript)|verify (?:that )?you are human|checking your browser|just a moment|(?:sign|log) in to (?:continue|view|access)|temporarily unavailable|service unavailable)\b/i;

const award = /\b(?:scholarships?|fellowships?|bursar(?:y|ies)|grants?|financial aid)\b/gi;

// These signals select context for the model. They never determine the verdict.
const evidenceTopics = [
  /\b(?:send money|payment|processing fee|application fee|password|bank account|wallet|wire transfer|guaranteed|gift card|bitcoin)\b/gi,
  /\b(?:fully[ -]funded|(?:full|partial)[ -]tuition|stipend|course fees|tuition fees|award amount|living allowance)\b/gi,
  /\b(?:applicants must|students must|eligible for|open to|if you are|citizens? of|eligibility requires)\b/gi,
  /\b(?:deadline|apply by|applications? (?:close|open)|closing date)\b[^.!?]{0,40}\d/gi,
  award,
];

const excerptLimit = 3500;
const gap = '\n[…]\n';
type Passage = { start: number; end: number };

function mergePassages(passages: Passage[]): Passage[] {
  const merged: Passage[] = [];
  for (const passage of passages.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && passage.start <= last.end) last.end = Math.max(last.end, passage.end);
    else merged.push({ ...passage });
  }
  return merged;
}

export function selectVerificationEvidence(source: string): string {
  // Mask before cutting passages: a boundary could otherwise separate a
  // secret from its "Bearer" prefix. The AI service still masks the full prompt.
  const { anonymizedText: text } = anonymizePII(source);
  if (text.length <= excerptLimit) return text;
  const topics = new Set(evidenceTopics.map(pattern => text.matchAll(pattern)));
  let selected: Passage[] = [];
  let remaining = excerptLimit;
  // Take one new passage per topic each round so repeated links cannot
  // consume the budget before later eligibility or deadline details.
  while (topics.size) {
    for (const topic of topics) {
      for (;;) {
        const match = topic.next().value;
        if (!match) {
          topics.delete(topic);
          break;
        }
        if (selected.some(p => match.index >= p.start && match.index + match[0].length <= p.end)) continue;
        // Trim inward to whitespace to avoid sending fragments of contact details.
        const left = Math.max(0, match.index - 160);
        const right = Math.min(text.length, match.index + match[0].length + 240);
        const start = left === 0 ? 0 : text.indexOf(' ', left) + 1;
        const end = right === text.length ? right : text.lastIndexOf(' ', right);
        if (start < left || start > match.index || end < match.index + match[0].length) continue;
        const candidate = mergePassages([...selected, { start, end }]);
        const size = candidate.reduce((n, p) => n + p.end - p.start, (candidate.length - 1) * gap.length);
        if (size <= excerptLimit) {
          selected = candidate;
          remaining = excerptLimit - size;
        }
        break;
      }
    }
  }
  if (!selected.length) return text.slice(0, excerptLimit);
  const prefixEnd = text.lastIndexOf(' ', remaining - gap.length);
  if (prefixEnd > 0) selected = mergePassages([{ start: 0, end: prefixEnd }, ...selected]);
  return selected.map(p => text.slice(p.start, p.end)).join(gap);
}
const details = [
  /\b(?:full|partial|covers?|paid|annual|monthly)[\s-]+(?:tuition|stipend|funding)\b/i,
  /\b(?:eligible (?:students|applicants|candidates|for)|open to|applicants must|students must|eligibility (?:includes|requires))\b/i,
  /\b(?:deadline|apply by|applications? (?:close|open)|stipend|award amount)\b.{0,35}\d/i,
];

// Preserve heading/detail pairs, but don't join navigation labels to a
// different subject. A tuition year by itself isn't evidence of funding.
const continuation = /^(?:(?:this|the) award\b|applicants must\b|eligible (?:students|applicants|candidates)\b|eligibility\b|open to\b|apply by\b|applications? (?:close|open|deadline)\b|deadline\b|award amount\b|(?:full|partial)[ -]tuition\b)/i;

// Match a concrete applicant condition, not merely a link or sign-in instruction.
const applicantCondition = /^if you (?:are:?\s+(?:(?:an? )?(?:citizen|national|resident|student|graduate|undergraduate|postgraduate)|enrolled|studying)|(?:have|hold) (?:an? )?(?:(?:bachelor's|master's|doctoral) )?degree)\b/i;
const directApplication = /^you (?:can|may) apply (?:for (?:this|the) (?:award|programme) )?/i;

function hasConditionalEligibility(before: string, after: string, next?: string): boolean {
  // "You can apply for a [named] scholarship if you are ..."
  if (/\byou (?:can|may) apply for (?:[\w’'-]+ ){0,7}$/i.test(before) &&
      applicantCondition.test(after.trimStart())) return true;

  // "Merit scholarship. You can apply if ..." Keep the heading adjacent.
  const tail = after.replace(/^[\s:–—-]+/, '');
  const clause = tail || next || '';
  const application = clause.match(directApplication);
  return !!application && applicantCondition.test(clause.slice(application[0].length));
}

function hasAwardDetails(text: string): boolean {
  const sections = text.split(/[|•]|\s+\/\s+|[.!?]\s+/).map(part => part.trim());
  for (const [index, section] of sections.entries()) {
    for (const match of section.matchAll(award)) {
      // Bound the context even when HTML extraction flattens multiple blocks.
      const end = match.index + match[0].length;
      const nearby = section.slice(Math.max(0, match.index - 100), end + 160);
      if (details.some(pattern => pattern.test(nearby))) return true;

      const next = sections[index + 1];
      if (hasConditionalEligibility(section.slice(Math.max(0, match.index - 100), match.index),
          section.slice(end), next)) return true;
      if (section.length - end <= 100 && next && continuation.test(next) &&
          details.some(pattern => pattern.test(next.slice(0, 160)))) return true;
    }
  }
  return false;
}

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
  } else if (!hasAwardDetails(page?.evidenceText ?? text)) {
    limitation = 'The page lacks enough scholarship details to verify this opportunity. Look for eligibility, funding or deadline information.';
  }
  return { page, target, readable, limitation };
}
