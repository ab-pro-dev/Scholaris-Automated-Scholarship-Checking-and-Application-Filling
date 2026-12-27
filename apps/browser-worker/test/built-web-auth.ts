// Opt-in: build @scholaris/web first. Never send synthetic credentials to a live API.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser, type Page } from 'playwright';

const web = new URL('../../web/', import.meta.url);
const account = {
  user: { id: 'fixture', email: 'student@example.test', role: 'STUDENT', isEmailVerified: true },
  profile: { firstName: 'Student', fullName: 'Student Test' },
};

let origin: string;
let browser: Browser;
let stopServer: (() => Promise<void>) | undefined;

after(async () => {
  try { await browser?.close(); } finally { await stopServer?.(); }
});

before(async () => {
  assert.ok(existsSync(new URL('.next/BUILD_ID', web)), 'Run pnpm --filter @scholaris/web build first');
  const next = createRequire(new URL('package.json', web)).resolve('next/dist/bin/next');
  const server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', '0'], {
    cwd: fileURLToPath(web),
    env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(server, 'exit');
  stopServer = async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    server.kill('SIGTERM');
    const force = setTimeout(() => server.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(force); }
  };

  let output = '';
  server.stdout.on('data', chunk => { output = (output + chunk).slice(-4096); });
  await until(() => {
    assert.equal(server.exitCode, null, 'Next.js exited during startup');
    const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (!url || !output.includes('Ready in')) return false;
    origin = url;
    return true;
  }, 'Next.js startup', 20_000);

  const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
  browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
});

async function until(check: () => boolean | Promise<boolean>, description: string, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for ' + description);
    await delay(25);
  }
}

function lockPresent(page: Page, state: 'held' | 'pending') {
  return page.evaluate(async key => {
    const locks = await navigator.locks.query();
    return locks[key]?.some(lock => lock.name === 'scholaris.auth') ?? false;
  }, state);
}

test('expired approval requires a fresh signature without submitting', async t => {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  t.after(() => page.close());
  page.setDefaultTimeout(8000);
  const start = Date.now();
  await page.clock.install({ time: start });
  const approvals: unknown[] = [];
  const unexpected: string[] = [];
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) {
      return url.origin === origin && req.method() === 'GET' ? route.continue() : route.abort();
    }
    const headers = { 'access-control-allow-origin': origin,
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (`${req.method()} ${url.pathname}`) {
      case 'GET /api/v1/auth/me': return reply(account);
      case 'GET /api/v1/applications/fixture/submission-status': return reply(null);
      case 'GET /api/v1/applications/fixture/review': return reply({
        applicationId: 'fixture', status: 'AWAITING_APPROVAL', previewJobId: 'preview',
        userApprovedAt: new Date(start + (approvals.length ? 600_000 : 0)).toISOString(),
        summary: { unresolvedCount: 0, canAuthorizeSubmission: expired && !approvals.length },
        sections: [{ fields: [{ fieldId: 'name', label: 'Student name', mappedValue: 'Student Test' }] }],
      });
      case 'POST /api/v1/applications/fixture/approve':
        approvals.push(req.postDataJSON());
        return reply({});
      default: unexpected.push(url.pathname); return route.abort();
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem('scholaris_access_token', 'fixture');
    localStorage.setItem('scholaris_refresh_token', 'fixture');
    localStorage.setItem('scholaris_login_revision', 'fixture');
  });
  let expired = false;
  await page.goto(origin + '/applications/fixture/review');
  const submit = page.getByRole('button', { name: 'Submit Approved Application' });
  await page.getByText(/Approval expires at/).waitFor();
  await submit.waitFor();
  const field = page.getByLabel('Student name', { exact: true });
  await field.fill('Unsaved draft');
  expired = true;
  await page.clock.fastForward(600_001);
  await page.getByText(/Your approval is no longer valid/).waitFor();
  assert.equal(await submit.count(), 0);
  const sign = page.getByRole('button', { name: 'Sign Digital Consent' });
  assert.equal(await field.inputValue(), 'Unsaved draft');
  assert.ok(await sign.isDisabled());
  await field.fill('Student Test');
  await sign.click();
  await page.getByText(/Check the consent box/).waitFor();
  assert.equal(approvals.length, 0);
  await page.getByRole('checkbox', { name: /I reviewed/ }).check();
  await page.getByLabel('Digital Signature (Full Name)').fill('Student Test');
  await sign.click();
  await submit.waitFor();
  assert.deepEqual(approvals, [{ consentConfirmed: true, consentSignature: 'Student Test', previewJobId: 'preview' }]);
  assert.deepEqual(unexpected, []);
});

for (const width of [390, 1280]) {
  test(`landing page distinguishes missing and current evidence at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    let readable = false;
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname !== '/api/v1/scholarships/check-public') {
        return url.origin === origin && req.method() === 'GET' && !url.pathname.startsWith('/api/')
          ? route.continue() : route.abort();
      }
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'POST,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      return route.fulfill({ headers, json: { success: true, data: {
        url: 'https://example.test/award', domain: 'example.test', title: 'Fixture Scholarship',
        status: readable ? 'VERIFIED' : 'UNCERTAIN', confidenceScore: readable ? 92 : 30,
        domainCategory: 'ACADEMIC', domainNotes: 'Academic domain', scamFlags: [],
        checks: { https: true, ssrfSafe: true, pageFetched: readable },
        summary: readable ? 'Current award details found.' : 'The scholarship page could not be read.',
        canApply: readable, requiresLoginToApply: true,
      } } });
    });
    for (readable of [false, true]) {
      await page.goto(origin);
      await page.getByPlaceholder(/Paste scholarship link/).fill('https://example.test/award');
      await page.getByRole('button', { name: 'Verify Link', exact: true }).click();
      await page.getByText(readable ? 'Page: Live Page Scanned' : 'Page: Unreadable').waitFor();
      const warning = page.getByText(/A familiar domain alone cannot confirm/);
      assert.equal(await warning.isVisible(), !readable);
      await page.getByText(readable ? 'Scam phrases: None detected' : 'Scam phrases: Not assessed').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.CHECK_SCREENSHOTS) {
        await page.getByRole('heading', { name: 'Fixture Scholarship' }).evaluate(el => el.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/${width}-${readable}.png` });
      }
    }
  });
}

const scenarios = {
  'simultaneous 401s': 1,
  'holder closes during refresh': 2,
  'refresh service unavailable': 1,
  'lock wait expires': 0,
  'Web Locks unsupported': 2,
};

for (const [scenario, expected] of Object.entries(scenarios)) {
  test(scenario, { timeout: 40_000 }, async t => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    t.after(async () => {
      release();
      await context.close();
    });
    context.setDefaultTimeout(6000);
    const fallback = scenario === 'Web Locks unsupported';
    const stalled = scenario === 'lock wait expires';
    const outage = scenario === 'refresh service unavailable';
    if (fallback) {
      await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    }

    let refreshes = 0;
    let unexpected = 0;
    const verified = new Set<Page>();
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
    };
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      if (!url.pathname.startsWith('/api/')) {
        if (method !== 'GET' && method !== 'HEAD') unexpected++;
        return url.origin === origin && (method === 'GET' || method === 'HEAD')
          ? route.continue() : route.abort();
      }
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const page = request.frame().page();
      if (method === 'POST' && url.pathname === '/api/v1/auth/refresh') {
        refreshes++;
        await held;
        if (page.isClosed()) return;
        if (outage) return route.fulfill({ status: 503, headers, json: { success: false } });
        return route.fulfill({ headers, json: { success: true, data: { accessToken: 'renewed', expiresIn: 900 } } });
      }
      const profile = url.pathname === '/api/v1/auth/me';
      if (method !== 'GET' || (!profile && url.pathname !== '/api/v1/applications')) {
        unexpected++;
        return route.abort();
      }
      if (request.headers().authorization !== 'Bearer renewed') {
        return route.fulfill({ status: 401, headers, json: { success: false } });
      }
      if (profile) verified.add(page);
      return route.fulfill({ headers, json: { success: true, data: profile ? account : [] } });
    });

    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto(origin + '/login');
    await a.evaluate(() => {
      localStorage.setItem('scholaris_access_token', 'expired');
      localStorage.setItem('scholaris_refresh_token', 'reusable');
      localStorage.setItem('scholaris_login_revision', 'fixture');
    });
    if (stalled) {
      await a.evaluate(() => {
        void navigator.locks.request('scholaris.auth', () => new Promise<void>(() => {}));
      });
      await until(() => lockPresent(a, 'held'), 'stalled holder');
    } else {
      await a.goto(origin + '/dashboard');
      await until(() => refreshes === 1, 'initial refresh');
    }
    await b.goto(origin + '/dashboard');
    if (fallback) await until(() => refreshes === 2, 'independent fallback refresh');
    else await until(() => lockPresent(b, 'pending'), 'queued dashboard refresh');
    if (scenario === 'holder closes during refresh') {
      await a.close();
      await until(() => refreshes === 2, 'replacement refresh');
    }
    release();

    for (const page of [a, b]) {
      if (page.isClosed() || (stalled && page === a)) continue;
      if (stalled || outage) {
        await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 17_000 });
        assert.equal(verified.has(page), false);
      } else {
        await page.getByText(account.user.email, { exact: true }).first().waitFor();
        assert.ok(verified.has(page));
      }
      assert.equal(page.url(), origin + '/dashboard');
      assert.ok(await page.evaluate(() => localStorage.getItem('scholaris_refresh_token') === 'reusable'));
    }
    assert.equal(refreshes, expected);
    assert.equal(unexpected, 0, 'Unexpected API request or protected write');
  });
}
