import { awardName } from './verification-funding.js';
import type { DeadlinePrecision } from '@scholaris/database';

const months = 'january february march april may june july august september october november december'.split(' ');
const cycleLabel = /\b(20\d{2})(?:[-/–](?:20)?\d{2})?\b/;
const deadlineLabel = /^(?:application deadline|applications? close|apply by|closing date for applications|deadline)(?: is)?(?: on)?\s*:?\s+/i;
const revisedOrRolling = /\b(?:deadlines? (?:has been |was |is )?(?:extended|revised|postponed|changed)|(?:new|updated|revised|extended|rolling) (?:application )?deadline|rolling (?:admissions?|applications?)|applications? (?:are )?(?:closed|reopened))\b/i;

// Accept complete calendar dates only. Avoid locale-dependent numeric dates
// and Date.parse normalizing impossible dates into the following month.
function calendarDate(text: string): string | undefined {
  let iso = text;
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(text)) {
    const dayFirst = text.match(/^(\d{1,2}) ([a-z]+) (20\d{2})$/i);
    const monthFirst = text.match(/^([a-z]+) (\d{1,2}),? (20\d{2})$/i);
    const parts = dayFirst ?? monthFirst;
    if (!parts) return;
    const day = parts[dayFirst ? 1 : 2];
    const name = parts[dayFirst ? 2 : 1].toLowerCase();
    const month = months.findIndex(m => m === name || m.slice(0, 3) === name) + 1;
    if (!month) return;
    iso = [parts[3], String(month).padStart(2, '0'), day.padStart(2, '0')].join('-');
  }
  const date = new Date(iso);
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso) return iso;
}

const londonDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London' });
const londonClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function closingTime(date: string, clock: string): Date | undefined {
  const parts = clock.replace(/\((UK time|GMT|UTC|BST)\)$/i, '$1')
    .match(/^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s+(UK time|GMT|UTC|BST)$/i);
  if (!parts) return;
  let hour = Number(parts[1]);
  const minute = Number(parts[2] ?? 0);
  if (parts[3]) {
    if (hour < 1 || hour > 12) return;
    hour = hour % 12 + (parts[3].toLowerCase() === 'pm' ? 12 : 0);
  } else if (!parts[2] || hour > 23) return;

  const utc = new Date(date);
  utc.setUTCHours(hour, minute);
  const summer = new Date(utc.getTime() - 3_600_000);
  const zone = parts[4].toUpperCase();
  if (zone !== 'UK TIME') return zone === 'BST' ? summer : utc;
  // Round-trip both possible UK offsets. A skipped or repeated local hour
  // at a daylight-saving transition has no unique instant.
  const local = utc.toISOString().slice(11, 16);
  const matches = [utc, summer].filter(time => londonClock.format(time) === local);
  return matches.length === 1 ? matches[0] : undefined;
}

function parseCutoff(terms: string, candidate: string): Date | 'date-only' | undefined {
  const timeFirst = terms.match(/^at (.+?) on (.+)$/i);
  const dateFirst = terms.match(/^(.+?) at (.+)$/i);
  const date = timeFirst?.[2] ?? dateFirst?.[1] ?? terms;
  const clock = timeFirst?.[1] ?? dateFirst?.[2];
  const weekday = date.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),? /i);
  if (calendarDate(date.slice(weekday?.[0].length ?? 0)) !== candidate) return;
  if (weekday && new Date(candidate).toLocaleDateString('en-GB', {
    weekday: 'long', timeZone: 'UTC',
  }).toLowerCase() !== weekday[1].toLowerCase()) return;
  return clock ? closingTime(candidate, clock) : 'date-only';
}

function deadlineAward(title: string) {
  return awardName(title.replace(cycleLabel, '').replace(/ +for international students(?= *[|–—]|$)/i, '').trim())
    ?.replace(/scholarships$/, 'scholarship');
}

function sectionCycle(intro: string, name: string, preceding: string, excerpt: string) {
  const opening = intro.match(/\bapplications for (?:[a-z]+ )?(20\d{2})(?:\/\d{2})? entry are (?:now )?open$/i);
  if (!opening || !excerpt.includes(opening[0])) return;
  const heading = intro.slice(0, opening.index).trim().toLowerCase();
  if (heading === 'deadline') {
    // On a dedicated award page a bare heading is useful only when there
    // isn't a competing award or round between the award name and heading.
    const start = preceding.toLowerCase().lastIndexOf(name);
    if (start < 0 || !excerpt.toLowerCase().includes(name)) return;
    const context = preceding.slice(start + name.length);
    if (/\b[A-Z][\w'-]+ (?:Scholarship|Bursary|Fellowship|Grant|Award)\b|\b[Rr]ound \d/.test(context)) return;
  } else {
    // HTML flattening can leave a repeated award heading immediately
    // before the application sentence. Don't match a longer award by suffix.
    if (!heading.endsWith(name)) return;
    const before = heading.slice(0, -name.length).trim();
    if (before && !/(?:^|\s)the$/.test(before) && !before.endsWith(name)) return;
    if (!excerpt.toLowerCase().includes(name + ' ' + opening[0].toLowerCase())) return;
  }
  return opening[1];
}

interface DeadlineEvidence {
  candidate: string;
  pageTitle: string;
  savedTitle: string;
  previous?: Date | null;
  previousPrecision?: DeadlinePrecision | null;
  body: string;
  excerpt: string;
}

export interface VerifiedDeadline {
  deadline: Date;
  deadlinePrecision: DeadlinePrecision;
}

export function supportedDeadline(input: DeadlineEvidence, today = new Date()): VerifiedDeadline | undefined {
  const { candidate, pageTitle, savedTitle, previous, body, excerpt } = input;
  if (calendarDate(candidate) !== candidate || candidate < today.toISOString().slice(0, 10)) return;
  // A separate correction may supersede a matching date outside the AI excerpt.
  if (revisedOrRolling.test(body)) return;
  const pageCycle = pageTitle.match(cycleLabel)?.[1];
  const savedCycle = savedTitle.match(cycleLabel)?.[1];
  if (pageCycle && savedCycle && pageCycle !== savedCycle) return;
  const name = deadlineAward(pageTitle);
  if (!name || name !== deadlineAward(savedTitle)) return;

  let confirmed = false;
  let instant: Date | undefined;
  const sections = body.split(/[.!?;|•\n]/).map(part => part.trim());
  for (const [index, sentence] of sections.entries()) {
    const subject = sentence.replace(/^the /i, '');
    const prefix = subject.match(/^(20\d{2})\s/);
    const award = subject.slice(prefix?.[0].length ?? 0);
    let cycle = prefix?.[1];
    let terms: string;
    let corroborationOnly = false;
    if (award.toLowerCase().startsWith(name) && /^[\s:–-]/.test(award.slice(name.length))) {
      const rest = award.slice(name.length);
      const suffix = rest.match(/^\s+(20\d{2})\b/);
      if (prefix && suffix) return;
      cycle = cycle ?? suffix?.[1];
      terms = rest.slice(suffix?.[0].length ?? 0).replace(/^\s*[:–-]?\s*/, '');
    } else {
      if (/^deadline applications for\b/i.test(subject)) continue;
      terms = subject.replace(/^deadline (?=applications? close\b)/i, '');
      if (!deadlineLabel.test(terms)) continue;
      const intro = sections[index - 1] ?? '';
      const namedHeading = intro.replace(/^the /i, '').toLowerCase() === name && excerpt.includes(intro);
      cycle = sectionCycle(intro, name, sections.slice(0, Math.max(0, index - 1)).join(' '), excerpt);
      // A second unscoped statement can conflict with a confirmed deadline,
      // but cannot by itself supply either the date or the time.
      corroborationOnly = !namedHeading && !cycle;
    }
    const label = terms.match(deadlineLabel);
    if (!label) continue;
    const cutoff = parseCutoff(terms.slice(label[0].length), candidate);
    if (!cutoff || !excerpt.includes(sentence)) return;
    if (corroborationOnly) {
      if (cutoff !== 'date-only' && cutoff.getTime() !== instant?.getTime()) return;
      continue;
    }
    if (cutoff !== 'date-only') {
      if (cutoff <= today || (instant && instant.getTime() !== cutoff.getTime())) return;
      instant = cutoff;
    }

    // A deadline can fall in the preceding year for an explicitly named
    // intake. Without cycle evidence, never move an existing date across years.
    const intake = pageCycle ?? savedCycle ?? cycle;
    const year = Number(candidate.slice(0, 4));
    if (cycle && cycle !== intake) return;
    if (intake) {
      if (year !== Number(intake) && !(year + 1 === Number(intake) && (pageCycle || cycle))) return;
    } else if (previous && previous.getUTCFullYear() !== year) return;
    confirmed = true;
  }
  if (!confirmed) return;
  if (instant) return { deadline: instant, deadlinePrecision: 'EXACT' };
  if (previous && input.previousPrecision !== 'DATE_ONLY') {
    // The first hour of a UK summer day falls on the previous UTC date.
    // Without the original zone, a match on either calendar is inconclusive.
    const sameDay = previous.toISOString().slice(0, 10) === candidate ||
      londonDay.format(previous) === londonDay.format(new Date(candidate));
    if (sameDay) {
      // Keep legacy data untouched when the original precision is unknown.
      if (input.previousPrecision !== 'EXACT') return;
      return { deadline: previous, deadlinePrecision: 'EXACT' };
    }
  }
  return { deadline: new Date(candidate), deadlinePrecision: 'DATE_ONLY' };
}

export function guardDeadlineText(text: string, deadline: VerifiedDeadline | undefined, fallback: string): string {
  if (!/\b(?:deadlines?|apply by|applications? (?:close|due)|closing date|20\d{2}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/20\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ ,]+(?:\d{1,2}[ ,]+)?20\d{2})\b/i.test(text)) return text;
  if (!deadline) return fallback;
  const iso = deadline.deadline.toISOString();
  const time = iso.slice(11, 16);
  return 'Application deadline: ' + iso.slice(0, 10) +
    (deadline.deadlinePrecision === 'DATE_ONLY' ? '.' : ' at ' + time + ' UTC.');
}
