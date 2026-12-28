import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applicationAction, nextApplication, statusLabel } from '../lib/dashboard-actions';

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
