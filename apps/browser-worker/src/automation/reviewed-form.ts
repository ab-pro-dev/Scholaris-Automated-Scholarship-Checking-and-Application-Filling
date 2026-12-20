import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import type { FieldToFill } from './form-filler.js';
import { FileUploader } from './file-uploader.js';

// The exact bytes verified here are also passed to setInputFiles. Never fetch
// the same key a second time between review verification and upload.
export async function loadReviewedDocuments(fields: FieldToFill[], vault = new FileUploader()) {
  for (const field of fields) {
    if (field.document) field.document.buffer = await vault.fetchDocumentBuffer(field.document);
  }
}

export function answerDigest(target: string, fields: FieldToFill[]) {
  const answers = fields.map(({ document, ...field }) => ({
    ...field,
    document: document && {
      id: document.id, name: document.name, mimeType: document.mimeType, fileKey: document.fileKey,
      content: createHash('sha256').update(document.buffer!).digest('hex'),
    },
  })).sort((a, b) => a.fieldKey.localeCompare(b.fieldKey));
  return createHash('sha256').update(JSON.stringify([target, answers])).digest('hex');
}

// Capture the actual, filled controls. Keep the final equality check and click
// in one browser task so a portal cannot swap a button during a locator wait.
export async function captureReviewedForm(page: Page, fields: FieldToFill[], target: string) {
  const expected = fields.map(field => ({
    key: field.fieldKey, type: field.fieldType, value: field.value,
    file: field.document ? {
      name: field.document.name, mime: field.document.mimeType,
      digest: createHash('sha256').update(field.document.buffer!).digest('hex'),
    } : null,
  }));
  const handle = await page.evaluateHandle(async ({ expected, target }) => {
    const fail = () => { throw new Error('Portal does not match the reviewed form.'); };
    const forms = Array.from(document.forms);
    if (forms.length !== 1 || location.href !== new URL(target).href) fail();
    const form = forms[0];
    const elements = () => Array.from(form.elements).filter(
      (e): e is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement =>
        e instanceof HTMLInputElement || e instanceof HTMLSelectElement ||
        e instanceof HTMLTextAreaElement || e instanceof HTMLButtonElement
    );
    const controls = elements();
    const submits = controls.filter(e => e.type === 'submit' || e.type === 'image');
    const button = submits[0];
    if (submits.length !== 1 || button.type !== 'submit' || button.disabled || !button.getClientRects().length ||
        !/^(?:submit|submit (?:my )?application|confirm and submit|final submit|submit now|send application|apply now)$/i.test(
          (button instanceof HTMLButtonElement ? button.innerText : button.value).trim())) fail();
    const destination = () => button.hasAttribute('formaction') ? button.getAttribute('formaction')! : form.action;
    if (new URL(destination(), document.baseURI).origin !== location.origin ||
        (button.getAttribute('formtarget') || form.target || '_self') !== '_self') fail();

    const inputs = controls.filter(e => !['submit', 'reset', 'button', 'hidden'].includes(e.type));
    const labels = (e: typeof controls[number]) => Array.from(e.labels ?? []).map(l => l.innerText.trim());
    const files = controls.map(e => e instanceof HTMLInputElement ? e.files?.[0] : undefined);
    const snapshot = () => JSON.stringify([
      location.href, new URL(destination(), document.baseURI).href, form.method, form.enctype, form.target, form.innerText,
      button.getAttribute('formmethod'), button.getAttribute('formtarget'), button.getAttribute('formenctype'),
      controls.map(e => [
        e.name, e.id, e.type, e.disabled, e.getAttribute('required'), labels(e),
        e.getAttribute('aria-label'), e.getAttribute('placeholder'),
        e.value, e instanceof HTMLInputElement && e.checked,
        e instanceof HTMLButtonElement ? e.innerText : null,
        e instanceof HTMLSelectElement ? Array.from(e.options).map(o => [o.value, o.text, o.selected]) : null,
      ]),
    ]);
    const initial = snapshot();
    const seen = new Set<string>();
    for (const answer of expected) {
      const matches = inputs.filter(e => (e.name || e.id) === answer.key);
      if (!matches.length || seen.has(answer.key) || matches.some(e => e.matches(':disabled,:invalid')) ||
          (matches.length !== 1 && answer.type !== 'RADIO')) fail();
      seen.add(answer.key);
      const el = matches[0];
      if (answer.file) {
        if (!(el instanceof HTMLInputElement) || el.type !== 'file' || el.files?.length !== 1) fail();
        const file = files[controls.indexOf(el)]!;
        const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const digest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
        if (file.name !== answer.file.name || file.type !== answer.file.mime || digest !== answer.file.digest) fail();
      } else if (answer.type === 'CHECKBOX') {
        const v = answer.value.toLowerCase().trim();
        if (!(el instanceof HTMLInputElement) || el.type !== 'checkbox' ||
            !['true','yes','1','on','checked','false','no','0','off','unchecked'].includes(v) ||
            el.checked !== ['true','yes','1','on','checked'].includes(v)) fail();
      } else if (answer.type === 'RADIO') {
        const selected = matches.filter(e => e instanceof HTMLInputElement && e.checked);
        if (matches.some(e => e.type !== 'radio') || selected.length !== 1 ||
            ![selected[0].value, ...labels(selected[0])].includes(answer.value)) fail();
      } else if (answer.type === 'SELECT') {
        if (!(el instanceof HTMLSelectElement) || el.multiple ||
            ![el.value, el.selectedOptions[0]?.text.trim()].includes(answer.value)) fail();
      } else if (el.value !== answer.value || ['file','password','checkbox','radio'].includes(el.type)) fail();
    }
    // No extra prefilled answers, required blanks or implicit consent.
    for (const input of inputs) {
      if (seen.has(input.name || input.id)) continue;
      if (input.matches(':required') || (input instanceof HTMLInputElement &&
          ['checkbox','radio'].includes(input.type) ? input.checked : Boolean(input.value))) fail();
    }
    const unchanged = () => {
      const now = elements();
      return document.forms.length === 1 && form.isConnected && button.getClientRects().length > 0 &&
        now.length === controls.length && controls.every((e, i) => now[i] === e &&
          (!(e instanceof HTMLInputElement) || (e.files?.[0] === files[i] && (e.files?.length ?? 0) <= 1))) &&
        snapshot() === initial;
    };
    if (!unchanged()) fail();
    return { initial, unchanged, submit: (expires: number) => {
      if (!unchanged() || Date.now() >= expires || !form.matches(':valid')) return false;
      button.click();
      return true;
    } };
  }, { expected, target });
  const state = await handle.evaluate(value => value.initial);
  const digest = createHash('sha256').update(answerDigest(target, fields)).update(state).digest('hex');
  return {
    digest,
    unchanged: () => handle.evaluate(value => value.unchanged()),
    click: (expires: number) => handle.evaluate((value, deadline) => value.submit(deadline), expires),
  };
}
