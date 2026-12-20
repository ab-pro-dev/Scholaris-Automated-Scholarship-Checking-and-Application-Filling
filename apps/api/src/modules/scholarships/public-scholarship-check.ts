import { AIService } from '@scholaris/ai';
import { evaluateDomainCredibility, DomainCredibilityResult } from './domain-verifier.js';
import { ScholarshipFetcherService, FetchedWebContent } from './scholarship-fetcher.service.js';
import { scanHeuristicRedFlags } from './scholarship-verification.service.js';
import { SSRFProtectionError } from './ssrf-validator.js';

export type PublicVerificationVerdict = 'VERIFIED' | 'UNCERTAIN' | 'SUSPICIOUS';

export interface PublicScholarshipCheckResult {
  url: string;
  domain: string;
  title: string;
  status: PublicVerificationVerdict;
  confidenceScore: number;
  domainCategory: DomainCredibilityResult['category'];
  domainNotes: string;
  scamFlags: string[];
  checks: {
    https: boolean;
    ssrfSafe: true;
    pageFetched: boolean;
    aiAnalyzed: boolean;
  };
  summary: string;
  canApply: boolean;
  requiresLoginToApply: true;
}

interface PublicAIVerdict {
  verdict: 'VERIFIED' | 'UNCERTAIN' | 'SUSPICIOUS';
  summary: string;
  scamSignals?: string[];
}

/**
 * Evaluates a public scholarship URL without requiring authentication or writing to DB.
 * Uses SSRF-protected fetching, domain registry checks, and heuristic scam detection.
 */
export async function checkPublicScholarshipUrl(
  rawUrl: string,
  fetcher: ScholarshipFetcherService = new ScholarshipFetcherService({
    timeoutMs: 4500,
    maxRedirects: 2,
  }),
  aiService?: AIService
): Promise<PublicScholarshipCheckResult> {
  let parsedInput: URL;
  try {
    parsedInput = new URL(rawUrl);
  } catch {
    throw new SSRFProtectionError('Invalid URL format', 'INVALID_URL');
  }

  if (parsedInput.protocol !== 'http:' && parsedInput.protocol !== 'https:') {
    throw new SSRFProtectionError(
      `Unsupported protocol '${parsedInput.protocol}'. Only HTTP and HTTPS are allowed.`,
      'BLOCKED_PROTOCOL'
    );
  }

  let fetched: FetchedWebContent | null = null;
  let fetchFailureReason: string | null = null;

  try {
    fetched = await fetcher.fetchSafeContent(rawUrl);
  } catch (err: unknown) {
    if (err instanceof SSRFProtectionError) {
      throw err;
    }
    fetchFailureReason =
      err instanceof Error ? err.message : 'Target site refused automated inspection';
  }

  const finalUrl = fetched?.finalUrl || parsedInput.toString();
  const parsedFinal = new URL(finalUrl);
  const domain = parsedFinal.hostname.toLowerCase();
  const isHttps = parsedFinal.protocol === 'https:';
  const domainCredibility = evaluateDomainCredibility(domain);

  const pageTitle = fetched?.title?.trim() || `Scholarship page at ${domain}`;
  const contentText = fetched
    ? `${fetched.title} ${fetched.metaDescription || ''} ${fetched.cleanText}`
    : '';
  const scamFlags = fetched ? scanHeuristicRedFlags(contentText, domain) : [];

  const hasSevereFlag =
    scamFlags.includes('FEE_REQUIRED') || scamFlags.includes('CREDENTIAL_OR_BANKING_REQUEST');

  let status: PublicVerificationVerdict;
  let confidenceScore: number;
  let summary: string;

  if (hasSevereFlag) {
    status = 'SUSPICIOUS';
    confidenceScore = Math.min(22, Math.max(8, domainCredibility.baseCredibilityScore - 10));
    summary =
      'Blocked warning signs detected: upfront fee or credential phrasing appeared on the page. Do not share sensitive documents or payments.';
  } else if (scamFlags.length > 0) {
    status = domainCredibility.category === 'GENERAL' ? 'SUSPICIOUS' : 'UNCERTAIN';
    confidenceScore = domainCredibility.category === 'GENERAL' ? 28 : 48;
    summary =
      'Potentially unsafe signals (such as unofficial email contact or guarantee claims) detected. Verify directly with the sponsoring institution.';
  } else if (domainCredibility.baseCredibilityScore >= 45) {
    status = 'VERIFIED';
    if (fetched) {
      confidenceScore = isHttps ? 94 : 76;
      summary = `${domainCredibility.notes}. Zero fee traps or credential-theft indicators found in the scanned page.`;
    } else {
      confidenceScore = isHttps ? 74 : 62;
      summary = `${domainCredibility.notes}, though the live page did not allow automated reading (${fetchFailureReason}).`;
    }
  } else {
    status = 'UNCERTAIN';
    confidenceScore = fetched ? (isHttps ? 58 : 42) : 38;
    summary = fetched
      ? 'No scam payment patterns found, but the domain is outside official academic/government registries. Review sponsor proof before applying.'
      : `External host is not in verified academic/government registries and blocked preview scanning (${fetchFailureReason}).`;
  }

  let aiAnalyzed = false;

  if (fetched && aiService && !hasSevereFlag) {
    try {
      const snippet = fetched.cleanText.slice(0, 3500);
      const aiPrompt = `Evaluate whether this scholarship / application portal is legitimate or a scam.
URL: ${finalUrl}
Domain: ${domain} (${domainCredibility.category}: ${domainCredibility.notes})
Page Title: ${pageTitle}
Page Text Snippet:
${snippet}

Return strictly valid JSON:
{
  "verdict": "VERIFIED" | "UNCERTAIN" | "SUSPICIOUS",
  "summary": "1-2 concise sentences explaining authenticity or risk.",
  "scamSignals": ["optional short flag strings if suspicious"]
}`;

      const aiResult = await aiService.generateText({
        taskType: 'VERIFICATION',
        prompt: aiPrompt,
        systemPrompt:
          'You are a strict scholarship fraud analyst. Flag upfront fees, crypto/wire payment demands, or credential phishing as SUSPICIOUS. Treat accredited universities (.edu, .ac.*, .edu.*) and official government portals as VERIFIED when page content matches.',
        temperature: 0.1,
        maxTokens: 300,
      });

      const rawText = aiResult.data || '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsedAi = (jsonMatch ? JSON.parse(jsonMatch[0]) : null) as PublicAIVerdict | null;
      const aiVerdict = parsedAi?.verdict;
      if (aiVerdict === 'VERIFIED' || aiVerdict === 'UNCERTAIN' || aiVerdict === 'SUSPICIOUS') {
        aiAnalyzed = true;
        if (aiVerdict === 'SUSPICIOUS') {
          status = 'SUSPICIOUS';
          confidenceScore = 20;
        } else if (aiVerdict === 'VERIFIED' && scamFlags.length === 0) {
          status = 'VERIFIED';
          confidenceScore = isHttps ? 92 : 76;
        } else if (aiVerdict === 'UNCERTAIN' && status !== 'SUSPICIOUS') {
          status = 'UNCERTAIN';
          confidenceScore = 55;
        }
        if (parsedAi?.summary?.trim()) {
          summary = parsedAi.summary.trim();
        }
        if (Array.isArray(parsedAi?.scamSignals)) {
          for (const sig of parsedAi.scamSignals) {
            if (typeof sig === 'string' && sig.trim() && !scamFlags.includes(sig.trim())) {
              scamFlags.push(sig.trim());
            }
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic heuristic verdict when AI is unavailable
    }
  }

  return {
    url: finalUrl,
    domain,
    title: pageTitle.slice(0, 180),
    status,
    confidenceScore,
    domainCategory: domainCredibility.category,
    domainNotes: domainCredibility.notes,
    scamFlags,
    checks: {
      https: isHttps,
      ssrfSafe: true,
      pageFetched: Boolean(fetched),
      aiAnalyzed,
    },
    summary,
    canApply: status !== 'SUSPICIOUS',
    requiresLoginToApply: true,
  };
}
