import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applicationAction, applicationStatuses, compareDeadlines, matchesStatus, nextApplication, statusLabel } from '../lib/dashboard-actions';
import { deadlineInfo, deadlineWindow } from '../lib/deadlines';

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
  const today = new Date(2027, 0, 1, 12).getTime();
  assert.equal(deadlineWindow('invalid'), null);
  assert.equal(deadlineWindow(null), null);
  const upcoming = dated('2027-01-02');
  const passed = dated('2026-12-31');
  assert.ok(compareDeadlines(upcoming, passed, today) < 0);
  for (const other of [dated('invalid'), dated('2027-01-01', 'SUBMITTED'), dated('2027-01-01', 'DRAFT', 'SUSPICIOUS')]) {
    assert.ok(compareDeadlines(passed, other, today) < 0);
  }
});

for (const zone of ['UTC', 'America/Los_Angeles', 'Africa/Addis_Ababa', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
  test('identical midnight values retain their precision in ' + zone, t => {
    const before = process.env.TZ;
    t.after(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });
    process.env.TZ = zone;
    const deadline = '2027-03-19T00:00:00.000Z';
    const cutoff = Date.parse(deadline);
    const exact = { id: 'a', title: 'Exact', deadline, deadlinePrecision: 'EXACT' } as const;
    const calendar = { id: 'b', title: 'Calendar', deadline, deadlinePrecision: 'DATE_ONLY' } as const;
    assert.equal(deadlineInfo(exact, cutoff - 1)?.passed, false);
    assert.equal(deadlineInfo(exact, cutoff)?.passed, true);
    assert.equal(deadlineInfo(exact, cutoff)?.dateTime, deadline);
    assert.equal(deadlineInfo(calendar, cutoff)?.dateTime, '2027-03-19');
    assert.equal(deadlineInfo(calendar, cutoff)?.unconfirmed, false);
    assert.equal(deadlineWindow(calendar)?.expires, new Date(2027, 2, 20).getTime());
    for (const legacy of [{ deadline }, { deadline, deadlinePrecision: null }]) {
      assert.equal(deadlineInfo(legacy, cutoff)?.unconfirmed, true);
      assert.equal(deadlineWindow(legacy)?.expires, deadlineWindow(calendar)?.expires);
    }
    assert.equal(deadlineInfo({ deadline: '2027-03-19T13:00:00Z' }, cutoff)?.dateOnly, false);
    assert.equal(deadlineInfo({ deadline: null, deadlinePrecision: null }, cutoff), null);
    const first = { ...item('DRAFT'), scholarship: exact };
    const second = { ...item('DRAFT'), scholarship: calendar };
    assert.ok(compareDeadlines(first, second, cutoff - 1) < 0);
    assert.ok(compareDeadlines(first, second, cutoff) > 0);
    assert.equal(nextApplication([first, second], cutoff), second);
  });

  test('date-only reminders follow local calendar days in ' + zone, t => {
    const before = process.env.TZ;
    t.after(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });
    process.env.TZ = zone;
    const date = '2027-03-14T00:00:00.000Z';
    const at = (day: number, hour = 0) => deadlineInfo(date, new Date(2027, 2, day, hour).getTime())!;
    assert.equal(at(6).label, 'Due');
    assert.equal(at(7).label, 'Due in 7 days');
    assert.equal(at(13, 23).label, 'Due tomorrow');
    assert.equal(at(14, 23).label, 'Due today');
    assert.equal(at(14).dateTime, '2027-03-14');
    assert.equal(at(15).passed, true);
    const timed = '2027-03-14T22:30:00Z';
    const instant = Date.parse(timed);
    assert.equal(deadlineInfo(timed, instant - 1)?.label, 'Due today');
    assert.equal(deadlineInfo(timed, instant)?.label, 'Deadline passed');
    assert.equal(deadlineInfo(timed, instant)?.dateTime, new Date(instant).toISOString());
  });
}

test('passed deadlines move below upcoming dates and leave the next-step queue at the exact cutoff', () => {
  const dated = (deadline: string) => ({ ...item('DRAFT'), scholarship: { id: 'x', title: 'Test', deadline } });
  const early = dated('2027-03-19T13:00:00Z');
  const late = dated('2027-03-19T17:00:00Z');
  const cutoff = Date.parse(early.scholarship.deadline);
  assert.ok(compareDeadlines(early, late, cutoff - 1) < 0);
  assert.ok(compareDeadlines(early, late, cutoff) > 0);
  assert.equal(nextApplication([early, late], cutoff), late);
  assert.equal(nextApplication([early], cutoff), null);
  assert.equal(nextApplication([early, item('DRAFT', 'unknown')], cutoff)?.id, 'unknown');
});
