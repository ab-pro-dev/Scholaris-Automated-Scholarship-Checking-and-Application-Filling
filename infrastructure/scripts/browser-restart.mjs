// Executed with node --input-type=module -e inside the disposable worker.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PrismaClient } from '@scholaris/database';
import { BrowserPool, processBrowserAutomationJob } from './dist/index.js';

assert.equal(process.env.NODE_ENV, 'production');
assert.equal(process.env.DATABASE_URL, 'postgresql://fixture:fixture@postgres:5432/fixture');
const db = new PrismaClient();
const targetUrl = 'https://93.184.216.34/preview';
const answer = 'Fixture Student';
let localLaunches = 0;
chromium.launch = async () => {
  localLaunches++;
  throw new Error('Local Chromium launch attempted');
};

let interrupted = false;
class FixturePool extends BrowserPool {
  async createIsolatedContext() {
    const session = await super.createIsolatedContext();
    await session.page.route('**/*', async route => {
      if (route.request().url() !== targetUrl || route.request().method() !== 'GET') {
        return route.abort();
      }
      if (!interrupted) {
        // Leave navigation pending until the host stops the browser container.
        interrupted = true;
        console.log('PREVIEW_STARTED');
        return;
      }
      await route.fulfill({
        contentType: 'text/html',
        body: '<form><label>Name<input name="name" required></label><button type="submit">Submit</button></form>',
      });
    });
    return session;
  }
}

const pool = new FixturePool();
let saved = 0;
const screenshots = {
  async savePreview(bytes, user, app, job, digest) {
    assert(bytes.length > 0);
    saved++;
    return `previews/${user}/${app}/${job}-${digest}.jpg`;
  },
};
try {
  const app = await db.application.create({
    data: {
      user: { create: { email: 'restart@example.test' } },
      scholarship: { create: {
        title: 'Restart fixture', providerName: 'Fixture', websiteUrl: targetUrl, verificationStatus: 'VERIFIED',
      } },
      status: 'PREPARING',
      fields: { create: { fieldKey: 'name', label: 'Name', fieldType: 'TEXT', isRequired: true } },
    },
    include: { fields: true },
  });
  const applicationId = app.id;
  const mapping = await db.fieldMapping.create({
    data: { applicationId, fieldId: app.fields[0].id, sourceType: 'USER_INPUT', mappedValue: answer },
  });
  async function preview(success) {
    const job = await db.automationJob.create({ data: { applicationId, type: 'FILL_FORM', status: 'QUEUED' } });
    const result = await processBrowserAutomationJob({
      jobId: job.id, applicationId, userId: app.userId, type: job.type, targetUrl,
    }, db, pool, screenshots);
    assert.equal(result.success, success, result.error);
    const current = await db.application.findUniqueOrThrow({ where: { id: applicationId } });
    assert.equal(current.status, 'READY_FOR_REVIEW');
    assert.equal(current.userApprovedAt, null);
    assert.equal(current.submittedAt, null);
    assert.deepEqual(await db.fieldMapping.findMany({ where: { applicationId } }), [mapping]);
    const record = await db.automationJob.findUniqueOrThrow({
      where: { id: job.id }, include: { browserSessions: true },
    });
    assert.equal(record.status, success ? 'COMPLETED' : 'FAILED');
    assert.equal(record.attempts, 1);
    assert.deepEqual(record.browserSessions.map(s => s.sessionStatus), [success ? 'COMPLETED' : 'ERROR']);
    assert.equal(saved, success ? 1 : 0);
  }
  const original = await pool.getBrowser();
  await preview(false);
  assert(!original.isConnected());
  await assert.rejects(pool.getBrowser());
  assert.equal(localLaunches, 0);
  console.log('OFFLINE_CHECK_PASSED');
  const deadline = Date.now() + 120000;
  while (!existsSync('/tmp/browser-ready')) {
    assert(Date.now() < deadline, 'Browser restart timed out');
    await delay(250);
  }
  await db.application.update({ where: { id: applicationId }, data: { status: 'PREPARING' } });
  await preview(true);
  assert.notEqual(await pool.getBrowser(), original);
  assert.equal(localLaunches, 0);
  assert.equal(await db.automationJob.count({ where: { applicationId, type: 'SUBMIT_APPLICATION' } }), 0);
  console.log('Browser restart, saved answer and new preview passed.');
} finally {
  await pool.close();
  await db.$disconnect();
}
