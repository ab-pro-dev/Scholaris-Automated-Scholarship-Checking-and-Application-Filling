import type { Browser, Page } from 'playwright';

type Mode = 'jwt' | 'cookie';
type RecordState = { login: number; revision: number; phase: 'active' | 'pending' | 'out' | 'uncertain' };
type FixtureWindow = Window & typeof globalThis & {
  beforePublish: () => Promise<void>;
  fixture: {
    read: () => Promise<string>;
    logout: () => void;
    replace: () => Promise<void>;
    signals: string[];
    visible: boolean;
    state: () => RecordState;
  };
};

// This function runs only on the intercepted fixture origin.
function install({ mode, broadcast }: { mode: Mode; broadcast: boolean }) {
  const state = (): RecordState => JSON.parse(localStorage.getItem('coordination')!);
  const write = (value: RecordState) => localStorage.setItem('coordination', JSON.stringify(value));
  if (!localStorage.getItem('coordination')) write({ login: 1, revision: 0, phase: 'active' });
  const channel = broadcast ? new BroadcastChannel('fixture-session') : null;
  let login = state().login;
  let memoryToken = '';
  const signals: string[] = [];
  const fixture = (window as FixtureWindow).fixture = {
    state, signals, visible: state().phase === 'active',
    async read() {
      const before = state();
      // A sibling's refresh does not invalidate this tab's already-issued bearer.
      const valid = () => {
        const current = state();
        return current.login === before.login && ['active', 'pending'].includes(current.phase);
      };
      if (before.login !== login || !valid()) return 'blocked';
      const get = () => fetch('/me', { headers: { Authorization: 'Bearer ' +
        (mode === 'jwt' ? localStorage.getItem('access') : memoryToken) } });
      let response = await get();
      if (response.status === 401) {
        const ready = await navigator.locks.request('fixture-auth', async () => {
          // A queued storage event can arrive after the previous holder released
          // the lock. Wait for its final marker, never start a speculative rotation.
          if (state().phase === 'pending') {
            await new Promise<void>(resolve => {
              const finish = () => {
                clearTimeout(deadline);
                removeEventListener('storage', changed);
                resolve();
              };
              const changed = () => { if (state().phase !== 'pending') finish(); };
              const deadline = setTimeout(finish, 500);
              addEventListener('storage', changed);
              changed();
            });
          }
          const current = state();
          if (current.login !== before.login) return false;
          if (current.phase === 'pending') {
            write({ ...current, phase: 'uncertain' });
            observe();
            return false;
          }
          if (!valid()) return false;
          if (mode === 'jwt' && current.revision !== before.revision) return true;
          write({ ...current, phase: 'pending' });
          const res = await fetch('/refresh', { method: 'POST' }).catch(() => null);
          const token = res?.ok ? await res.text() : '';
          await (window as FixtureWindow).beforePublish();
          if (state().login !== before.login || state().phase !== 'pending') return false;
          if (!token) {
            write({ ...current, phase: 'uncertain' });
            observe();
            return false;
          }
          if (mode === 'jwt') localStorage.setItem('access', token);
          else memoryToken = token;
          write({ ...current, revision: current.revision + 1 });
          return true;
        });
        if (!ready || !valid()) return 'blocked';
        response = await get();
      }
      const data = await response.text();
      if (!response.ok || !valid()) return 'blocked';
      sessionStorage.setItem('profile', data);
      return 'ok';
    },
    logout() {
      // Invalidate the current revision immediately, even during a paused request.
      write({ login: state().login + 1, revision: 0, phase: 'out' });
      localStorage.removeItem('access');
      notify();
    },
    async replace() {
      await navigator.locks.request('fixture-auth', () => {
        write({ login: state().login + 1, revision: 0, phase: 'active' });
        notify();
      });
    },
  };
  function observe() {
    const current = state();
    if (login !== current.login || current.phase === 'out' || current.phase === 'uncertain') {
      memoryToken = '';
      sessionStorage.removeItem('profile');
      fixture.visible = false;
    }
    login = current.login;
  }
  function notify() {
    observe();
    channel?.postMessage('session-changed');
  }
  if (channel) channel.onmessage = event => { signals.push(event.data); observe(); };
  else addEventListener('storage', event => { if (event.key === 'coordination') observe(); });
  addEventListener('pageshow', observe);
}

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

export const read = (page: Page) => page.evaluate(() => (window as FixtureWindow).fixture.read());
export const logout = (page: Page) => page.evaluate(() => (window as FixtureWindow).fixture.logout());
export const replace = (page: Page) => page.evaluate(() => (window as FixtureWindow).fixture.replace());
export const snapshot = (page: Page) => page.evaluate(() => {
  const f = (window as FixtureWindow).fixture;
  return { ...f.state(), signals: f.signals, visible: f.visible,
    cached: sessionStorage.hasOwnProperty('profile'), access: localStorage.getItem('access') };
});

export async function openTabs(browser: Browser, mode: Mode, broadcast = true) {
  const origin = 'https://tabs.example.test';
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const refresh = gate();
  const profile = gate();
  const dispatched = gate();
  const received = gate();
  const publish = gate();
  const reading = gate();
  const calls = { gets: 0, refreshes: 0, unexpected: 0, validCookies: 0 };
  const control = { delayPublish: false, outcome: 'success' as 'success' | 'reject' | 'network', delayProfile: false };
  if (mode === 'cookie') await context.addCookies([{
    name: 'fixture', value: '0', url: origin, httpOnly: true, secure: true, sameSite: 'Strict',
  }]);
  await context.route('**/*', async route => {
    const request = route.request();
    const url = request.url();
    if (url === origin + '/' && request.method() === 'GET') {
      return route.fulfill({ contentType: 'text/html', body: '<title>Isolated auth fixture</title>' });
    }
    if (url === origin + '/me' && request.method() === 'GET') {
      calls.gets++;
      if (request.headers().authorization !== 'Bearer synthetic') return route.fulfill({ status: 401 });
      reading.release();
      if (control.delayProfile) await profile.wait;
      return route.fulfill({ body: 'synthetic-profile' });
    }
    if (url === origin + '/refresh' && request.method() === 'POST') {
      const sequence = ++calls.refreshes;
      if (mode === 'cookie' && await request.headerValue('cookie') === 'fixture=' + (sequence - 1)) {
        calls.validCookies++;
      }
      dispatched.release();
      await refresh.wait;
      if (request.frame().page().isClosed()) return;
      if (control.outcome === 'network') return route.abort();
      if (control.outcome === 'reject') return route.fulfill({ status: 401 });
      return route.fulfill({ body: 'synthetic', headers: mode === 'cookie' ? {
        'set-cookie': 'fixture=' + sequence + '; Secure; HttpOnly; SameSite=Strict; Path=/',
      } : {} });
    }
    calls.unexpected++;
    return route.abort();
  });
  const tab = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    await page.exposeFunction('beforePublish', async () => {
      received.release();
      if (control.delayPublish) await publish.wait;
    });
    await page.goto(origin);
    await page.evaluate(install, { mode, broadcast });
    return page;
  };
  try {
    const a = await tab();
    const b = await tab();
    return { a, b, tab, context, calls, control, refresh, profile, dispatched, reading, received, publish };
  } catch (error) {
    await context.close();
    throw error;
  }
}
