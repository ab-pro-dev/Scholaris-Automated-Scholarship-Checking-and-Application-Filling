const descriptions = {
  FULL: 'The sponsor describes this award as fully funded.',
  PARTIAL: 'The sponsor describes this award as partially funded.',
  TUITION_ONLY: 'The sponsor specifies tuition-only support.',
  STIPEND_ONLY: 'The sponsor specifies stipend-only support.',
};
type SupportedFunding = keyof typeof descriptions;

// Require a direct statement about the named award. A tuition benefit by
// itself establishes neither full funding nor tuition-only coverage.
const statements: Record<SupportedFunding, RegExp> = {
  FULL: /^(?:is|are) (?:a )?fully[ -]funded\b|^(?:offers?|provides?) full funding\b/i,
  PARTIAL: /^(?:is|are) (?:a )?partially[ -]funded\b|^(?:offers?|provides?) partial funding\b/i,
  TUITION_ONLY: /^(?:covers?|pays for|provides?) (?:only tuition|tuition(?: fees)? only)\b/i,
  STIPEND_ONLY: /^(?:offers?|provides?) (?:only a stipend|a stipend only)\b/i,
};

export function awardName(title: string): string | undefined {
  const [heading, sponsor] = title.toLowerCase().split(/\s*[|–—]\s*/);
  const name = heading.trim().replace(/^the /, '').replace(/\s+\d{4}$/, '');
  if (/^(?:scholarships?|fellowships?|grants?|bursaries)$/.test(name) && sponsor) {
    return sponsor.trim() + ' ' + name;
  }
  return /^.+ (?:scholarships?|fellowships?|grants?|bursary|bursaries|award)$/.test(name)
    ? name : undefined;
}

export function supportedFunding(
  pageTitle: string, body: string, excerpt: string, savedTitle?: string
): SupportedFunding | undefined {
  const name = awardName(pageTitle);
  if (!name || (savedTitle && awardName(savedTitle) !== name)) return;
  const found = new Set<SupportedFunding>();
  for (const sentence of body.split(/[.!?;|•\n]/)) {
    const lower = sentence.toLowerCase();
    const index = lower.indexOf(name + ' ');
    if (index < 0) continue;
    // "International Merit Scholarship" is not "Merit Scholarship".
    // Allow a definite article after flattened page headings.
    const prefix = lower.slice(0, index).trim();
    if (prefix && !/(?:^|\s)the$/.test(prefix)) continue;
    const context = lower.slice(Math.max(0, index - 65), index + name.length + 180);
    if (/\b(?:not|never|no longer|unlike|except|excluding|excluded|other|instead|formerly|if|unless|only for|some recipients|ineligible|but|however)\b/.test(context)) {
      if (/\bfund(?:ed|ing)\b/.test(context)) return;
      continue;
    }
    const tail = sentence.slice(index + name.length + 1);
    for (const type of Object.keys(statements) as SupportedFunding[]) {
      const match = tail.match(statements[type]);
      if (!match) continue;
      const phrase = sentence.slice(index, index + name.length + 1 + match[0].length);
      if (!excerpt.includes(phrase)) return;
      found.add(type);
    }
  }
  return found.size === 1 ? [...found][0] : undefined;
}

// Never copy model-supplied amounts or benefits into a funding explanation.
// Render only the supported category, even if a plausible amount accompanies it.
const financialTerms = /\b(?:fund(?:ed|ing|s)?|tuition|stipends?|allowances?|bursar(?:y|ies)|fees?|costs?|expenses?|covers?|coverage|grants?|waivers?|full[ -]ride|financial (?:aid|support|assistance)|worth|pays?|paid|accommodation|housing|airfare|living support|reimburse\w*|sponsorship|scholarship amount|(?:full|partial) scholarships?)\b/i;
const monetaryValue = /\p{Sc}|\b(?:USD|EUR|GBP|ETB|dollars?|pounds?|euros?|birr)\b|\d[\d,.]*\s*%/iu;

export function guardFundingText(text: string, funding: SupportedFunding | undefined, fallback: string): string {
  if (!financialTerms.test(text) && !monetaryValue.test(text)) return text;
  return funding ? descriptions[funding] : fallback;
}
