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
        fillStatus: 'COMPLETED', previewScreenshotUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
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

const orbitWidths = [320, 390, 768, 1360];

for (const width of [...orbitWidths, 1280]) {
  test(`landing page distinguishes missing and current evidence at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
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
        canApply: true, requiresLoginToApply: true,
      } } });
    });
    for (readable of [false, true]) {
      await page.goto(origin);
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').innerText(), 'Skip to main content');
      await page.keyboard.press('Enter');
      await page.locator('main:focus').waitFor();
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
      await page.getByPlaceholder(/Paste scholarship link/).fill('https://example.test/award');
      await page.getByRole('button', { name: 'Verify Link', exact: true }).click();
      const status = page.locator('#verify [aria-live="polite"][aria-atomic="true"]');
      const message = readable ? 'Host verified. Review the scholarship details. Live page scanned.'
        : 'Uncertain. Confirm the scholarship with the sponsor. Page could not be read.';
      await page.getByText(readable ? 'Page: Live Page Scanned' : 'Page: Unreadable').waitFor();
      assert.equal(await status.textContent(), 'Check 1. example.test. ' + message);
      const verify = page.getByRole('button', { name: 'Verify Link', exact: true });
      assert.ok(await verify.evaluate(el => el === document.activeElement));
      await page.keyboard.press('Enter');
      await until(async () => await status.textContent() === 'Check 2. example.test. ' + message, 'repeated verdict');
      assert.ok(await verify.evaluate(el => el === document.activeElement));
      const warning = page.getByText(/A familiar domain alone cannot confirm/);
      assert.equal(await warning.isVisible(), !readable);
      await page.getByRole('link', { name: 'Apply With Scholaris' }).waitFor();
      await page.getByText(readable ? 'Scam phrases: None detected' : 'Scam phrases: Not assessed').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.CHECK_SCREENSHOTS) {
        await page.getByRole('heading', { name: 'Fixture Scholarship' }).evaluate(el => el.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/${width}-${readable}.png` });
      }
    }
  });
}

for (const width of orbitWidths) {
  test(`account forms have labels and fit at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    t.after(() => page.close());
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
    });
    for (const path of ['/login', '/register']) {
      await page.goto(origin + path);
      const email = page.getByLabel(/email/i);
      await email.waitFor({ timeout: 6000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(await page.locator('form input:visible').evaluateAll(inputs => inputs
        .filter(input => !(input as HTMLInputElement).labels?.length).map(input => input.id)), []);
      await email.press('Tab');
      assert.equal(await page.locator(':focus').getAttribute('type'), 'password');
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

for (const width of orbitWidths) {
  test(`scholarship evidence and eligibility stay distinct at ${width}px`, async t => {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    t.after(() => page.close());
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => {
      for (const key of ['access_token', 'refresh_token', 'login_revision']) {
        localStorage.setItem('scholaris_' + key, 'fixture');
      }
    });
    if (width === 768) await page.addInitScript(() => localStorage.setItem('scholaris-theme', 'light'));
    const requirements = [
      { id: '1', category: 'GPA', isMandatory: true, description: 'Minimum GPA of 3.2' },
      { id: '2', category: 'NATIONALITY', isMandatory: true, description: 'Open to Ethiopian students' },
    ];
    const award = {
      id: 'cedar', title: 'Cedar Research Award', providerName: 'Northfield University',
      websiteUrl: 'https://northfield.example/cedar', deadline: '2027-04-15',
      verificationStatus: 'VERIFIED', verificationScore: 91, requirements,
      verificationSummary: 'The award appears on the university’s website. No payment requests were found.',
      sources: [{ institutionMatch: true, evidenceNotes: 'The provider domain matches.', scamFlagsDetected: [] }],
    };
    const catalog = [award,
      { ...award, id: 'juniper', title: 'Juniper Study Grant', providerName: 'Juniper Foundation',
        verificationStatus: 'UNCERTAIN', verificationSummary: 'The provider could not be confirmed.', requirements: [] },
      { ...award, id: 'atlas', title: 'Atlas Fellowship', providerName: 'Atlas Institute', verificationStatus: 'PENDING' },
    ];
    const unexpected: string[] = [];
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,POST,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      switch (req.method() + ' ' + url.pathname) {
        case 'GET /api/v1/auth/me': return reply(account);
        case 'GET /api/v1/scholarships': return reply(url.searchParams.get('search') ? [] : catalog);
        case 'POST /api/v1/scholarships/analyze':
          if (req.postDataJSON().url !== award.websiteUrl) unexpected.push(url.pathname);
          return reply({ scholarship: award, isExisting: true });
        case 'POST /api/v1/scholarships/cedar/eligibility/check':
          return reply({ status: 'INSUFFICIENT_INFO', score: 68,
            summary: { mandatorySatisfied: 1, mandatoryTotal: 2, missingProfileFields: ['NATIONALITY'] },
            criteriaBreakdown: requirements.map(({ id, category }, i) => ({
              requirementId: id, category, isMandatory: true, isMet: i ? null : true,
              explanation: i ? 'Add your nationality to check this requirement.' : 'Your GPA meets the minimum of 3.2.',
            })) });
        case 'POST /api/v1/scholarships/cedar/requirements/extract': return reply({ requirements: requirements.slice(0, 1) });
        case 'POST /api/v1/scholarships/cedar/verify': return reply({
          status: 'SUSPICIOUS', confidenceScore: 12, scamFlags: ['UPFRONT_FEE'], summary: 'Payment requested.',
        });
        case 'POST /api/v1/scholarships/juniper/eligibility/check':
          return reply({ status: 'ELIGIBLE', score: 100, criteriaBreakdown: [] });
        case 'GET /api/v1/scholarships/juniper/requirements': return reply([]);
        default: unexpected.push(url.pathname); return route.abort();
      }
    });
    await page.goto(origin + '/scholarships');
    const detail = page.getByRole('article');
    await detail.getByText('Verification evidence').press('Enter');
    await detail.getByText('The provider domain matches.').waitFor();
    await detail.getByText('Verification evidence').press('Enter');
    await detail.getByText('Check eligibility', { exact: true }).click();
    await detail.getByText('Missing details: Nationality').waitFor();
    assert.equal(await detail.getByRole('link', { name: 'Update profile' }).getAttribute('href'), '/profile');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CHECK_SCREENSHOTS) {
      await page.mouse.move(0, 0);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-scholarships-${width}.png`, fullPage: true });
    }
    await detail.getByText('Requirements (2)').click();
    await detail.getByText('Refresh requirements').click();
    await detail.getByText('Requirements (1)').waitFor();
    assert.equal(await detail.getByText('68% match').count(), 0);
    await detail.getByText('Recheck source').click();
    await detail.getByText('Upfront fee').waitFor();
    assert.equal(await detail.getByRole('button').count(), 1);
    assert.equal(await detail.getByRole('link').count(), 0);
    await page.getByRole('button', { name: /Juniper Study Grant/ }).press('Enter');
    await detail.getByText('Check eligibility', { exact: true }).click();
    await detail.getByText(/No criteria were available/).waitFor();
    assert.equal(await detail.getByText('100% match').count(), 0);
    await page.getByRole('searchbox').fill('absent');
    await page.getByRole('searchbox').press('Enter');
    await page.getByText('No matches found').waitFor();
    await page.getByRole('button', { name: 'Add a link' }).click();
    const input = page.getByLabel('Public scholarship link');
    await input.fill('ftp://northfield.example/cedar');
    await input.press('Enter');
    await page.getByText(/Enter a public link/).waitFor();
    await input.fill(award.websiteUrl);
    await input.press('Enter');
    await page.getByText('Opened the existing listing.').waitFor();
    await detail.getByRole('heading', { name: award.title }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(unexpected, []);
  });
}

for (const width of orbitWidths) {
  test(`profile preserves drafts across record edits and retries at ${width}px`, async t => {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.addInitScript(light => {
      for (const key of ['access_token', 'refresh_token', 'login_revision']) {
        localStorage.setItem('scholaris_' + key, 'fixture');
      }
      if (light) localStorage.setItem('scholaris-theme', 'light');
    }, width === 768);
    const profile = { firstName: 'Hana', lastName: 'Bekele', dateOfBirth: '2002-04-01T00:00:00Z',
      nationality: 'Unknown', city: 'Addis Ababa', residenceCountry: 'Ethiopia' };
    const record = { id: 'college', level: 'UNDERGRADUATE', institution: 'Northfield University',
      fieldOfStudy: 'Computer science', startDate: '2021-09-01T00:00:00Z', isCurrent: true, maxGpa: 4 };
    let reads = 0;
    const patches: Record<string, unknown>[] = [];
    const unexpected: string[] = [];
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      const fail = () => route.fulfill({ status: 503, headers, json: { success: false, error: { message: 'Unavailable' } } });
      switch (req.method() + ' ' + url.pathname) {
        case 'GET /api/v1/auth/me': return reply(account);
        case 'GET /api/v1/profile':
          if (++reads === 1) return fail();
          return reply({ profile, education: [record], languages: [], achievements: [], experiences: [] });
        case 'PATCH /api/v1/profile/education/college': return reply({ ...record, ...req.postDataJSON() });
        case 'PATCH /api/v1/profile':
          patches.push(req.postDataJSON());
          return patches.length === 1 ? fail() : reply({ ...profile, ...req.postDataJSON() });
        case 'POST /api/v1/profile/achievements': return reply({ id: 'award', ...req.postDataJSON() });
        case 'POST /api/v1/profile/experiences': return reply({ id: 'role', ...req.postDataJSON() });
        case 'POST /api/v1/profile/languages': return reply({ id: 'lang', ...req.postDataJSON() });
        case 'DELETE /api/v1/profile/languages/lang': return reply({ message: 'Deleted' });
        default: unexpected.push(url.pathname); return route.abort();
      }
    });
    await page.goto(origin + '/profile');
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await button('Try again').click();
    assert.equal(await page.getByLabel('First name').inputValue(), 'Hana');
    assert.equal(await page.getByLabel('Nationality').inputValue(), '');
    await fits();
    if (process.env.CHECK_SCREENSHOTS) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-profile-${width}.png`, fullPage: true });
    }
    await button('Nationality').press('Enter');
    await until(() => page.getByLabel('Nationality').evaluate(el => el === document.activeElement), 'nationality focus');
    await page.getByLabel('Nationality').fill('Ethiopian');
    await button('GPA').click();
    await button('Edit Northfield University').click();
    await until(() => page.getByRole('textbox', { name: 'Institution', exact: true }).evaluate(el => el === document.activeElement), 'Institution focus');
    await fits();
    const gpa = page.getByLabel('GPA', { exact: true });
    await gpa.fill('5');
    assert.ok(await gpa.evaluate(input => input.matches(':invalid')));
    await gpa.fill('3.8');
    await button('Save changes').click();
    await page.getByText(/GPA 3.8/).waitFor();
    await button('Personal details').click();
    assert.equal(await page.getByLabel('Nationality').inputValue(), 'Ethiopian');
    await button('Save changes').click();
    await page.getByRole('alert').filter({ hasText: 'Unavailable' }).waitFor();
    await button('Save changes').click();
    await page.getByText('Profile saved.').waitFor();
    assert.equal(patches[1].nationality, 'Ethiopian');
    assert.equal(patches[1].dateOfBirth, '2002-04-01');
    assert.equal(await button('Nationality').count(), 0);
    await button('Language skills').click();
    await button('Add language').click();
    await until(() => page.getByRole('textbox', { name: 'Language', exact: true }).evaluate(el => el === document.activeElement), 'Language focus');
    await page.getByRole('textbox', { name: 'Language', exact: true }).fill('Amharic');
    await page.getByLabel('Native language').check();
    await button('Save changes').click();
    await button('Edit Amharic').waitFor();
    page.once('dialog', dialog => dialog.dismiss());
    await button('Remove Amharic').click();
    page.once('dialog', dialog => dialog.accept());
    await button('Remove Amharic').click();
    await page.getByText('Entry removed.').waitFor();
    await button(/^Awards/).click();
    await button('Add award').click();
    await until(() => page.getByRole('textbox', { name: 'Award title', exact: true }).evaluate(el => el === document.activeElement), 'Award title focus');
    await page.getByLabel('Award title').fill('Student prize');
    await button('Save changes').click();
    await button('Edit Student prize').waitFor();
    await button(/^Experience/).click();
    await button('Add experience').click();
    await until(() => page.getByRole('textbox', { name: 'Organization', exact: true }).evaluate(el => el === document.activeElement), 'Organization focus');
    await page.getByLabel('Organization').fill('Northfield');
    await page.getByRole('textbox', { name: 'Role', exact: true }).fill('Tutor');
    await page.getByLabel('Start date').fill('2025-01-05');
    await page.getByLabel('Still in progress').check();
    await page.getByLabel('Description').fill('Tutored students in mathematics.');
    await button('Save changes').click();
    await button('Edit Tutor').click();
    assert.equal(await page.getByLabel('Description').inputValue(), 'Tutored students in mathematics.');
    await fits();
    assert.equal(reads, 2);
    assert.deepEqual(unexpected, []);
  });
}

for (const width of orbitWidths) {
  test(`vault reviews uploads, retries OCR and confirms removal at ${width}px`, async t => {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    t.after(() => page.close());
    page.setDefaultTimeout(6000);
    await page.addInitScript(light => {
      for (const key of ['access_token', 'refresh_token', 'login_revision']) {
        localStorage.setItem('scholaris_' + key, 'fixture');
      }
      if (light) localStorage.setItem('scholaris-theme', 'light');
    }, width === 768);
    const base = { id: 'transcript', name: 'University transcript.pdf', category: 'TRANSCRIPT',
      mimeType: 'application/pdf', sizeBytes: 542011, createdAt: '2026-12-20T09:30:00Z',
      extractedText: 'private fixture text', ocrStatus: 'COMPLETED' };
    const failed = { ...base, id: 'award', name: 'Science award.pdf', category: 'CERTIFICATE', ocrStatus: 'FAILED' };
    const files = [base, { ...base, id: 'letter', name: 'Reference letter.pdf', category: 'RECOMMENDATION',
      ocrStatus: 'PROCESSING' }, failed];
    const writes: string[] = [];
    const unexpected: string[] = [];
    let reads = 0;
    let puts = 0;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.origin === 'https://storage.example') {
        const sent = await req.allHeaders();
        if (sent.authorization || sent.cookie || sent.referer) unexpected.push('storage credentials');
        if (req.method() === 'GET' && url.pathname === '/download') {
          return route.fulfill({ headers: { 'content-disposition': 'attachment; filename="test.pdf"' }, body: 'example' });
        }
        if (req.method() === 'PUT' && url.pathname === '/upload') {
          if (req.postData() !== 'fixture' || sent['content-type'] !== 'application/pdf') unexpected.push('wrong file');
          return route.fulfill({ headers, status: ++puts === 1 ? 503 : 200 });
        }
        unexpected.push('storage request');
        return route.abort();
      }
      if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
      const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      if (req.method() !== 'GET') writes.push(url.pathname);
      switch (req.method() + ' ' + url.pathname) {
        case 'GET /api/v1/auth/me': return reply(account);
        case 'GET /api/v1/documents':
          if (++reads === 1) return route.fulfill({ status: 503, headers, json: { success: false } });
          return reply(files);
        case 'GET /api/v1/documents/transcript/download': return reply({ downloadUrl: 'https://storage.example/download' });
        case 'POST /api/v1/documents/award/reprocess':
          failed.ocrStatus = 'PENDING';
          return reply(failed);
        case 'POST /api/v1/documents/presigned-upload':
          if (req.postDataJSON().category !== 'CV') unexpected.push('wrong category');
          return reply({ uploadUrl: 'https://storage.example/upload', fileKey: 'private-key' });
        case 'POST /api/v1/documents/confirm-upload': {
          const input = req.postDataJSON();
          if (input.fileKey !== 'private-key' || input.category !== 'CV' || input.sizeBytes !== 7) unexpected.push('invalid confirmation');
          const item = { ...base, ...input, id: 'cv', ocrStatus: 'PENDING' };
          files.unshift(item);
          return reply(item);
        }
        case 'DELETE /api/v1/documents/cv': return reply({ message: 'Deleted' });
        default: unexpected.push(url.pathname); return route.abort();
      }
    });
    if (width === 1360) await page.clock.install();
    await page.goto(origin + '/documents');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await page.getByText(/Couldn’t refresh/).waitFor();
    await button('Refresh').click();
    await page.getByText('Text extraction failed').waitFor();
    assert.equal(await page.getByText('private fixture text').count(), 0);
    assert.equal(await button('Reprocess OCR for Reference letter.pdf').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CHECK_SCREENSHOTS) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-documents-${width}.png`, fullPage: true });
    }
    if (width === 1360) {
      for (let n = 1; n <= 4; n++) {
        await page.clock.fastForward(16_000);
        await until(() => reads === n + 2, 'background status check');
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      }
      await page.getByText(/Still processing/).waitFor();
      await page.clock.fastForward(60_000);
      assert.equal(reads, 6);
      files[1].ocrStatus = 'COMPLETED';
      await button('Refresh').click();
      await page.getByText('Reading text').waitFor({ state: 'hidden' });
      assert.equal(await page.getByText('Text extracted', { exact: true }).count(), 2);
    }
    const search = page.getByRole('searchbox');
    await search.fill('absent');
    await button('Clear search').click();
    const download = page.waitForEvent('download');
    await button('Download University transcript.pdf').click();
    assert.equal((await download).suggestedFilename(), 'test.pdf');
    await button('Reprocess OCR for Science award.pdf').click();
    await page.getByText('Queued', { exact: true }).waitFor();
    assert.equal(await button('Reprocess OCR for Science award.pdf').count(), 0);
    const input = page.locator('input[type=file]');
    if (width === 390) {
      await input.setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
      await page.getByText(/Choose a file of 10 MB/).waitFor();
    }
    await input.setInputFiles({ name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
    await page.getByText(/file is empty/).waitFor();
    await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture') });
    await page.getByText(/Choose a PDF/).waitFor();
    await input.setInputFiles({ name: 'CV.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fixture') });
    await page.getByLabel('Document category').selectOption('CV');
    assert.deepEqual(writes, ['/api/v1/documents/award/reprocess']);
    await button('Upload document').click();
    await page.getByText(/Upload failed/).waitFor();
    assert.equal(writes.length, 2);
    await button('Upload document').click();
    await button('Delete CV.pdf').waitFor();
    assert.equal(puts, 2);
    assert.equal(writes.length, 4);
    page.once('dialog', dialog => dialog.dismiss());
    await button('Delete CV.pdf').click();
    assert.equal(writes.length, 4);
    page.once('dialog', dialog => dialog.accept());
    await button('Delete CV.pdf').click();
    await page.getByText('Document deleted.').waitFor();
    assert.equal(await button('Delete CV.pdf').count(), 0);
    assert.deepEqual(unexpected, []);
  });
}

for (const width of orbitWidths) {
  test(`application tracker shows safe next actions and deadlines at ${width}px`, async t => {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    t.after(() => page.close());
    page.setDefaultTimeout(6000);
    await page.clock.setFixedTime(new Date('2026-12-29T08:00:00Z'));
    await page.addInitScript(light => {
      for (const key of ['access_token', 'refresh_token', 'login_revision']) {
        localStorage.setItem('scholaris_' + key, 'fixture');
      }
      if (light) localStorage.setItem('scholaris-theme', 'light');
    }, width === 768);
    const records = [
      ['Cedar Research Award', 'Northfield University', 'WAITING_FOR_INPUT', '2027-01-02', 72],
      ['Juniper Study Grant', 'Juniper Foundation', 'AWAITING_APPROVAL', '2027-01-19', 100],
      ['Atlas Fellowship', 'Atlas Institute', 'REQUIRES_MANUAL_ACTION', '2026-12-30', 0],
      ['Science Scholars Fund', 'Ridge College', 'SUBMITTED', '2026-11-12', 100],
      ['Fieldwork Grant', 'Pine University', 'SUBMISSION_FAILED', '2027-03-12', 100],
      ['Blocked scholarship', 'Example College', 'DRAFT', '2026-12-29', 99],
      ['New Horizons', 'Pine University', 'DRAFT', null, 0],
      ['Oak Bursary', 'Oak College', 'PREPARING', null, 0],
      ['Lakeside Award', 'Lake College', 'READY_FOR_REVIEW', '2026-12-05', 91],
      ['Learning Fund', 'Sunrise University', 'SUBMITTING', null, 100],
    ].map(([title, providerName, status, deadline, completionPercentage], i) => ({
      id: 'app-' + i, status, updatedAt: '2026-12-25T18:00:00Z', completionPercentage,
      unresolvedMissingCount: i === 0 ? 2 : i === 2 ? 1 : 0,
      scholarship: { id: 'fund-' + i, title, providerName, deadline,
        verificationStatus: i === 5 ? 'SUSPICIOUS' : i === 2 ? 'UNCERTAIN' : 'VERIFIED' },
    }));
    let reads = 0;
    const unexpected: string[] = [];
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      switch (req.method() + ' ' + url.pathname) {
        case 'GET /api/v1/auth/me': return reply(account);
        case 'GET /api/v1/applications':
          if (++reads === 1) return route.fulfill({ status: 503, headers, json: { success: false } });
          return reply(reads === 2 ? records : []);
        default: unexpected.push(req.method() + ' ' + url.pathname); return route.abort();
      }
    });
    await page.goto(origin + '/applications');
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    assert.ok(await skip.evaluate(el => el === document.activeElement && el.getBoundingClientRect().height >= 24));
    if (process.env.CHECK_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-skip-${width}.png` });
    }
    await page.keyboard.press('Enter');
    await page.locator('main:focus').waitFor();
    assert.ok(await page.locator('main').evaluate(el =>
      el.getBoundingClientRect().top >= document.querySelector('header')!.getBoundingClientRect().bottom));
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('main :focus').isVisible());
    await retry.press('Enter');
    const rows = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2 }) });
    await rows.first().waitFor();
    assert.equal(await rows.count(), 10);
    assert.match(await rows.first().innerText(), /2 missing items/);
    assert.match(await rows.first().innerText(), /72% of fields matched/);
    assert.match(await rows.nth(2).innerText(), /Due tomorrow · Dec 30, 2026/);
    assert.match(await rows.nth(2).innerText(), /1 missing item/);
    assert.match(await rows.nth(2).innerText(), /Source needs review/);
    assert.doesNotMatch(await rows.nth(3).innerText(), /matched/);
    assert.equal(await rows.nth(5).getByRole('link').getAttribute('href'), '/scholarships');
    assert.doesNotMatch(await rows.nth(5).innerText(), /Continue draft|matched/);
    assert.match(await rows.nth(8).innerText(), /Deadline passed · Dec 5, 2026/);
    for (const [i, label] of ['Add details', 'Review draft', 'View next steps', 'View details', 'Check status',
      'Check sources', 'Continue draft', 'View status', 'View status', 'View status'].entries()) {
      const link = rows.nth(i).getByRole('link');
      assert.ok((await link.innerText()).startsWith(label), `Expected ${label} for ${records[i].scholarship.title}`);
      if (i !== 5) assert.equal(await link.getAttribute('href'), '/applications/app-' + i + '/review');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CHECK_SCREENSHOTS) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-applications-${width}.png`, fullPage: true });
    }
    await page.getByLabel('Sort applications').selectOption('deadline');
    assert.match(await rows.first().innerText(), /Atlas Fellowship/);
    await page.getByRole('button', { name: /^Submitted/ }).click();
    assert.equal(await rows.count(), 1);
    await page.getByLabel('Filter by status').selectOption('SUBMISSION_FAILED');
    assert.match(await rows.first().innerText(), /Fieldwork Grant/);
    await page.getByRole('searchbox').fill('northfield');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.getByRole('searchbox').fill('NORTHFIELD');
    assert.equal(await rows.count(), 1);
    await page.getByRole('button', { name: 'Refresh applications' }).click();
    await page.getByText('No applications yet').waitFor();
    await page.goto(origin + '/dashboard');
    await page.getByRole('heading', { name: 'Start with a scholarship link' }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const nav = page.getByRole('navigation', { name: 'Dashboard navigation' });
    await page.keyboard.press('Tab');
    assert.ok(await skip.evaluate(el => el === document.activeElement));
    if (width < 1024) {
      const menu = page.getByRole('button', { name: 'Open navigation' });
      await page.keyboard.press('Tab');
      assert.ok(await menu.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'));
      await page.keyboard.press('Enter');
      await nav.waitFor();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      assert.ok(await nav.locator('a:focus').isVisible());
      await page.keyboard.press('Escape');
      await menu.waitFor();
      assert.ok(await menu.evaluate(el => el === document.activeElement));
      assert.equal(await nav.isVisible(), false);
    } else {
      assert.equal(await nav.locator('[aria-current="page"]').getAttribute('href'), '/dashboard');
    }
    assert.deepEqual(unexpected, []);
  });
}

for (const width of orbitWidths) {
  test(`review keeps unsaved answers independent and requires a visible preview at ${width}px`, async t => {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.addInitScript(light => {
      for (const key of ['access_token', 'refresh_token', 'login_revision']) {
        localStorage.setItem('scholaris_' + key, 'fixture');
      }
      if (light) localStorage.setItem('scholaris-theme', 'light');
    }, width === 768);
    const fields = [
      { fieldId: 'name', label: 'Student name', fieldType: 'TEXT', mappedValue: 'Hana Bekele', sourceType: 'PROFILE' },
      { fieldId: 'city', label: 'City', fieldType: 'TEXT', mappedValue: 'Addis Ababa', sourceType: 'PROFILE' },
      { fieldId: 'study', label: 'Field of study', fieldType: 'SELECT', options: ['Mathematics', 'Biology'], mappedValue: 'Mathematics', sourceType: 'USER_INPUT' },
      { fieldId: 'cv', label: 'Curriculum vitae', fieldType: 'FILE', mappedValue: '', sourceType: null },
      { fieldId: 'essay', label: 'Personal statement', fieldType: 'TEXTAREA', mappedValue: 'I want to bring mathematics to students in rural schools.', sourceType: 'AI_DRAFT' },
    ];
    const file = { id: 'private-file-id', name: 'Academic CV.pdf', category: 'CV', sizeBytes: 83500 };
    const outcomes = [
      ['NOT_USED', 0, 0, 'AI was not used.'],
      ['UNAVAILABLE', 2, 0, 'AI matching was unavailable.'],
      ['COMPLETED', 2, 1, 'AI matched 1 of 2 fields.'],
      ['COMPLETED', 2, 2, 'AI matched 2 of 2 fields.'],
    ] as const;
    let matchIndex = 0;
    const writes: string[] = [];
    let preview = false;
    let manual = false;
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      const path = url.pathname.replace('/api/v1/applications/fixture/', '');
      if (req.method() !== 'GET') writes.push(path);
      switch (req.method() + ' ' + path) {
        case 'GET /api/v1/auth/me': return reply(account);
        case 'GET /api/v1/documents': return reply([file]);
        case 'GET submission-status': return reply(null);
        case 'GET review': {
          const missing = !fields[3].mappedValue;
          return reply({ applicationId: 'fixture', status: manual ? 'REQUIRES_MANUAL_ACTION' : missing ? 'WAITING_FOR_INPUT' : 'READY_FOR_REVIEW',
            scholarship: { title: 'Cedar Research Award', providerName: 'Northfield University', deadline: '2027-02-12' },
            portalUrl: manual ? 'https://northfield.example/apply' : undefined,
            summary: { totalFieldsCount: manual ? 0 : 5, filledFieldsCount: missing ? 4 : 5, unresolvedCount: missing ? 1 : 0, canAuthorizeSubmission: preview },
            sections: manual ? [] : [{ name: 'Personal and academic details', pageNumber: 1, fields }],
            attachedDocuments: [], unresolvedMissingItems: missing ? [{ id: 'need-cv', fieldId: 'cv', category: 'DOCUMENT_UPLOAD', prompt: 'Choose the CV you want to include.' }] : [],
            fillStatus: preview ? 'COMPLETED' : null, previewJobId: preview ? 'job' : undefined,
            previewScreenshotUrl: preview ? 'data:image/jpeg;base64,broken' : null });
        }
        case 'PATCH field-mappings': {
          const input = req.postDataJSON();
          const field = fields.find(f => f.fieldId === input.fieldId)!;
          field.mappedValue = input.mappedValue;
          field.sourceType = 'USER_INPUT';
          return reply({});
        }
        case 'PUT missing-info/need-cv':
          fields[3].mappedValue = req.postDataJSON().userResponse;
          return reply({});
        case 'POST match-fields': {
          const [aiStatus, aiEligible, aiMatched] = outcomes[matchIndex++];
          return reply({ matching: { aiStatus, aiEligible, aiMatched, localMatched: 1 }, missingFieldsCount: 1 });
        }
        case 'POST draft-essay': return reply({ essayDraft: 'Check this example before using it.', aiMetrics: { model: 'private fixture' } });
        case 'POST fill': preview = true; return reply({ jobId: 'job' });
        default: return route.abort();
      }
    });
    await page.goto(origin + '/applications/fixture/review');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const cv = page.getByLabel('Curriculum vitae', { exact: true });
    await cv.locator('option', { hasText: file.name }).waitFor({ state: 'attached' });
    await page.getByText(/AI draft · Check facts/).waitFor();
    for (const [, , , message] of outcomes) {
      await button('Run AI Field Match').click();
      const status = page.getByRole('status').filter({ hasText: message });
      await status.waitFor();
      assert.match(await status.innerText(), /Saved information matched 1 field\..*1 required answer is still needed\./);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.CHECK_SCREENSHOTS && message.includes('unavailable')) {
        await status.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/matching-${width}.png` });
      }
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CHECK_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.CHECK_SCREENSHOTS}/orbit-review-${width}.png`, fullPage: true });
    }
    await cv.selectOption(file.id);
    assert.ok(await button('Run AI Field Match').isDisabled());
    const city = page.getByLabel('City', { exact: true });
    await city.fill('Hawassa');
    await page.getByLabel('Student name').fill('Hana B.');
    await button('Save Student name').click();
    await page.getByText('Answer saved.').waitFor();
    assert.equal(await city.inputValue(), 'Hawassa');
    assert.equal(await cv.inputValue(), file.id);
    await button('Save Curriculum vitae').click();
    await button('Download Academic CV.pdf').waitFor();
    assert.equal(fields[3].mappedValue, file.id);
    assert.ok(await button('Preview filled form').isDisabled());
    await button('Save City').click();
    await page.getByText('Answer saved.').waitFor();
    await page.getByText('AI essay assistant').press('Enter');
    await page.getByLabel('Essay prompt').fill('Explain your goals.');
    await button('Generate draft').click();
    await page.getByText(/Draft ready/).waitFor();
    assert.equal(await page.getByLabel(/AI draft · Review/).inputValue(), 'Check this example before using it.');
    assert.equal(await page.getByText('private fixture').count(), 0);
    await button('Preview filled form').click();
    await page.getByText(/Preview unavailable/).waitFor();
    assert.ok(await button('Sign Digital Consent').isDisabled());
    manual = true;
    await button('Refresh status').click();
    await page.getByRole('link', { name: /Open scholarship portal/ }).waitFor();
    assert.equal(await button('Sign Digital Consent').count(), 0);
    assert.deepEqual(writes, [...outcomes.map(() => 'match-fields'), 'field-mappings', 'missing-info/need-cv', 'field-mappings', 'draft-essay', 'fill']);
  });
}
