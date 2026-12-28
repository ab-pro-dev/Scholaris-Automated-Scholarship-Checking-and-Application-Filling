// Test-only portal. Chromium stays offline even if an interception fails.
import { randomUUID } from 'node:crypto';
import type { Page, Request, Route } from 'playwright';
import { BrowserPool } from '../src/browser/browser-pool.js';
import { reviewPortal } from '../src/security/handoff-portal-policy.js';

export const portal = 'https://portal.example.test';
export const policy = reviewPortal({
  origin: portal, version: 'fixture-v1', form: '/application',
  steps: [{ path: '/login', field: 'password' }, { path: '/verify', field: 'code' }],
});
export const formUrl = policy.entry;
const loginUrl = portal + '/login';
const verifyUrl = portal + '/verify';

type Response = { status: number; body: string; headers?: Record<string, string> };

export function fixturePortal(pool: BrowserPool, viewerLayout = false) {
  const markers = {
    password: viewerLayout ? randomUUID().slice(0, 10) : randomUUID(),
    code: viewerLayout ? randomUUID().slice(0, 6) : randomUUID(), challenge: randomUUID(),
    session: randomUUID(), value: randomUUID(),
  };
  const writes: string[] = [];
  const denied: string[] = [];
  const authenticated: Array<'login' | 'verify'> = [];
  const failures: Array<'password' | 'code' | 'expired' | 'captcha'> = [];
  let expired = false;
  let captcha = false;
  let redirect: string | undefined;

  function html(body: string, status = 200, marker?: string): Response {
    return {
      status, body: viewerLayout ? `<style>
        body{margin:48px;font:24px system-ui;color:#193453}
        form{width:390px}label,input,button,a{display:block;font:inherit}
        input,button,a{margin-top:16px;padding:14px;border:2px solid #405872;border-radius:8px}
        input{box-sizing:border-box;width:100%}
        button,a{background:#193453;color:white;width:fit-content}
        :focus-visible{outline:4px solid #a45514;outline-offset:4px}
      </style>` + body.replace('<input type="password"', '<label>Test password</label><input type="password"')
        .replace('<input name="code"', '<label>Verification code</label><input name="code"') : body,
      headers: marker ? { 'set-cookie': `fixture=${marker}; Secure; HttpOnly; SameSite=Strict; Path=/` } : {},
    };
  }

  // This counter is downstream of the policy. Record only categories, never
  // request bodies, raw URLs, cookies or page content.
  async function respond(request: Request): Promise<Response> {
    const url = request.url();
    const method = request.method();
    const cookie = await request.headerValue('cookie');
    if (method === 'GET' && url === formUrl) {
      if (cookie !== 'fixture=' + markers.session) {
        return html('<form method="post" action="/login"><input type="password" name="password"><button>Simulate login</button></form>', 401);
      }
      if (redirect) return { status: 307, headers: { location: redirect }, body: '' };
      return html(`<form id="application" method="post" action="/submit">
        <label>Name<input name="student_name" required value="${markers.value}"></label>
        <button>Submit application</button>
      </form>`);
    }
    if (method === 'POST' && url === loginUrl) {
      if (request.postData() !== 'password=' + markers.password) {
        failures.push('password');
        return html('Login failed', 401);
      }
      authenticated.push('login');
      if (captcha) {
        failures.push('captcha');
        return html('<section aria-label="CAPTCHA"><p>Challenge expired</p><button>Retry challenge</button></section>');
      }
      return html('<form method="post" action="/verify"><input name="code" autocomplete="one-time-code"><button>Simulate second factor</button></form>', 200, markers.challenge);
    }
    if (method === 'POST' && url === verifyUrl && cookie === 'fixture=' + markers.challenge) {
      if (expired || request.postData() !== 'code=' + markers.code) {
        failures.push(expired ? 'expired' : 'code');
        return html('Verification failed', 403);
      }
      authenticated.push('verify');
      return html('<a href="/application">Open form</a>', 200, markers.session);
    }
    writes.push(method);
    return html('', 403);
  }

  async function open(revoke: () => void = () => {}, observe?: (page: Page) => void,
    binding = { origin: portal, policy: policy.version }) {
    const session = await pool.createIsolatedContext(10_000);
    if (observe) {
      observe(session.page);
      session.context.on('page', observe);
    }
    let guard: ReturnType<typeof policy.bind>;
    try {
      guard = policy.bind(session.page, binding);
    } catch (error) {
      await session.cleanup();
      throw error;
    }
    let blocked = false;
    let destination = formUrl;
    async function deny(route: Route, reason: string) {
      blocked = true;
      denied.push(reason);
      revoke();
      try {
        await route.abort('blockedbyclient');
      } finally {
        await session.cleanup();
      }
    }
    await session.context.setOffline(true);
    await session.context.route('**/*', async route => {
      const request = route.request();
      if (blocked || !guard.allow(request)) return deny(route, 'request');
      destination = request.url();
      const response = await respond(request);
      // Never expose a redirect to Chromium. Following it could skip routing.
      if (response.status >= 300 && response.status < 400) return deny(route, 'redirect');
      await route.fulfill({ ...response, contentType: 'text/html' });
    });
    // Request routing advances the policy before Chromium commits the new document.
    // Only classify the approved destination once its controls have been parsed.
    async function surface() {
      await session.page.waitForURL(destination, { waitUntil: 'domcontentloaded', timeout: 2000 });
      return guard.surface(session.page.url());
    }
    return { ...session, guard, surface };
  }

  async function expectDenied() {
    const other = await open();
    try {
      if ((await other.context.cookies(portal)).length || (await other.page.goto(formUrl))?.status() !== 401) {
        throw new Error('Unexpected access from a fresh context');
      }
    } finally {
      await other.cleanup();
    }
  }

  return {
    open, expectDenied, writes, denied, authenticated, markers,
    failures,
    requireUnsupportedCaptcha() { captcha = true; },
    expireChallenge() { expired = true; },
    redirectNextForm(destination: string) { redirect = destination; },
  };
}
