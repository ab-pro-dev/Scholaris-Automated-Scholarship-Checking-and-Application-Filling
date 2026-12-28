import { afterAll, describe, expect, it, vi } from 'vitest';
import { BrowserPool } from '../src/browser/browser-pool.js';
import { reviewPortal } from '../src/security/handoff-portal-policy.js';
import { fixturePortal, formUrl, policy, portal } from './handoff-portal.js';

const pool = new BrowserPool();
afterAll(() => pool.close());

describe('reviewed portal policy', () => {
  const config = { version: 'test-v1', origin: portal, form: '/form',
    steps: [{ path: '/login', field: 'password' }] };
  it.each([
    { origin: 'http://portal.example.test' }, { origin: portal + ':8443' },
    { origin: 'https://name@portal.example.test' }, { origin: portal + '/login' },
    { origin: 'https://127.0.0.1' }, { form: '/form?next=submit' }, { form: '/login' },
    { form: '/form#submit' }, { form: '/%2e%2e/submit' }, { steps: [] },
    { steps: [...config.steps, ...config.steps] }, { overrides: true },
  ])('rejects ambiguous configuration %#', change => {
    expect(() => reviewPortal({ ...config, ...change })).toThrow();
  });

  it('checks the assigned origin and version before navigation', async () => {
    const session = await pool.createIsolatedContext();
    try {
      expect(() => policy.bind(session.page, { origin: portal, policy: 'old' })).toThrow();
      expect(() => policy.bind(session.page, { origin: portal + '.invalid', policy: policy.version })).toThrow();
    } finally { await session.cleanup(); }
  });

  it('keeps Chevening outside the pilot and closes an unmatched assignment', async () => {
    const browser = await pool.getBrowser();
    const before = browser.contexts().length;
    await expect(fixturePortal(pool).open(undefined, undefined, {
      origin: 'https://www.chevening.org', policy: policy.version,
    })).rejects.toThrow('Unreviewed portal');
    expect(browser.contexts()).toHaveLength(before);
  });

  it.each(['second window', 'embedded frame', 'query', 'different origin', 'premature form',
    'wrong step', 'extra field', 'duplicate field', 'multipart', 'oversized', 'empty'] as const)(
    'closes the session before the provider receives %s', async action => {
      const fixture = fixturePortal(pool);
      const revoke = vi.fn();
      const { page, context, cleanup } = await fixture.open(revoke);
      try {
        await page.goto(formUrl);
        if (action === 'premature form') {
          await page.locator('[name=password]').fill(fixture.markers.password);
          await page.locator('button').click();
          await page.waitForURL(portal + '/login');
        }
        const closed = context.waitForEvent('close', { timeout: 4000 });
        if (action === 'second window') {
          const other = await context.newPage();
          await other.goto(formUrl).catch(() => {});
        } else {
          await page.evaluate(operation => {
            if (operation === 'embedded frame') {
              const frame = document.createElement('iframe');
              frame.src = '/application';
              document.body.append(frame);
              return;
            }
            if (operation === 'premature form') return location.assign('/application');
            if (operation === 'query') return location.assign('/application?save=1');
            if (operation === 'different origin') return location.assign('https://other.example.test/application');
            const form = document.forms[0];
            const input = form.querySelector('input')!;
            input.value = operation === 'empty' ? '' : 'a'.repeat(operation === 'oversized' ? 1025 : 1);
            if (operation === 'wrong step') { form.action = '/verify'; input.name = 'code'; }
            if (operation === 'multipart') form.enctype = 'multipart/form-data';
            if (operation === 'extra field' || operation === 'duplicate field') {
              const field = document.createElement('input');
              field.name = operation === 'extra field' ? 'submit' : 'password';
              form.append(field);
            }
            form.requestSubmit();
          }, action).catch(() => {});
        }
        await closed;
        expect(revoke).toHaveBeenCalledOnce();
        expect(fixture.denied).toEqual(['request']);
        expect(fixture.authenticated).toEqual(action === 'premature form' ? ['login'] : []);
        expect(fixture.writes).toEqual([]);
      } finally { await cleanup(); }
    }, 10000);
});
