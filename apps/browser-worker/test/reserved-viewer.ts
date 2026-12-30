import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Browser, Page } from 'playwright';
import type { ReadSupervisor } from '../../api/src/modules/automation/handoff-reservations.js';
import type { buildApp } from '../../api/src/app.js';
import { handoffRoutes } from '../../api/src/modules/automation/handoff.routes.js';
import { HandoffReservations } from '../../api/src/modules/automation/handoff-reservations.js';
import { PilotSupervisor } from '../src/browser/supervised-browser.js';
import { HandoffRelay } from '../src/security/handoff-relay.js';
import { fixturePortal, formUrl, portal, policy as reviewed } from './handoff-portal.js';

import type { Gateway } from './viewer-gateway.js';
import { raceViewers } from './viewer-concurrency.js';
import { connectViewer } from './viewer-client.js';
import { setTimeout as delay } from 'node:timers/promises';

type Interruption = 'authority' | ((reservationId: string) => Promise<void>);
function latch() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

// The viewer can reach only the loopback gateway. The synthetic portal stays offline.
export async function mountPilot(app: Awaited<ReturnType<typeof buildApp>>, root: string, gateway: Gateway) {
  const viewerOrigin = gateway.origin;
  app.decorate('pilotViewer', viewerOrigin);
  assert.equal(process.env.NODE_ENV, 'test');
  const db = app.prisma;
  const reservations = new HandoffReservations(db, new Map([[formUrl, reviewed.version]]), viewerOrigin);
  const supervisor = new PilotSupervisor(root);
  assert.notEqual(await reservations.recoverAbandoned(id => supervisor.destroyed(id)), 'quarantined');
  let active: ReadSupervisor | undefined;
  await app.register(handoffRoutes(reservations, {
    read: (id, policy) => active!.read(id, policy),
    destroy: id => active!.destroy(id),
  }));
  return async (browser: Browser, access: string, dashboard?: Page,
    action: 'end' | 'decline' | 'read' | 'failures' | 'concurrency' | { otherLogin: string; otherStudent: string } | Interruption = 'read') => {
    const interrupt = typeof action === 'function' || action === 'authority';
    const exited = latch();
    const acknowledge = latch();
    let authorityDown = false;
    const decline = action === 'decline';
    const { sub } = app.jwt.verify<{ sub: string }>(access);
    const application = await db.application.create({ data: {
      user: { connect: { id: sub } }, status: 'REQUIRES_MANUAL_ACTION',
      scholarship: { create: { title: 'Fixture', providerName: 'Test', websiteUrl: formUrl, verificationStatus: 'VERIFIED' } },
    } });
    const job = await db.automationJob.create({ data: {
      applicationId: application.id, type: 'EXTRACT_FORM', status: 'ACTIVE',
    } });
    const pause = await db.browserSession.create({ data: {
      applicationId: application.id, jobId: job.id, workerId: 'fixture', sessionStatus: 'PAUSED_FOR_USER',
    } });
    // Keep independent API assertions out of the real browser's rate-limit bucket.
    const call = (method: 'GET' | 'POST' | 'DELETE', path: string, payload?: object, token = access) =>
      app.inject({ method, remoteAddress: '192.0.2.1', url: '/api/v1/' + path,
        headers: { authorization: 'Bearer ' + token }, payload });
    const reserve = (requestId = randomUUID()) => call('POST', 'applications/' + application.id + '/handoffs',
      { requestId, pauseId: pause.id, consent: true });
    assert.throws(() => reservations.openConnection(portal));
    let viewer: Page | undefined;
    const start = async (assignment: string, disconnect: () => void) => {
      const { expiresAt, origin, policy } = await db.handoffReservation.findUniqueOrThrow({ where: { assignment } });
      const watch = await supervisor.start(assignment, expiresAt);
      const pool = watch.pool;
      const fixture = fixturePortal(pool, true);
      try {
        const { page, surface: classify } = await fixture.open(undefined, undefined, { origin, policy });
        await page.goto(formUrl);
        const relay = new HandoffRelay(page, assignment, {
          authorize: (id, op) => {
            const check = async () => {
              if (authorityDown) throw new Error('Test authority unavailable');
              await reservations.authorize(id, op);
            };
            return op === 'heartbeat' ? watch.renew(check) : check();
          },
          async end(id, reason) {
            disconnect();
            await reservations.end(id, reason);
            await watch.destroy(id).catch(() => {});
            if (await supervisor.destroyed(id)) {
              if (interrupt) {
                exited.release();
                await acknowledge.wait;
              }
              await reservations.destroyed(id);
            }
          },
        }, async () => {
          const surface = await classify();
          if (surface === 'deny') return 'deny';
          if (surface === 'form') return await page.locator('form#application').count() === 1 ? 'form' : 'deny';
          return await page.locator('input[name=password],input[name=code],a[href="/application"]').count() === 1
            ? 'challenge' : 'deny';
        }, async () => { /* The gateway sends frozen or closes the socket to blank the viewer. */ });
        return { assignment, watch, pool, fixture, page, relay };
      } catch (error) {
        await watch.destroy(assignment);
        throw error;
      }
    };
    let session: Awaited<ReturnType<typeof start>> | undefined;
    let attachments = 0;
    gateway.open = origin => {
      const connection = reservations.openConnection(origin);
      return {
        ...connection,
        async attach(token, disconnect) {
          const { assignment } = await connection.attach(token);
          attachments++;
          try {
            session = await start(assignment, disconnect);
            return session.relay;
          } catch (error) {
            await reservations.end(assignment, 'DISCONNECTED');
            if (await supervisor.destroyed(assignment)) await reservations.destroyed(assignment);
            throw error;
          }
        },
      };
    };
    try {
      let id: string;
      let grant: string | undefined;
      const notice = dashboard ? await db.notification.create({ data: { userId: sub, type: 'ACTION_REQUIRED',
        title: 'Fixture', message: 'Fixture', linkUrl: '/automation/sessions/' + pause.id } }) : undefined;
      if (dashboard) {
        await dashboard.goto(new URL('/applications/' + application.id + '/review', dashboard.url()).href);
        const open = dashboard.getByRole('button', { name: 'Open private viewer' });
        await open.waitFor();
        if (process.env.CHECK_SCREENSHOTS) await dashboard.screenshot({ path: process.env.CHECK_SCREENSHOTS + '/launch.png' });
        if (action === 'concurrency') {
          return await raceViewers(dashboard, db, application.id, supervisor, async (assignment, expected) => {
            assert.equal(attachments, expected);
            assert.ok(session);
            assert.equal(session.assignment, assignment);
            assert.deepEqual(session.fixture.writes, []);
            await session.pool.close();
          });
        }
        if (typeof action === 'object') {
          const fallback = dashboard.getByRole('link', { name: 'Open scholarship portal (new tab)' });
          const rows = () => db.handoffReservation.findMany({ where: { applicationId: application.id } });
          const checkFallback = async () => {
            await open.waitFor();
            await fallback.waitFor();
            assert.equal(await fallback.getAttribute('href'), formUrl);
            assert.equal(await fallback.getAttribute('rel'), 'noopener noreferrer');
            assert.equal(session, undefined);
            assert.equal(await db.applicationField.count({ where: { applicationId: application.id } }), 0);
          };
          // Simulate the browser refusing exactly one user-initiated popup.
          await dashboard.evaluate(() => {
            const original = window.open;
            window.open = () => { window.open = original; return null; };
          });
          await open.press('Enter');
          await dashboard.getByRole('status').filter({ hasText: 'Allow pop-ups' }).waitFor();
          assert.equal((await rows()).length, 0);
          await checkFallback();

          // The API issues a real grant, but the pending socket disappears before delivery.
          const pending = dashboard.waitForEvent('popup');
          const grantPath = '**/api/v1/handoffs/*/grant';
          let issued = 0;
          await dashboard.route(grantPath, async route => {
            if (route.request().method() !== 'POST') return route.fallback();
            const response = await route.fetch();
            issued = response.status();
            gateway.disconnectViewers();
            await route.fulfill({ response });
          });
          const cancelled = dashboard.waitForResponse(r => r.request().method() === 'DELETE' &&
            r.url().includes('/api/v1/handoffs/'));
          await open.press('Enter');
          assert.ok((await cancelled).ok());
          assert.ok((await pending).isClosed());
          await dashboard.unroute(grantPath);
          assert.equal(issued, 200);
          const [unused] = await rows();
          assert.ok(unused.state === 'ENDED' && unused.reason === 'CANCELLED' && unused.releasedAt);
          await checkFallback();

          const reservePath = '**/api/v1/applications/*/handoffs';
          const path = 'applications/' + application.id + '/handoffs';
          async function loseResponse(page: Page, blockCleanup: boolean) {
            const before = (await rows()).length;
            let posted = 0;
            let cleanup = 0;
            await page.route(reservePath, async route => {
              if (route.request().method() === 'DELETE') {
                cleanup++;
                return blockCleanup ? route.abort() : route.fallback();
              }
              if (route.request().method() !== 'POST') return route.fallback();
              const response = await route.fetch();
              if (response.status() === 201) posted++;
              await route.abort();
            });
            const abandoned = page.waitForEvent('popup');
            await open.press('Enter');
            const child = await abandoned;
            if (!child.isClosed()) await child.waitForEvent('close');
            await page.getByRole('status').filter({ hasText: 'The connection ended' }).waitFor();
            await checkFallback();
            await page.unroute(reservePath);
            assert.equal(posted, 1);
            assert.equal(cleanup, 1);
            assert.equal((await rows()).length, before + 1);
          }
          await loseResponse(dashboard, false);
          const recovered = (await rows()).find(row => row.id !== unused.id);
          assert.ok(recovered?.releasedAt && recovered.reason === 'CANCELLED');
          const repeated = { requestId: recovered.requestId, pauseId: pause.id };
          assert.equal((await call('DELETE', path, repeated)).statusCode, 200);
          assert.equal((await call('DELETE', path, { ...repeated, consent: true })).statusCode, 400);

          // A late success while cleanup is pending must never request a viewer grant.
          const created = latch();
          const cleaning = latch();
          const releaseCleanup = latch();
          let grants = 0;
          await dashboard.route(grantPath, route => {
            if (route.request().method() === 'POST') grants++;
            return route.fallback();
          });
          await dashboard.route(reservePath, async route => {
            if (route.request().method() === 'POST') {
              const response = await route.fetch();
              created.release();
              await cleaning.wait;
              return route.fulfill({ response });
            }
            if (route.request().method() === 'DELETE') {
              cleaning.release();
              await releaseCleanup.wait;
            }
            return route.fallback();
          });
          try {
            await open.press('Enter');
            assert.ok(await Promise.race([created.wait.then(() => true), delay(8000, false, { ref: false })]));
            const closed = dashboard.waitForResponse(r => r.request().method() === 'DELETE' &&
              r.url().includes('/api/v1/handoffs/'));
            await dashboard.getByRole('button', { name: 'End session' }).press('Enter');
            assert.ok((await closed).ok());
            assert.equal(grants, 0);
          } finally {
            cleaning.release();
            releaseCleanup.release();
          }
          await checkFallback();
          await dashboard.unroute(grantPath);
          await dashboard.unroute(reservePath);
          assert.ok((await rows()).every(row => row.releasedAt));

          // Block cleanup as well to preserve coverage of expiry as the final fallback.
          await loseResponse(dashboard, true);
          const orphan = (await rows()).find(row => row.state === 'RESERVED');
          assert.ok(orphan && !orphan.releasedAt);
          const match = { requestId: orphan.requestId, pauseId: pause.id };
          for (const token of [action.otherStudent, action.otherLogin]) {
            const result = await call('DELETE', path, match, token);
            assert.equal(result.statusCode, 200);
            assert.deepEqual(result.json().data, { processed: true });
          }
          await call('DELETE', path, repeated);
          await call('DELETE', path, { ...match, pauseId: randomUUID() });
          await call('DELETE', 'applications/' + randomUUID() + '/handoffs', match);
          assert.equal((await reserve()).statusCode, 409);
          // Advance only this unused fixture's deadline in disposable PostgreSQL.
          await db.handoffReservation.update({ where: { id: orphan.id }, data: { expiresAt: new Date(0) } });
          const expired = (await call('GET', 'handoffs/' + orphan.id)).json().data;
          assert.equal(expired.state, 'ENDED');
          assert.equal(expired.reason, 'EXPIRED');
          assert.ok((await rows()).every(row => row.releasedAt));
          await checkFallback();
        }
        const popup = dashboard.waitForEvent('popup');
        // Reject forged events even when one or two handshake attributes match.
        await dashboard.evaluate(() => {
          const controller = new AbortController();
          window.addEventListener('message', event => {
            if (event.data?.type !== 'pending') return;
            controller.abort();
            const data = { ...event.data, connectionId: crypto.randomUUID() };
            const init = { source: event.source, origin: event.origin, data };
            window.dispatchEvent(new MessageEvent('message', { ...init, source: window }));
            window.dispatchEvent(new MessageEvent('message', { ...init, origin: 'https://other.invalid' }));
            window.dispatchEvent(new MessageEvent('message', { ...init, data: { ...data, nonce: crypto.randomUUID() } }));
          }, { capture: true, signal: controller.signal });
        });
        const reservation = dashboard.waitForResponse(r => r.url().endsWith('/handoffs') && r.request().method() === 'POST');
        await open.press('Enter');
        viewer = await popup;
        id = (await (await reservation).json()).data.id;
        await viewer.locator('img[data-frame="0"]').waitFor();
        assert.equal(await viewer.evaluate(() => window.opener), null);
        assert.deepEqual(await viewer.context().cookies(viewerOrigin), []);
        assert.equal(viewer.url(), viewerOrigin + '/');
        if (typeof action === 'object') {
          const current = await db.handoffReservation.findUniqueOrThrow({ where: { id } });
          assert.equal((await call('DELETE', 'applications/' + application.id + '/handoffs',
            { requestId: current.requestId, pauseId: pause.id })).statusCode, 200);
          assert.equal((await db.handoffReservation.findUniqueOrThrow({ where: { id } })).state, 'INTERACTIVE');
        }
        if (interrupt) {
          assert.ok(session);
          const { assignment, relay, page, fixture } = session;
          const row = () => db.handoffReservation.findUniqueOrThrow({ where: { id } });
          assert.equal((await row()).state, 'INTERACTIVE');
          assert.equal(await supervisor.destroyed(assignment), false);
          if (action === 'authority') authorityDown = true;
          else await action(id);
          const stopped = await Promise.race([exited.wait.then(() => true), delay(8000, false, { ref: false })]);
          assert.ok(stopped, 'Browser did not stop after revocation');
          assert.ok(page.isClosed() && await supervisor.destroyed(assignment));
          if (!viewer.isClosed()) await viewer.locator('img[src]').waitFor({ state: 'detached' });
          const blocked = await row();
          assert.equal(blocked.state, 'ENDED');
          assert.equal(blocked.releasedAt, null);
          await assert.rejects(relay.exchange({ type: 'key', key: 'a', sequence: 1 }));
          await assert.rejects(reservations.authorize(assignment));
          const confirmation = await call('POST', 'handoffs/' + id + '/confirm',
            { version: blocked.version, consent: true });
          assert.ok([401, 403].includes(confirmation.statusCode));
          if (action === 'authority') assert.equal((await reserve()).statusCode, 409);
          acknowledge.release();
          for (let i = 0; i < 50 && !(await row()).releasedAt; i++) await delay(50);
          assert.ok((await row()).releasedAt);
          assert.equal(await db.applicationField.count({ where: { applicationId: application.id } }), 0);
          assert.equal((await db.application.findUniqueOrThrow({ where: { id: application.id } })).userApprovedAt, null);
          assert.deepEqual(fixture.writes, []);
          return;
        }
        if (action === 'failures') {
          const fallback = dashboard.getByRole('link', { name: 'Open scholarship portal (new tab)' });
          for (const failure of ['password', 'code', 'expired', 'captcha'] as const) {
            assert.ok(session);
            const { page, fixture, assignment, relay } = session;
            const current = viewer;
            let frame = 0;
            const key = async (value: string) => {
              await current.keyboard.press(value);
              await current.locator('img[data-frame="' + ++frame + '"]').waitFor();
            };
            const type = async (name: string, text: string) => {
              await key('Tab');
              assert.ok(await page.locator('input[name=' + name + ']:focus-visible').count());
              for (const value of text) await key(value);
            };
            await type('password', failure === 'password' ? 'wrong' : fixture.markers.password);
            if (failure === 'captcha') fixture.requireUnsupportedCaptcha();
            else if (failure !== 'password') {
              await key('Enter');
              await type('code', failure === 'code' ? 'wrong' : fixture.markers.code);
              if (failure === 'expired') fixture.expireChallenge();
            }
            await current.keyboard.press('Enter');
            await dashboard.getByRole('status').filter({ hasText: 'The connection ended' }).waitFor();
            assert.deepEqual(fixture.failures, [failure]);
            assert.deepEqual(fixture.authenticated, failure === 'password' ? [] : ['login']);
            assert.deepEqual(fixture.writes, []);
            await assert.rejects(relay.exchange({ type: 'key', key: 'Enter', sequence: frame + 2 }));
            const row = () => db.handoffReservation.findUniqueOrThrow({ where: { id } });
            for (let i = 0; i < 80 && !(await row()).releasedAt; i++) await delay(50);
            const ended = await row();
            assert.ok(ended.releasedAt && ended.state === 'ENDED' && await supervisor.destroyed(assignment));
            assert.equal((await call('POST', 'handoffs/' + id + '/confirm',
              { version: ended.version, consent: true })).statusCode, 403);
            assert.equal(await db.applicationField.count({ where: { applicationId: application.id } }), 0);
            assert.equal((await db.application.findUniqueOrThrow({ where: { id: application.id } })).userApprovedAt, null);
            await open.focus();
            await dashboard.keyboard.press('Tab');
            assert.ok(await fallback.evaluate(el => document.activeElement === el));
            assert.equal(await fallback.getAttribute('href'), formUrl);
            assert.equal(await fallback.getAttribute('rel'), 'noopener noreferrer');
            await session.pool.close();
            const nextPopup = dashboard.waitForEvent('popup');
            const nextReservation = dashboard.waitForResponse(r => r.url().endsWith('/handoffs') && r.request().method() === 'POST');
            await dashboard.keyboard.press('Shift+Tab');
            await dashboard.keyboard.press('Enter');
            viewer = await nextPopup;
            id = (await (await nextReservation).json()).data.id;
            await viewer.locator('img[data-frame="0"]').waitFor();
            assert.notEqual(id, ended.id);
            assert.notEqual(session.assignment, assignment);
            assert.deepEqual(await session.page.context().cookies(portal), []);
            assert.ok(await session.page.locator('input[name=password]').isVisible());
          }
        }
        if (action === 'end' || action === 'failures' || typeof action === 'object') {
          await viewer.keyboard.press('Escape');
          await viewer.keyboard.press('Enter');
          const row = () => db.handoffReservation.findUniqueOrThrow({ where: { id } });
          for (let i = 0; i < 100 && !(await row()).releasedAt; i++) await dashboard.waitForTimeout(100);
          assert.ok((await row()).releasedAt);
          assert.equal((await row()).state, 'ENDED');
          assert.equal(await db.applicationField.count({ where: { applicationId: application.id } }), 0);
          return;
        }
        if (process.env.CHECK_SCREENSHOTS) {
          await viewer.setViewportSize({ width: decline ? 390 : 1080, height: 800 });
          await viewer.screenshot({ path: process.env.CHECK_SCREENSHOTS + '/viewer-' + decline + '.png' });
        }
      } else {
        const key = randomUUID();
        const [a, b] = await Promise.all([reserve(key), reserve(key)]);
        assert.equal(a.statusCode, 201);
        id = a.json().data.id;
        assert.equal(b.json().data.id, id);
        const { version } = a.json().data;
        viewer = await browser.newPage({ serviceWorkers: 'block' });
        const connectionId = await connectViewer(viewer, gateway);
        const issuePath = 'handoffs/' + id + '/grant';
        assert.equal((await call('POST', issuePath, { version })).statusCode, 400);
        const issue = await call('POST', issuePath, { version, connectionId });
        assert.equal(issue.headers['cache-control'], 'no-store');
        grant = issue.json().data.grant;
      }
      const path = 'handoffs/' + id;
      const status = async () => (await call('GET', path)).json().data;
      assert.equal((await reserve()).statusCode, 409);
      assert.equal((await call('POST', 'automation/sessions/' + pause.id + '/resume', { userConfirmed: true })).statusCode, 400);
      assert.equal((await call('POST', 'automation/sessions/' + pause.id + '/abort')).statusCode, 400);
      let sequence = 0;
      const target = viewer;
      const send = async (event?: { type: string; key: string }, last = false) => {
        if (dashboard) {
          if (!event) return true;
          await target.keyboard.press(event.key);
          if (last) {
            await dashboard.getByRole('heading', { name: 'Read the application form?' }).waitFor()
              .catch(async error => { console.error('Expected frozen, found', (await status())?.state); throw error; });
            return false;
          }
          await target.locator('img[data-frame="' + ++sequence + '"]').waitFor();
          return true;
        }
        return target.evaluate(message => {
          const bridge = window as Window & { exchange?: (data: unknown) => Promise<boolean> };
          if (!bridge.exchange) throw new Error('Viewer unavailable');
          return bridge.exchange(message);
        }, event ? { type: 'input', revision: 1, event: { ...event, sequence: ++sequence } }
          : { type: 'attach', grant });
      };
      assert.ok(await send());
      assert.ok(session);
      const { page, relay, pool, fixture, watch } = session;
      for (const text of [fixture.markers.password, fixture.markers.code]) {
        await send({ type: 'key', key: 'Tab' });
        for (const key of text) await send({ type: 'key', key });
        await send({ type: 'key', key: 'Enter' });
      }
      await send({ type: 'key', key: 'Tab' });
      assert.equal(await send({ type: 'key', key: 'Enter' }, true), false);
      const frozen = await status();
      assert.equal(frozen.state, 'FROZEN');
      if (!viewer.isClosed()) assert.equal(await viewer.locator('img').getAttribute('src'), null);
      await assert.rejects(relay.exchange({ type: 'key', key: 'Enter', sequence: ++sequence }));
      assert.deepEqual(fixture.writes, []);
      assert.deepEqual(fixture.authenticated, ['login', 'verify']);
      const fields = () => db.applicationField.findMany({ where: { applicationId: application.id } });
      const sandbox = await pool.getBrowser();
      let reads = 0;
      active = {
        async read(id, policy) {
          assert.equal(policy, reviewed.version);
          reads++;
          return relay.readOnce(id, formUrl);
        },
        async destroy(id) {
          assert.equal((await fields()).length, 0);
          const destroySandbox = async () => {
            try {
              await watch.destroy(id);
            } catch (error) {
              // Cancellation can revoke the heartbeat before the stop request arrives.
              const row = await db.handoffReservation.findUnique({ where: { assignment: id } });
              if (id !== session?.assignment || row?.reason !== 'CANCELLED' ||
                  !await supervisor.destroyed(id)) throw error;
            }
          };
          try {
            await relay.closeAfterRead(id);
          } catch (closeError) {
            try {
              await destroySandbox();
            } catch (destroyError) {
              throw new AggregateError([closeError, destroyError], 'Relay and sandbox cleanup failed');
            }
            throw closeError;
          }
          await destroySandbox();
          assert.ok(page.isClosed() && !sandbox.isConnected());
        },
      };
      const confirm = (consent: boolean, version = frozen.version) =>
        call('POST', path + '/confirm', { consent, version });
      assert.equal((await confirm(false)).statusCode, 400);
      assert.equal((await confirm(true, frozen.version - 1)).statusCode, 403);
      assert.equal(reads, 0);
      if (dashboard) {
        assert.ok(notice);
        const button = dashboard.getByRole('button', { name: decline ? 'Close without reading' : 'Read form fields once' });
        await button.waitFor();
        if (decline) {
          const closed = dashboard.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'DELETE');
          await button.press('Enter');
          assert.equal((await closed).status(), 200);
          assert.equal((await status()).reason, 'CANCELLED');
          assert.equal(reads, 0);
          assert.ok(!sandbox.isConnected());
          assert.equal((await fields()).length, 0);
          assert.deepEqual(fixture.writes, []);
          return;
        }
        if (process.env.CHECK_SCREENSHOTS) {
          await dashboard.screenshot({ path: process.env.CHECK_SCREENSHOTS + '/confirm.png' });
        }
        const response = dashboard.waitForResponse(r => r.url().endsWith(path + '/confirm') && r.request().method() === 'POST');
        await button.press('Enter');
        assert.equal((await response).status(), 200);
        await dashboard.getByText(/Matching the form to your saved profile/).waitFor();
        assert.equal((await status()).state, 'COMPLETE');
        assert.equal(reads, 1);
        assert.equal((await confirm(true)).statusCode, 403);
        assert.equal((await fields()).length, 1);
        const [field] = await fields();
        assert.equal(field.fieldKey, 'student_name');
        assert.equal(field.options, null);
        assert.equal(field.label, 'Name');
        assert.equal((await db.notification.findUniqueOrThrow({ where: { id: notice.id } })).isRead, true);
        assert.equal((await db.automationJob.findUniqueOrThrow({ where: { id: job.id } })).status, 'COMPLETED');
        assert.equal((await db.application.findUniqueOrThrow({ where: { id: application.id } })).userApprovedAt, null);
      } else {
        await page.reload();
        assert.equal((await confirm(true)).statusCode, 403);
        assert.equal((await status()).state, 'ENDED');
        assert.equal((await fields()).length, 0);
      }
      assert.deepEqual(fixture.writes, []);
      assert.ok(!sandbox.isConnected());
      assert.equal(await db.automationJob.count({ where: { applicationId: application.id } }), 1);
    } finally {
      acknowledge.release();
      active = undefined;
      gateway.open = undefined;
      await viewer?.close();
      if (session) {
        const { assignment, watch, pool } = session;
        if (!await supervisor.destroyed(assignment)) await watch.destroy(assignment);
        await pool.close();
      }
    }
  };
}
