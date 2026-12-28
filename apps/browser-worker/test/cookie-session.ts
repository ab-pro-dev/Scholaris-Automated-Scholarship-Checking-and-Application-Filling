// Opt-in only. Build the cookie client for http://127.0.0.1:49173 first.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

const revocation = process.env.HANDOFF_REVOCATION === '1';
const failures = process.env.HANDOFF_FAILURES === '1';
const startup = process.env.HANDOFF_STARTUP === '1';
const concurrency = process.env.HANDOFF_CONCURRENCY === '1';
test(concurrency ? 'concurrent dashboard viewers, cancellation and fresh retry' :
  startup ? 'blocked viewer, interrupted grant, lost reservation response and recovery' :
  failures ? 'login rejection, failed and expired codes, unsupported CAPTCHA, fresh retry and manual fallback' :
  revocation ? 'active viewer revocation and supervised release' : 'cookie sessions, private form read, decline, navigation and revocation', { timeout: 150_000 }, async t => {
  const web = new URL('../../web/', import.meta.url);
  const origin = 'http://127.0.0.1:49172';
  const api = 'http://127.0.0.1:49173';
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
  process.env.POSTGRES_PASSWORD = randomUUID();
  const pg = docker('run', '-d', '--rm', '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_PASSWORD',
    '-p', '127.0.0.1::5432', 'postgres:16-alpine');
  const cleanup: Array<() => unknown> = [() => docker('rm', '-fv', pg)];
  t.after(async () => {
    for (const close of cleanup.reverse()) await close();
  });
  const port = docker('port', pg, '5432/tcp');
  assert.match(port, /^127\.0\.0\.1:\d+$/);
  Object.assign(process.env, {
    NODE_ENV: 'test', AUTH_SESSION_MODE: 'cookie', CORS_ORIGIN: origin, TURNSTILE_SECRET_KEY: '',
    JWT_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(), REDIS_URL: 'redis://127.0.0.1:1',
    DATABASE_URL: `postgresql://postgres:${process.env.POSTGRES_PASSWORD}@${port}/postgres`,
  });
  const next = createRequire(new URL('package.json', web)).resolve('next/dist/bin/next');
  const server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', '49172'], {
    cwd: web, env: { PATH: process.env.PATH, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let ready = false;
  cleanup.push(() => server.kill());
  server.stdout.on('data', chunk => { if (chunk.toString().includes('Ready in')) ready = true; });
  const { buildApp } = await import('../../api/src/app.js');
  const app = await buildApp();
  cleanup.push(() => app.close());
  const { mountPilot } = await import('./reserved-viewer.js');
  const root = await mkdtemp(join(tmpdir(), 'scholaris-pilot-'));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const { startGateway } = await import('./viewer-gateway.js');
  const gateway = await startGateway(root);
  cleanup.push(() => gateway.close());
  const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined,
    args: ['--ignore-certificate-errors-spki-list=' + gateway.pin] });
  cleanup.push(() => browser.close());
  for (let i = 0; i < 80; i++) {
    if (ready) {
      try { docker('exec', pg, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'); break; }
      catch { /* PostgreSQL is still starting. */ }
    }
    await delay(250);
  }
  assert.ok(ready && server.exitCode === null);
  execFileSync('pnpm', ['--filter', '@scholaris/database', 'db:deploy'], { cwd: new URL('../../../', import.meta.url) });
  const exerciseViewer = await mountPilot(app, root, gateway);
  await app.listen({ host: '127.0.0.1', port: 49173 });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(8000);
  await context.route('**/*', route => [origin, api, gateway.origin].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const page = await context.newPage();
  const email = randomUUID() + '@example.test';
  const password = 'Fixture9!' + randomUUID();
  await page.goto(origin + '/register');
  await page.fill('#register-first-name', 'Test');
  await page.fill('#register-last-name', 'Student');
  await page.fill('#register-email', email);
  await page.fill('#register-password', password);
  const created = page.waitForResponse(r => r.url() === api + '/api/v1/auth/register' && r.request().method() === 'POST');
  await page.click('form button[type=submit]');
  const response = await created;
  assert.equal(response.status(), 201);
  assert.equal(response.headers()['cache-control'], 'no-store');
  const { tokens } = (await response.json()).data;
  assert.deepEqual(Object.keys(tokens).sort(), ['accessToken', 'expiresIn', 'sessionId']);
  const cookie = async () => (await context.cookies(api)).find(c => c.name === '__Host-scholaris-refresh');
  const initial = await cookie();
  assert.ok(initial?.httpOnly && initial.secure && initial.sameSite === 'Strict' && initial.path === '/');
  await page.getByText(email, { exact: true }).first().waitFor();
  assert.ok(await page.evaluate(() => !document.cookie.includes('scholaris-refresh') &&
    !['scholaris_user', 'scholaris_access_token', 'scholaris_refresh_token'].some(k => localStorage.getItem(k))));
  const me = async (access = tokens.accessToken) => (await app.inject({ url: '/api/v1/auth/me',
    headers: { authorization: 'Bearer ' + access } })).statusCode;
  assert.equal(await me(), 200);
  const claims = app.jwt.verify<{ sub: string }>(tokens.accessToken);
  assert.equal(await me(app.jwt.sign({ sub: claims.sub, role: 'STUDENT', email })), 401);
  const admin = () => app.inject({ url: '/api/v1/admin/metrics',
    headers: { authorization: 'Bearer ' + tokens.accessToken } });
  assert.equal((await admin()).statusCode, 403);
  for (const headers of [{ origin }, { origin: 'https://untrusted.example', 'x-scholaris-session': 'cookie' }]) {
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers,
      payload: { sessionId: tokens.sessionId } })).statusCode, 403);
  }
  const sibling = await context.newPage();
  await Promise.all([page.reload(), sibling.goto(origin + '/dashboard')]);
  for (const tab of [page, sibling]) await tab.getByText(email, { exact: true }).first().waitFor();
  const renewed = await cookie();
  assert.ok(renewed && renewed.value !== initial.value);
  await page.getByText('Sign Out', { exact: true }).first().click();
  await Promise.all([page.waitForURL(origin + '/login'), sibling.waitForURL(origin + '/login')]);
  assert.equal(await me(), 401);
  assert.equal((await admin()).statusCode, 401);
  assert.ok(!await cookie());
  const signIn = async () => {
    await page.fill('#login-email', email);
    await page.fill('#login-password', password);
    const loggedIn = page.waitForResponse(r => r.url() === api + '/api/v1/auth/login' && r.request().method() === 'POST');
    await page.click('form button[type=submit]');
    await page.getByText(email, { exact: true }).first().waitFor();
    assert.equal(await me(), 401);
    assert.ok(await cookie());
    return (await (await loggedIn).json()).data.tokens.accessToken;
  };
  const passwordAccess = await signIn();
  if (concurrency) return exerciseViewer(browser, passwordAccess, page, 'concurrency');
  if (startup) {
    // Independent cookie-mode logins without replacing the dashboard's cookie.
    const independent = async (path: string, payload: object) => {
      const result = await app.inject({ method: 'POST', url: '/api/v1/auth/' + path,
        headers: { origin, 'x-scholaris-session': 'cookie' }, payload });
      assert.ok([200, 201].includes(result.statusCode));
      return result.json().data.tokens.accessToken as string;
    };
    const otherLogin = await independent('login', { email, password });
    const otherStudent = await independent('register', { firstName: 'Other', lastName: 'Student',
      email: randomUUID() + '@example.test', password });
    assert.equal(await me(otherLogin), 200);
    assert.equal(await me(otherStudent), 200);
    return exerciseViewer(browser, passwordAccess, page, { otherLogin, otherStudent });
  }
  if (failures) return exerciseViewer(browser, passwordAccess, page, 'failures');
  if (revocation) {
    await exerciseViewer(browser, passwordAccess, page, 'authority');
    t.diagnostic('Relay authorization outage passed');
    await sibling.goto(origin + '/dashboard');
    await sibling.getByText(email, { exact: true }).first().waitFor();
    await exerciseViewer(browser, passwordAccess, page, async () => {
      await sibling.getByText('Sign Out', { exact: true }).first().click();
      await page.waitForURL(origin + '/login');
      assert.equal(await me(passwordAccess), 401);
    });
    t.diagnostic('Cross-tab logout passed');
    const priorAccess = await signIn();
    await exerciseViewer(browser, priorAccess, page, async id => {
      const result = await context.request.post(api + '/api/v1/auth/register', {
        headers: { origin, 'x-scholaris-session': 'cookie' },
        data: { firstName: 'Second', lastName: 'Student', email: randomUUID() + '@example.test', password },
      });
      assert.equal(result.status(), 201);
      const other = (await result.json()).data.tokens.accessToken;
      assert.equal(await me(priorAccess), 401);
      assert.equal(await me(other), 200);
      assert.equal((await app.inject({ url: '/api/v1/handoffs/' + id,
        headers: { authorization: 'Bearer ' + other } })).statusCode, 403);
    });
    t.diagnostic('Account replacement passed');
    await context.clearCookies();
    await page.goto(origin + '/login');
    const activeAccess = await signIn();
    await exerciseViewer(browser, activeAccess, page, async () => {
      await app.prisma.user.update({ where: { id: claims.sub }, data: { disabledAt: new Date() } });
      assert.equal(await me(activeAccess), 401);
    });
    t.diagnostic('Disabled account passed');
    return;
  }
  await exerciseViewer(browser, passwordAccess, page, 'end');
  await exerciseViewer(browser, passwordAccess, page, 'decline');
  await exerciseViewer(browser, passwordAccess, page);
  await page.route('**/api/v1/auth/logout', route => route.abort());
  await page.getByText('Sign Out', { exact: true }).first().click();
  await page.getByText(/Server sign-out is unconfirmed/).waitFor();
  assert.ok(await cookie());
  await page.unroute('**/api/v1/auth/logout');
  await page.getByRole('button', { name: 'Retry sign-out' }).click();
  await page.getByText(/Server sign-out is unconfirmed/).waitFor({ state: 'hidden' });
  assert.ok(!await cookie());

  const post = (path: string, payload: object, credential = '') => app.inject({
    method: 'POST', url: '/api/v1/auth/' + path, payload,
    headers: { origin, 'x-scholaris-session': 'cookie', cookie: credential },
  });
  const first = await post('login', { email, password });
  const prior = first.json().data.tokens;
  const replacement = await post('login', { email, password }, String(first.headers['set-cookie']).split(';')[0]);
  assert.equal(await me(prior.accessToken), 401);
  const current = replacement.json().data.tokens;
  await exerciseViewer(browser, current.accessToken);
  const credential = String(replacement.headers['set-cookie']).split(';')[0];
  assert.equal(await me(current.accessToken), 200);
  assert.equal((await post('logout', { sessionId: prior.sessionId }, credential)).statusCode, 401);
  assert.equal((await post('refresh', { refreshToken: 'legacy' }, credential)).statusCode, 400);
  const refresh = () => post('refresh', { sessionId: current.sessionId }, credential);
  const rotated = await refresh();
  assert.equal(rotated.statusCode, 200);
  assert.equal((await refresh()).statusCode, 401);
  assert.equal(await me(rotated.json().data.accessToken), 401);
});
