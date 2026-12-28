import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { PrismaClient } from '@scholaris/database';
import type { Page, Route } from 'playwright';
import type { PilotSupervisor } from '../src/browser/supervised-browser.js';

const open = (page: Page) => page.getByRole('button', { name: 'Open private viewer' });

async function launch(page: Page) {
  const [popup, response] = await Promise.all([
    page.waitForEvent('popup'),
    page.waitForResponse(r => r.url().endsWith('/handoffs') && r.request().method() === 'POST'),
    open(page).press('Enter'),
  ]);
  return { page, popup, response };
}

export async function raceViewers(first: Page, db: PrismaClient, applicationId: string,
  supervisor: PilotSupervisor, closePool: (assignment: string, expectedAttachments: number) => Promise<void>) {
  const second = await first.context().newPage();
  const path = '**/api/v1/applications/' + applicationId + '/handoffs';
  const rows = () => db.handoffReservation.findMany({ where: { applicationId } });
  const row = (id: string) => db.handoffReservation.findUniqueOrThrow({ where: { id } });
  async function end(popup: Page, id: string, expectedAttachments: number) {
    await popup.keyboard.press('Escape');
    await popup.keyboard.press('Enter');
    for (let i = 0; i < 100 && !(await row(id)).releasedAt; i++) await delay(100);
    const ended = await row(id);
    assert.ok(ended.releasedAt && ended.state === 'ENDED');
    assert.ok(await supervisor.destroyed(ended.assignment));
    await popup.close();
    await closePool(ended.assignment, expectedAttachments);
  }

  try {
    await second.goto(first.url());
    await open(second).waitFor();
    // Both tabs must reach the POST before either request can reach Fastify.
    const requests: string[] = [];
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    const synchronize = async (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      requests.push(route.request().postDataJSON().requestId);
      if (requests.length === 2) release();
      await ready;
      await route.fallback();
    };
    const tabs = [first, second];
    await Promise.all(tabs.map(tab => tab.route(path, synchronize)));
    const attempts = await Promise.all(tabs.map(launch)).finally(async () => {
      release();
      await Promise.all(tabs.map(tab => tab.unroute(path, synchronize)));
    });
    assert.equal(requests.length, 2);
    assert.notEqual(requests[0], requests[1]);
    const [winner, loser] = attempts.sort((a, b) => a.response.status() - b.response.status());
    assert.equal(winner.response.status(), 201);
    assert.equal(loser.response.status(), 409);
    const id = (await winner.response.json()).data.id;
    await winner.popup.locator('img[data-frame="0"]').waitFor();
    await open(loser.page).waitFor();
    assert.ok(loser.popup.isClosed());
    const active = await row(id);
    assert.equal(active.state, 'INTERACTIVE');
    assert.equal(active.requestId, winner.response.request().postDataJSON().requestId);
    assert.equal((await rows()).length, 1);

    // Cancel a second attempt while its conflict response is still in flight.
    const cleanup = loser.page.waitForResponse(r => r.url().endsWith('/handoffs') && r.request().method() === 'DELETE');
    await loser.page.route(path, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      await cleanup;
      await route.fulfill({ response });
    });
    const posted = loser.page.waitForRequest(r => r.url().endsWith('/handoffs') && r.method() === 'POST');
    const pending = launch(loser.page);
    await posted;
    await loser.page.getByRole('button', { name: 'End session' }).press('Enter');
    const cancelled = await pending;
    assert.ok((await cleanup).ok());
    assert.equal(cancelled.response.status(), 409);
    assert.ok(cancelled.popup.isClosed());
    await loser.page.unroute(path);
    await winner.popup.keyboard.press('Tab');
    await winner.popup.locator('img[data-frame="1"]').waitFor();
    assert.equal((await row(id)).state, 'INTERACTIVE');
    assert.equal((await rows()).length, 1);
    await end(winner.popup, id, 1);

    const retry = await launch(loser.page);
    assert.equal(retry.response.status(), 201);
    await retry.popup.locator('img[data-frame="0"]').waitFor();
    const next = await row((await retry.response.json()).data.id);
    assert.notEqual(next.id, id);
    assert.notEqual(next.assignment, active.assignment);
    assert.equal(next.state, 'INTERACTIVE');
    await end(retry.popup, next.id, 2);
    assert.equal((await rows()).length, 2);
    assert.equal(await db.applicationField.count({ where: { applicationId } }), 0);
    assert.equal((await db.application.findUniqueOrThrow({ where: { id: applicationId } })).userApprovedAt, null);
  } finally {
    await second.close();
  }
}
