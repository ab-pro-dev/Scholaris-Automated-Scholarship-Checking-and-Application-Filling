import { fixturePortal, formUrl, portal } from './handoff-portal.js';
import type { Page } from 'playwright';
import { inspect } from 'node:util';
import { ScreenshotService } from '../src/storage/screenshot.service.js';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { HandoffModel } from '../../api/test/support/handoff-model.js';
import { BrowserPool } from '../src/browser/browser-pool.js';

const viewer = 'https://viewer.example.test';
const pool = new BrowserPool();
afterAll(() => pool.close());

async function handoff(observe?: (page: Page) => void) {
  const fixture = fixturePortal(pool);
  const model = new HandoffModel(() => 0, new Map([['app', {
    owner: 'student', pause: 'pause', policy: 'fixture', origin: portal, verified: true,
    pausedExtraction: true, hasFields: false, approved: false, submitted: false,
  }]]), viewer, new Map([['fixture', portal]]));
  const id = model.start('student', true, { application: 'app', pause: 'pause', key: 'start', consent: true });
  const status = () => model.status('student', id);
  const slot = model.assignment()!;
  model.attach(slot, viewer, model.grant('student', id, status().version));

  const browser = await pool.getBrowser();
  const { page, context, cleanup } = await fixture.open(() => {
    if (model.assignment() === slot && status().phase !== 'Ended') model.revoke(slot, 'revoked');
  }, observe);
  let closingAfterRead = false;
  context.once('close', () => {
    if (model.assignment() !== slot) return;
    if (!closingAfterRead && status().phase !== 'Ended') model.revoke(slot, 'disconnected');
    if (status().phase === 'Ended') model.destroyed(slot);
  });
  let navigation = 0;
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) navigation++;
  });
  const documentId = () => String(navigation);
  const closed = () => page.isClosed() && !browser.contexts().includes(context);

  // Only a known identifier may leave the document. Never return typed values,
  // arbitrary labels or the page body through the generic DOM extractor.
  const read = vi.fn(() => page.evaluate(expected => {
    const form = document.querySelector('form#application');
    const input = form?.querySelector('input[name="student_name"]');
    if (location.href !== expected || document.forms.length !== 1 ||
        document.querySelectorAll('input,textarea,select').length !== 1 ||
        !(input instanceof HTMLInputElement) || input.type !== 'text' || !input.required) {
      throw new Error('Unexpected fixture form');
    }
    return { field: 'student_name' };
  }, formUrl));

  async function end() {
    model.cancel('student', id);
    await cleanup();
    if (closed() && model.assignment() === slot) model.destroyed(slot);
  }

  async function confirm(consent: boolean) {
    try {
      model.confirm('student', id, status().version, consent, documentId());
      const metadata = await read();
      closingAfterRead = true;
      await cleanup();
      model.finish(slot, documentId(), metadata, closed());
    } catch {
      await end();
      // Browser errors can include arbitrary portal text or URLs.
      throw new Error('Handoff unavailable');
    }
  }

  try {
    expect((await page.goto(formUrl))?.status()).toBe(401);
    await page.locator('[name=password]').fill(fixture.markers.password);
    await page.getByRole('button', { name: 'Simulate login' }).click();
    await page.waitForURL(portal + '/login');
    const probe = await context.newPage();
    try {
      expect((await probe.goto(formUrl))?.status()).toBe(401);
    } finally {
      await probe.close();
    }
    await page.locator('[name=code]').fill(fixture.markers.code);
    await page.getByRole('button', { name: 'Simulate second factor' }).click();
    await page.getByRole('link', { name: 'Open form' }).click();
    await page.waitForURL(formUrl);
    expect((await page.reload())?.status()).toBe(200);
    const cookies = await context.cookies(portal);
    expect(fixture.authenticated).toEqual(['login', 'verify']);
    expect(cookies.length).toBe(1);
    expect(cookies[0].httpOnly && cookies[0].secure && cookies[0].expires === -1).toBe(true);
    model.freeze(slot, new URL(page.url()).origin, documentId());
    expect(status().phase).toBe('Frozen');
    expect(read).not.toHaveBeenCalled();
    return { fixture, model, page, status, closed, read, confirm, end };
  } catch (error) {
    await end();
    throw error;
  }
}

describe('TASK-042B authenticated form continuity', () => {
  it('keeps access in one context and commits only the confirmed field after teardown', async () => {
    const run = await handoff();
    try {
      await run.fixture.expectDenied();
      expect(run.model.commits.size).toBe(0);
      await run.confirm(true);
      expect(run.read).toHaveBeenCalledTimes(1);
      expect(run.closed()).toBe(true);
      expect(run.status().phase).toBe('Complete');
      expect([...run.model.commits]).toEqual([['app', 'student_name']]);
      await expect(run.confirm(true)).rejects.toThrow();
      expect(run.read).toHaveBeenCalledTimes(1);
      await run.fixture.expectDenied();
      expect(run.fixture.writes).toEqual([]);
    } finally {
      await run.end();
    }
  }, 20_000);

  it.each(['declined', 'cancelled', 'reloaded', 'unexpected control'] as const)(
    'discards the session without committing when %s', async scenario => {
      const run = await handoff();
      try {
        if (scenario === 'cancelled') await run.end();
        if (scenario === 'reloaded') await run.page.reload();
        if (scenario === 'unexpected control') {
          await run.page.evaluate(() => {
            const code = document.createElement('input');
            code.autocomplete = 'one-time-code';
            document.body.append(code);
          });
        }
        await expect(run.confirm(scenario !== 'declined')).rejects.toThrow();
        expect(run.read).toHaveBeenCalledTimes(scenario === 'unexpected control' ? 1 : 0);
        expect(run.closed()).toBe(true);
        expect(run.status().phase).toBe('Ended');
        expect(run.model.assignment()).toBeUndefined();
        expect(run.model.commits.size).toBe(0);
        expect(run.fixture.writes).toEqual([]);
        await run.fixture.expectDenied();
      } finally {
        await run.end();
      }
    }, 20_000
  );
});

describe('TASK-042C private handoff boundaries', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['autosave', 'beacon', 'submission', 'redirect', 'external redirect', 'login replay'] as const)(
    'revokes access before the portal receives a write via %s', async operation => {
      const run = await handoff();
      try {
        const { page, fixture } = run;
        const closed = page.context().waitForEvent('close', { timeout: 5000 });
        const redirect = operation === 'redirect' || operation === 'external redirect';
        if (redirect) {
          fixture.redirectNextForm(operation === 'redirect' ? portal + '/submit' : 'https://other.example.test/submit');
          await page.reload().catch(() => undefined);
        } else {
          // The browser can close while the evaluating page is awaiting a response.
          await page.evaluate(action => {
            if (action === 'autosave') void fetch('/draft', { method: 'PATCH', body: 'fixture' });
            if (action === 'beacon') navigator.sendBeacon('/autosave', 'fixture');
            if (action === 'submission') document.forms[0].requestSubmit();
            if (action === 'login replay') {
              document.forms[0].action = '/login';
              document.querySelector('input')!.name = 'password';
              document.forms[0].requestSubmit();
            }
          }, operation).catch(() => undefined);
        }
        await closed;
        expect(fixture.denied).toEqual([redirect ? 'redirect' : 'request']);
        expect(fixture.authenticated).toEqual(['login', 'verify']);
        expect(fixture.writes).toEqual([]);
        expect(run.status().reason).toBe('revoked');
        expect(run.model.assignment()).toBeUndefined();
        await expect(run.confirm(true)).rejects.toThrow('Handoff unavailable');
        expect(run.read).not.toHaveBeenCalled();
        expect(run.closed()).toBe(true);
        expect(run.model.commits.size).toBe(0);
      } finally {
        await run.end();
      }
    }, 20_000
  );

  it.each(['success', 'read failure', 'forced closure'] as const)(
    'keeps synthetic secrets out of observable outputs on %s', async scenario => {
      const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map(level =>
        vi.spyOn(console, level).mockImplementation(() => undefined));
      const captures = vi.fn(async (): Promise<never> => { throw new Error('Capture prohibited'); });
      vi.spyOn(ScreenshotService.prototype, 'saveScreenshot').mockImplementation(captures);
      vi.spyOn(ScreenshotService.prototype, 'savePreview').mockImplementation(captures);
      const run = await handoff(page => {
        vi.spyOn(page, 'screenshot').mockImplementation(captures);
        if (page.context().pages().length === 1) {
          vi.spyOn(page.context(), 'storageState').mockImplementation(captures);
          vi.spyOn(page.context().tracing, 'start').mockImplementation(captures);
        }
        expect(page.video()).toBeNull();
      });
      try {
        const markers = Object.values(run.fixture.markers);
        // Keep raw markers out of assertion reports, including on regression.
        const leaks = (value: unknown) => {
          const text = inspect(value, { depth: null, maxStringLength: null, maxArrayLength: null });
          return markers.some(marker => text.includes(marker));
        };
        expect(leaks(await run.page.locator('[name=student_name]').inputValue())).toBe(true);
        expect(leaks(await run.page.context().cookies(portal))).toBe(true);
        if (scenario === 'success') {
          await run.confirm(true);
          expect(run.status().phase).toBe('Complete');
          expect(leaks(await run.read.mock.results[0].value)).toBe(false);
        } else {
          if (scenario === 'read failure') {
            run.read.mockRejectedValueOnce(new Error(markers.join(' ')));
          } else {
            await run.page.context().close();
            expect(run.status().reason).toBe('disconnected');
            expect(run.model.assignment()).toBeUndefined();
          }
          const failure = await run.confirm(true).catch(error => error);
          expect(leaks(failure)).toBe(false);
          expect(failure.message).toBe('Handoff unavailable');
          if (scenario === 'forced closure') expect(run.read).not.toHaveBeenCalled();
          expect(run.status().phase).toBe('Ended');
          expect(run.model.commits.size).toBe(0);
        }
        expect(run.closed()).toBe(true);
        expect(run.fixture.writes).toEqual([]);
        expect(leaks([run.status(), run.model.commits, run.fixture.denied])).toBe(false);
        expect(leaks(logs.map(log => log.mock.calls))).toBe(false);
        expect(captures.mock.calls.length).toBe(0);
      } finally {
        await run.end();
      }
    }, 20_000
  );
});
