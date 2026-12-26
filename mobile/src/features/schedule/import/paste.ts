import { Campus } from '@/lib/campus/campus';
import { FormatException } from '@/lib/dart/errors';
import { dartIntParse, dartTrim } from '@/lib/dart/num';
import { dartToLowerCase } from '@/lib/dart/string';
import { dayCodes } from '@/lib/format';
import { utcMs } from '@/lib/time/tz-date-time';

import { Meeting } from '../meeting';
import { cleanMeetingJson, maxPastedChars, ScheduleError } from './clean';

const courseHeader = /(?<course>[A-Z][A-Z&]{1,5} \d{1,3}[A-Z]{0,2}) - (?<title>.+?) Status Units/g;
const statusHeader = /Status Units Grading Grade Deadlines (?<status>Enrolled|Dropped|Waiting|Wait Listed)/g;
const row = new RegExp(
  '(?<nbr>\\d{4,5}) (?<section>\\d{2}[A-Z]?) (?<component>[A-Za-z]+) ' +
    '(?<days>(?:Mo|Tu|We|Th|Fr|Sa|Su)+) ' +
    '(?<t1>\\d{1,2}:\\d{2}\\s?[AP]M) ?[-–—]? ?(?<t2>\\d{1,2}:\\d{2}\\s?[AP]M) ' +
    '(?<rest>.*?)\\s*(?<d1>\\d{2}/\\d{2}/\\d{4}) ?- ?(?<d2>\\d{2}/\\d{2}/\\d{4})',
  'g',
);
const rowStart = /\b\d{4,5} \d{2}[A-Z]? (?:Lecture|Discussion|Laboratory|Lab|Seminar|Studio|Section)\b/g;

/** Every match with its named groups, which Hermes leaves out of `matchAll`. */
function allMatches(pattern: RegExp, text: string): RegExpExecArray[] {
  const found: RegExpExecArray[] = [];
  for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) found.push(m);
  return found;
}

function to24h(text: string): string {
  const m = /^(\d{1,2}):(\d{2})([AP]M)$/.exec(text.replaceAll(' ', ''));
  const hour = m === null ? 0 : dartIntParse(m[1]!);
  const minute = m === null ? 99 : dartIntParse(m[2]!);
  if (m === null || hour < 1 || hour > 12 || minute > 59) throw new FormatException(`'${text}' isn't a time`);
  const h24 = (hour % 12) + (m[3] === 'PM' ? 12 : 0);
  return `${String(h24).padStart(2, '0')}:${m[2]}`;
}

function usDate(text: string): string {
  const p = text.split('/');
  const month = dartIntParse(p[0]!);
  const day = dartIntParse(p[1]!);
  const year = dartIntParse(p[2]!);
  const d = new Date(utcMs(year, month, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) {
    throw new FormatException(`'${text}' isn't a date`);
  }
  return `${p[2]}-${p[0]}-${p[1]}`;
}

/**
 * Reads a schedule copied from MyUCSC's Class Schedule page. Line breaks do not matter. Dropped and waitlisted courses
 * are left out, and a row that looks like a class but cannot be read is named in the notes.
 */
export function parsePasted(text: string, campus: Campus): { meetings: Meeting[]; notes: string[] } {
  if (dartTrim(text) === '') throw new ScheduleError('paste your schedule first');
  if (text.length > maxPastedChars) throw new ScheduleError('that text is too long to be a schedule');
  const flat = text
    .split(/\s+/)
    .filter((w) => w !== '')
    .join(' ');
  const headers = allMatches(courseHeader, flat);
  const statuses = allMatches(statusHeader, flat);
  const meetings: Meeting[] = [];
  const notes: string[] = [];
  const claimed: [number, number][] = [];
  for (const m of allMatches(row, flat)) {
    const g = m.groups!;
    const start = m.index;
    claimed.push([start, start + m[0].length]);
    const before = headers.filter((h) => h.index < start);
    const last = before.at(-1);
    const course = last === undefined ? `Class ${g.nbr}` : last.groups!.course!;
    const title = last === undefined ? '' : last.groups!.title!;
    let status = 'Enrolled';
    if (last !== undefined) {
      const after = statuses.filter((s) => s.index > last.index && s.index < start);
      if (after.length > 0) status = after.at(-1)!.groups!.status!;
    }
    if (status !== 'Enrolled') {
      notes.push(`Skipped ${course} (${dartToLowerCase(status)}).`);
      continue;
    }
    const days = g.days!;
    const [location] = campus.splitLocation(g.rest!);
    try {
      const dayNumbers: number[] = [];
      for (let i = 0; i < days.length; i += 2) dayNumbers.push((dayCodes as readonly string[]).indexOf(days.substring(i, i + 2)));
      meetings.push(
        cleanMeetingJson({
          course,
          title,
          section: g.section,
          component: g.component,
          class_nbr: g.nbr,
          days: dayNumbers,
          start: to24h(g.t1!),
          end: to24h(g.t2!),
          location,
          start_date: usDate(g.d1!),
          end_date: usDate(g.d2!),
        }),
      );
    } catch (e) {
      if (e instanceof ScheduleError) notes.push(`Couldn't read ${course} ${g.component}: ${e.message}.`);
      else if (e instanceof FormatException) notes.push(`Couldn't read ${course} ${g.component}: a time or date isn't valid.`);
      else throw e;
    }
  }
  for (const m of flat.matchAll(rowStart)) {
    if (!claimed.some(([from, to]) => from <= m.index && m.index < to)) {
      const end = m.index + 50 > flat.length ? flat.length : m.index + 50;
      notes.push(`Couldn't read a row starting "${flat.substring(m.index, end)}".`);
    }
  }
  if (meetings.length === 0 && notes.length === 0) {
    notes.push("I couldn't find any classes in that text. Copy the whole Class Schedule page, or add classes by hand.");
  }
  return { meetings, notes };
}
