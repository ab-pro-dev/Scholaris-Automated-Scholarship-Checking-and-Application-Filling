import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applicationAction, applicationStatuses, deadlineDay, compareDeadlines, matchesStatus, nextApplication, statusLabel } from '../lib/dashboard-actions';

const item = (status: string, id = 'fixture') => ({ status, id, updatedAt: '2026-12-28T00:00:00Z' });

test('the most recent manual step comes before reviews and drafts', () => {
  const manual = item('REQUIRES_MANUAL_ACTION', 'newest');
  const items = [item('DRAFT'), item('READY_FOR_REVIEW'), manual, item('REQUIRES_MANUAL_ACTION', 'older')];
  assert.equal(nextApplication(items), manual);
  assert.equal(applicationAction(manual)?.button, 'View next steps');
});

test('submission problems and missing information are addressed before review', () => {
  const failed = item('SUBMISSION_FAILED');
  const missing = item('WAITING_FOR_INPUT');
  const review = item('AWAITING_APPROVAL');
  assert.equal(nextApplication([review, missing, failed]), failed);
  assert.equal(nextApplication([review, missing]), missing);
  assert.equal(applicationAction(review)?.button, 'Review draft');
});

test('suspicious scholarships never receive a draft action', () => {
  const blocked = { ...item('DRAFT'), scholarship: { id: 'id', title: 'Fixture', verificationStatus: 'SUSPICIOUS' } };
  assert.equal(statusLabel(blocked), 'Suspicious link');
  assert.equal(nextApplication([blocked]), null);
});

test('empty, passive and unfamiliar statuses never prompt a submission', () => {
  assert.equal(nextApplication([]), null);
  for (const status of ['PREPARING', 'SUBMITTED', 'SUBMITTING', 'UNKNOWN', 'constructor']) {
    assert.equal(applicationAction(item(status)), null);
  }
  assert.equal(statusLabel(item('SUBMITTED')), 'Submitted');
  assert.equal(statusLabel(item('UNKNOWN')), 'Check status');
});

test('tracker filters cover all application statuses and flag suspicious listings separately', () => {
  const statuses = ['PREPARING', 'DRAFT', 'WAITING_FOR_INPUT', 'READY_FOR_REVIEW', 'AWAITING_APPROVAL',
    'SUBMITTING', 'SUBMITTED', 'SUBMISSION_FAILED', 'REQUIRES_MANUAL_ACTION'];
  assert.deepEqual(applicationStatuses.map(s => s.value).sort(), statuses.sort());
  for (const status of statuses) {
    assert.equal(matchesStatus(item(status), 'ACTIVE'), status !== 'SUBMITTED');
    assert.equal(matchesStatus(item(status), status), true);
    assert.equal(matchesStatus(item(status), 'BLOCKED'), false);
  }
  assert.ok(matchesStatus({ ...item('DRAFT'), scholarship: { id: 'x', title: 'Test', verificationStatus: 'SUSPICIOUS' } }, 'BLOCKED'));
});

test('deadline order puts upcoming dates ahead of past, invalid, submitted and blocked entries', () => {
  const dated = (deadline: string, status = 'DRAFT', verificationStatus = 'VERIFIED') =>
    ({ ...item(status), scholarship: { id: 'x', title: 'Test', deadline, verificationStatus } });
  const today = deadlineDay('2027-01-01')!;
  assert.equal(deadlineDay('2026-12-31T21:00:00-03:00'), today);
  assert.equal(deadlineDay('invalid'), null);
  assert.equal(deadlineDay(null), null);
  const upcoming = dated('2027-01-02');
  const passed = dated('2026-12-31');
  assert.ok(compareDeadlines(upcoming, passed, today) < 0);
  for (const other of [dated('invalid'), dated('2027-01-01', 'SUBMITTED'), dated('2027-01-01', 'DRAFT', 'SUSPICIOUS')]) {
    assert.ok(compareDeadlines(passed, other, today) < 0);
  }
});
