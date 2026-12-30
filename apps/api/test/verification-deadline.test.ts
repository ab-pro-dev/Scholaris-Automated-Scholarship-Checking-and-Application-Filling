import { expect, it } from 'vitest';
import { guardDeadlineText, supportedDeadline } from '../src/modules/scholarships/verification-deadline.js';

const today = new Date('2026-12-29T15:00:00Z');
const title = 'Merit Scholarship';
const candidate = '2027-06-15';
const body = 'Merit Scholarship application deadline: 15 June 2027.';
const evidence = { candidate, pageTitle: title, savedTitle: title, body, excerpt: body };

function checkPage(text: string, date = candidate, heading = title, now = today) {
  return supportedDeadline({
    pageTitle: heading, savedTitle: heading, body: text, excerpt: text, candidate: date,
  }, now)?.deadline.toISOString();
}

it('connects a separate closing date to the open intake on an award page', () => {
  const text = 'Merit Scholarship open to graduates. Deadline Applications for 2027/28 entry are now open. ' +
    'The closing date for applications is on 31 March 2027.';
  expect(checkPage(text, '2027-03-31')).toBe('2027-03-31T00:00:00.000Z');
});

it('matches a named international scholarship with a timed application section', () => {
  const text = 'Merit Scholarship applications for September 2027 entry are now open. ' +
    'The application deadline is 19 March 2027 at 1 pm UK time. ' +
    'Deadline Applications close at 1 pm (UK time) on Friday 19 March 2027.';
  expect(checkPage(text, '2027-03-19', 'Merit Scholarships for international students | University'))
    .toBe('2027-03-19T13:00:00.000Z');
});

it.each([
  ['at 1 pm UK time on Tuesday 15 June 2027', '2027-06-15T12:00:00.000Z'],
  ['15 June 2027 at 12:30 pm BST', '2027-06-15T11:30:00.000Z'],
  ['15 June 2027 at 23:59 UTC', '2027-06-15T23:59:00.000Z'],
  ['15 June 2027 at 12 am GMT', '2027-06-15T00:00:00.000Z'],
  ['15 June 2027 at 1 pm', undefined],
  ['15 June 2027 at 1 pm CST', undefined],
  ['15 June 2027 at 25:00 UTC', undefined],
  ['at 1 pm UK time on Friday 15 June 2027', undefined],
] as const)('checks the closing time in %s', (terms, expected) => {
  expect(checkPage('Merit Scholarship applications close ' + terms)).toBe(expected);
});

it.each([
  ['2027-03-28', '28 March 2027'],
  ['2027-10-31', '31 October 2027'],
])('rejects missing or ambiguous UK clock times on %s', (date, label) => {
  expect(checkPage('Merit Scholarship deadline: ' + label + ' at 1:30 am UK time', date)).toBeUndefined();
});

it('rejects a cutoff that has passed earlier today', () => {
  expect(checkPage('Merit Scholarship deadline: 15 June 2027 at 1 pm UK time', candidate, title,
    new Date('2027-06-15T12:01:00Z'))).toBeUndefined();
});

it.each([
  'Other Scholarship applications for 2027 entry are now open. The application deadline is 15 June 2027.',
  'Arts Scholarship open to graduates. Deadline Applications for 2027 entry are open. The application deadline is 15 June 2027.',
  'International Merit Scholarship applications for 2027 entry are open. The closing date for applications is 15 June 2027.',
  'Deadline Applications for 2026 entry are now open. The application deadline is 15 June 2027.',
  'Round 1 application deadline: 15 June 2027. Round 2 application deadline: 25 June 2027.',
  'Deadline Applications for 2027 entry are now open. The offer deadline is 15 June 2027.',
  'The application deadline is 15 June 2027.',
  'Merit Scholarship applications close 15 June 2027 at 1 pm UTC. Deadline Applications close 15 June 2027 at 2 pm UTC.',
  'Merit Scholarship applications close 15 June 2027. The closing date for applications is 17 June 2027.',
])('rejects unscoped, conflicting or unrelated evidence: %s', text => {
  expect(checkPage('Merit Scholarship open to graduates. ' + text)).toBeUndefined();
});

it.each([
  body,
  'The Merit Scholarship applications close on June 15, 2027.',
  'Merit Scholarship 2027: apply by 2027-06-15.',
  '2027 Merit Scholarship deadline: 15 Jun 2027.',
  'Merit Scholarship. Application deadline: 15 June 2027.',
])('accepts a complete application date in %s', sentence => {
  expect(supportedDeadline({ ...evidence, body: sentence, excerpt: sentence }, today))
    .toEqual({ deadline: new Date(candidate), deadlinePrecision: 'DATE_ONLY' });
});

it.each([
  'International Merit Scholarship applications close 15 June 2027.',
  'Merit Scholarship applications open 15 June 2027.',
  'Merit Scholarship recommendation deadline: 15 June 2027.',
  'Merit Scholarship application deadline: 15 June.',
  'Merit Scholarship application deadline: 06/15/2027.',
  'Merit Scholarship application deadline: 16 June 2027.',
  'Merit Scholarship deadline: 15 June 2027 or 20 July 2027.',
  body + ' Merit Scholarship applications close 16 June 2027.',
  body + ' The deadline has been extended to 30 June 2027.',
  body + ' Applications are closed.',
  body + ' Rolling admissions are now in effect.',
  '2026 Merit Scholarship applications close 15 June 2027.',
])('declines ambiguous or unrelated evidence in %s', sentence => {
  expect(supportedDeadline({ ...evidence, body: sentence, excerpt: sentence }, today)).toBeUndefined();
});

it.each([
  { savedTitle: 'Arts Scholarship' },
  { pageTitle: 'Merit Scholarship 2027', savedTitle: 'Merit Scholarship 2028' },
  { previous: new Date('2026-06-15') },
  { excerpt: 'Merit Scholarship open to graduates.' },
  { body: 'Merit Scholarship open to graduates.' },
  { body: body + ' Updated application deadline: 30 June 2027.' },
])('requires matching award, cycle and excerpt %o', changes => {
  expect(supportedDeadline({ ...evidence, ...changes }, today)).toBeUndefined();
});

it.each([
  ['2026-12-28', false],
  ['2026-12-29', true],
  ['2027-02-29', false],
  ['2027-04-31', false],
  ['2028-02-29', true],
] as const)('checks the UTC calendar date %s', (date, accepted) => {
  const sentence = title + ' applications close ' + date;
  const result = supportedDeadline({ ...evidence, candidate: date, body: sentence, excerpt: sentence }, today);
  expect(result?.deadline.toISOString().slice(0, 10)).toBe(accepted ? date : undefined);
});

it('accepts a previous-year closing date for an explicitly matched intake', () => {
  const sentence = '2027 Merit Scholarship applications close 30 December 2026.';
  expect(supportedDeadline({
    ...evidence, savedTitle: 'Merit Scholarship 2027', candidate: '2026-12-30',
    body: sentence, excerpt: sentence,
  }, today)).toEqual({ deadline: new Date('2026-12-30'), deadlinePrecision: 'DATE_ONLY' });
});

it.each(['2027-06-15T19:30:00Z', '2027-06-15T00:00:00Z', '2027-06-14T23:00:00Z'])(
  'keeps a precise cutoff on a date-only recheck of %s', value => {
    const previous = new Date(value);
    expect(supportedDeadline({ ...evidence, previous, previousPrecision: 'EXACT' }, today))
      .toEqual({ deadline: previous, deadlinePrecision: 'EXACT' });
    expect(supportedDeadline({ ...evidence, previous, previousPrecision: null }, today)).toBeUndefined();
  });

it.each(['30', '59'])('preserves a 00:%s UK summer cutoff when only its local date is repeated', minute => {
  const sentence = `Merit Scholarship applications close 15 June 2027 at 12:${minute} am UK time.`;
  const exact = supportedDeadline({ ...evidence, body: sentence, excerpt: sentence }, today);
  const previous = new Date(`2027-06-14T23:${minute}:00Z`);
  expect(exact).toEqual({ deadline: previous, deadlinePrecision: 'EXACT' });
  expect(supportedDeadline({ ...evidence, previous, previousPrecision: 'EXACT' }, today)).toEqual(exact);
  expect(supportedDeadline({ ...evidence, previous, previousPrecision: null }, today)).toBeUndefined();
});

it.each([
  ['2027-06-14T22:59:00Z', '2027-06-15'],
  ['2027-01-14T23:30:00Z', '2027-01-15'],
])('accepts a new calendar date when %s is still the prior day in London', (iso, date) => {
  const sentence = title + ' applications close ' + date;
  expect(supportedDeadline({
    ...evidence, candidate: date, body: sentence, excerpt: sentence,
    previous: new Date(iso), previousPrecision: 'EXACT',
  }, today)).toEqual({ deadline: new Date(date), deadlinePrecision: 'DATE_ONLY' });
});

it('distinguishes and explains exact midnight even when the timestamp is unchanged', () => {
  const sentence = 'Merit Scholarship applications close 15 June 2027 at 12 am GMT.';
  const exact = supportedDeadline({ ...evidence, body: sentence, excerpt: sentence,
    previous: new Date(candidate), previousPrecision: 'DATE_ONLY' }, today);
  expect(exact).toEqual({ deadline: new Date(candidate), deadlinePrecision: 'EXACT' });
  expect(guardDeadlineText('Apply by June 15, 2027', exact, 'Check sponsor'))
    .toBe('Application deadline: 2027-06-15 at 00:00 UTC.');
});

it('includes a verified UTC closing time in the saved explanation', () => {
  expect(guardDeadlineText('Apply by June 15, 2027', {
    deadline: new Date('2027-06-15T12:00:00Z'), deadlinePrecision: 'EXACT',
  }, 'Check sponsor'))
    .toBe('Application deadline: 2027-06-15 at 12:00 UTC.');
});

it('replaces an unconfirmed date in prose without trusting the model wording', () => {
  expect(guardDeadlineText('Submit before June 20, 2027.', undefined, 'Check sponsor')).toBe('Check sponsor');
  expect(guardDeadlineText('Deadline: 2027-06-20', { deadline: new Date(candidate), deadlinePrecision: 'DATE_ONLY' }, 'Check sponsor'))
    .toBe('Application deadline: 2027-06-15.');
});
