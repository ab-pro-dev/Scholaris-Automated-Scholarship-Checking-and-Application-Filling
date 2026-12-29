/**
 * PII Anonymization & Sanitization Utility for Scholaris
 * Ensures sensitive student data (Gov IDs, Passports, SSNs, Phones, Financials, Emails)
 * is masked before dispatching prompts to external LLMs (Gemini / OpenRouter).
 */

export interface AnonymizeOptions {
  /**
   * Additional exact strings to mask, e.g. student's real name or custom IDs
   */
  customReplacements?: Record<string, string>;
  /**
   * Preserve email domains (e.g. university .edu domains for eligibility check)
   */
  preserveEmailDomain?: boolean;
}

export interface AnonymizationResult {
  anonymizedText: string;
  mapping: Record<string, string>; // placeholder -> original
  restore: (text: string) => string;
}

// Regex patterns for sensitive PII
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const SSN_REGEX = /\b\d{3}-\d{2}-\d{4}\b/g;
const CREDIT_CARD_REGEX = /\b(?:\d{4}[-\s]?){3}\d{4}\b/g;
// Standard international / domestic phone format (e.g., +1-555-123-4567, (555) 123-4567, +251 91 234 5678)
const PHONE_REGEX = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g;
// Passport format: 1-2 uppercase letters followed by 6-9 digits
const PASSPORT_REGEX = /\b[A-Z]{1,2}\d{6,9}\b/gi;
const SECRET = /\b(?:password|passcode|passwd|pin|otp|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|bank account(?: number)?|account number|iban|routing number|card number|cvv|national id|passport(?: number)?)\b["']?\s*(?:[:=]|\bis\b)\s*(?:"[^"\n]*"|'[^'\n]*'|[^\n,;]+)/gi;

/** One map for the complete request, never shared between students. */
export function createPromptMasker(inputs: string[], options: AnonymizeOptions = {}) {
  const mapping: Record<string, string> = Object.create(null);
  const reserved = new Set(inputs.flatMap(input => input.match(/\[[\w-]+\]/g) ?? []));
  const known = new Map<string, string>();
  let counter = 1;
  const mask = (text: string) => {
    // Never put credentials or private URL components in the reversible map.
    let anonymizedText = text
      .replace(/https?:\/\/[^\s<>"']+/gi, value => {
        try { return new URL(value).origin; } catch { return '[PRIVATE_URL]'; }
      })
      .replace(/\bBearer\s+[\w.~+/-]+=*/gi, '[SECRET]')
      .replace(SECRET, '[SECRET]');

    function replaceAndTrack(original: string, prefix: string, preferred?: string): string {
      const existing = known.get(original);
      if (existing) return existing;
      let placeholder = preferred;
      while (!placeholder || reserved.has(placeholder) || Object.hasOwn(mapping, placeholder)) {
        placeholder = `[${prefix}_${counter++}]`;
      }
      mapping[placeholder] = original;
      known.set(original, placeholder);
      return placeholder;
    }

    anonymizedText = anonymizedText
      .replace(SSN_REGEX, value => replaceAndTrack(value, 'GOV_ID'))
      .replace(CREDIT_CARD_REGEX, value => replaceAndTrack(value, 'FINANCIAL_ACCOUNT'))
      .replace(PASSPORT_REGEX, value => replaceAndTrack(value, 'PASSPORT_NO'))
      .replace(EMAIL_REGEX, value => {
        if (!options.preserveEmailDomain) return replaceAndTrack(value, 'EMAIL');
        const [name, domain] = value.split('@');
        return replaceAndTrack(name, 'USER_EMAIL') + '@' + domain;
      })
      .replace(PHONE_REGEX, value => replaceAndTrack(value, 'PHONE'));

    for (const [original, placeholder] of Object.entries(options.customReplacements ?? {})
      .sort(([a], [b]) => b.length - a.length)) {
      if (original.length < 2) continue;
      const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'giu');
      anonymizedText = anonymizedText.replace(pattern, value => replaceAndTrack(value, 'PRIVATE', placeholder));
    }
    return anonymizedText;
  };
  return { mask, mapping, restore: (text: string) => deAnonymizePII(text, mapping) };
}

export function anonymizePII(text: string, options: AnonymizeOptions = {}): AnonymizationResult {
  const { mask, mapping, restore } = createPromptMasker([text], options);
  return { anonymizedText: mask(text), mapping, restore };
}

/** Replace only once: original values may themselves contain placeholder text or dollar signs. */
export function deAnonymizePII(text: string, mapping: Record<string, string>): string {
  return text.replace(/\[[\w-]+\]/g, token => mapping[token] ?? token);
}
