import type { Page } from 'playwright';

// Only accept explicit receipts. A navigation, a generic thank-you or an
// application ID on a draft cannot establish that the portal accepted it.
const accepted = /^\s*(?:your )?application (?:has been |was )?(?:successfully )?(?:submitted|received)(?: successfully)?[.!]?\s*$/im;
const reference = /^\s*(?:confirmation reference|reference|confirmation|(?:reference|confirmation|submission|application) (?:number|id|code))\s*[:#]\s*([a-z0-9_-]{4,64})\s*$/im;
const rejected = /\b(?:not (?:submitted|received)|submission failed|failed to submit|could not submit|validation (?:error|failed)|required field|is required|please (?:correct|fix)|errors? detected|invalid (?:input|email|field)|errors?|please (?:enter|fill|select))\b/i;

export async function waitForReceipt(page: Page, before: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  const invalid = page.locator(
    'form :invalid:visible, [aria-invalid="true"]:visible, .error:visible'
  );
  let candidate: string | undefined;
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText({ timeout: Math.max(1, deadline - Date.now()) });
    if (rejected.test(text) || (await invalid.count()) > 0) {
      throw new Error('Portal validation or submission error. Check the portal before retrying.');
    }
    const code = reference.exec(text)?.[1];
    if (accepted.test(text) && !accepted.test(before) && code && /\d/.test(code) && !before.includes(code)) {
      // Recheck once to catch late validation messages and transient banners.
      if (candidate === code) return code;
      candidate = code;
    } else {
      candidate = undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Submission unconfirmed. Check the portal manually before retrying.');
}
