import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool, type IsolatedSessionContext } from '../src/browser/browser-pool.js';
import { captureReviewedForm } from '../src/automation/reviewed-form.js';

describe('Last check of reviewed portal controls', () => {
  const pool = new BrowserPool();
  let session: IsolatedSessionContext;
  const html = '<form><label>Name<input name="name" value="Test"></label><button type="submit">Submit</button></form>';
  const fields = [{ fieldKey: 'name', label: 'Name', fieldType: 'TEXT', value: 'Test' }];
  const url = 'https://93.184.216.34/fixture';

  beforeAll(async () => {
    session = await pool.createIsolatedContext();
    await session.page.route('**/*', route => route.request().url() === url
      ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await session.page.goto(url);
    await session.page.evaluate(() => document.addEventListener('click', event => {
      event.preventDefault();
      document.body.dataset.clicked = 'yes';
    }, true));
  });

  afterAll(async () => {
    await session?.cleanup();
    await pool.close();
  });

  it.each(['answer', 'destination', 'replacement', 'extra', 'expired'])('rejects late %s changes', async reason => {
    const page = session.page;
    await page.evaluate(markup => { document.body.innerHTML = markup; }, html);
    const captured = await captureReviewedForm(page, fields, url);
    await page.evaluate(reason => {
      const input = document.querySelector('input')!;
      if (reason === 'answer') input.value = 'Different';
      if (reason === 'destination') document.forms[0].action = '/different';
      if (reason === 'replacement') input.replaceWith(input.cloneNode());
      if (reason === 'extra') document.forms[0].append(document.createElement('input'));
    }, reason);
    expect(await captured.click(Date.now() + (reason === 'expired' ? -1 : 10000))).toBe(false);
    expect(await page.locator('body').getAttribute('data-clicked')).toBeNull();
  });

  it.each([
    html.replace('value="Test"', 'value="Other"'),
    html.replace('name="name"', 'name="other"'),
    html.replace('<form>', '<form action="https://different.example/submit">'),
    html.replace('</form>', '<button type="submit">Submit</button></form>'),
    html.replace('</form>', '<input type="checkbox" checked></form>'),
  ])('rejects an ambiguous or incorrect form before authorization', async markup => {
    await session.page.evaluate(markup => { document.body.innerHTML = markup; }, markup);
    await expect(captureReviewedForm(session.page, fields, url)).rejects.toThrow();
  });
});
