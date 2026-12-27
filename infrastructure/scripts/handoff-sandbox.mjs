// Executed inside the disposable controller. Never send the control path,
// fixture cookies or browser state to the host or logs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserPool } from './dist/browser/browser-pool.js';
import { CONTROL_ENDPOINT } from './dist/browser/control.js';

assert.equal(process.env.NODE_ENV, 'production');
const pool = new BrowserPool();
const origin = 'https://handoff.example.test';
const protectedUrl = origin + '/application';
const issued = new Set();

async function controlPath() {
  const response = await fetch(CONTROL_ENDPOINT + '/json', { signal: AbortSignal.timeout(5000) });
  assert(response.ok);
  const { wsEndpointPath } = await response.json();
  assert(typeof wsEndpointPath === 'string' && wsEndpointPath.length > 1);
  return wsEndpointPath;
}

async function cleanSession() {
  const session = await pool.createIsolatedContext(10_000);
  const { context, page } = session;
  await context.setOffline(true);
  await context.route('**/*', async route => {
    const req = route.request();
    if (req.method() !== 'GET' || req.url() !== protectedUrl) return route.abort();
    // Old markers remain valid at the simulated provider throughout both
    // replacements. A leaked cookie would grant access to the next student.
    const authorized = issued.has(await req.headerValue('cookie'));
    await route.fulfill({ status: authorized ? 200 : 401, body: '<title>Fixture</title>', contentType: 'text/html' });
  });
  assert((await context.cookies()).length === 0, 'Replacement inherited cookies');
  assert.equal((await page.goto(protectedUrl))?.status(), 401);
  assert(await page.evaluate(async () =>
    localStorage.length === 0 && sessionStorage.length === 0 &&
    (await indexedDB.databases()).length === 0 && (await caches.keys()).length === 0
  ), 'Replacement inherited browser storage');
  return session;
}

async function seed({ context, page }) {
  const marker = randomUUID();
  issued.add('fixture=' + marker);
  await context.addCookies([{ name: 'fixture', value: marker, url: origin, secure: true, httpOnly: true }]);
  assert(await page.evaluate(async value => {
    localStorage.setItem('student', value);
    sessionStorage.setItem('student', value);
    const cache = await caches.open('fixture');
    await cache.put('/profile', new Response(value));
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('fixture', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('profile').put(value, 'student');
      request.onerror = () => reject(new Error('Fixture storage failed'));
      request.onsuccess = () => { request.result.close(); resolve(); };
    });
    return localStorage.getItem('student') === value && sessionStorage.getItem('student') === value &&
      (await (await cache.match('/profile')).text()) === value &&
      (await indexedDB.databases()).some(db => db.name === 'fixture');
  }, marker), 'Fixture storage was not populated');
  assert.equal((await page.reload())?.status(), 200);
}

try {
  let current = await cleanSession();
  for (const mode of ['graceful', 'forced']) {
    const browser = await pool.getBrowser();
    const oldPath = await controlPath();
    await seed(current);
    const disconnected = new Promise(resolve => browser.once('disconnected', resolve));
    console.log('AUTHENTICATED_' + mode);
    await disconnected;
    assert(!browser.isConnected());
    assert(current.page.isClosed());
    await assert.rejects(current.page.reload({ timeout: 3000 }));
    console.log('DISCONNECTED_' + mode);
    const deadline = Date.now() + 120_000;
    while (!existsSync('/tmp/replaced-' + mode)) {
      assert(Date.now() < deadline, 'Sandbox replacement timed out');
      await delay(250);
    }
    assert(await controlPath() !== oldPath, 'Control path was reused');
    current = await cleanSession();
    assert.notEqual(await pool.getBrowser(), browser);
    console.log('Clean replacement verified after ' + mode + ' shutdown.');
  }
  await current.cleanup();
} finally {
  await pool.close();
}
