import type { Dates } from '@/lib/campus/terms';
import { dartAddMicrosExact, floorMs } from '@/lib/dart/date';
import { notNull } from '@/lib/dart/json';
import { dartIntParse, dartIntParseBig, dartIntTryParse, dartTrim, wrap64 } from '@/lib/dart/num';
import { compareNum, compareStr, dartSort } from '@/lib/dart/sort';
import { dartSubstring, dartToLowerCase, dartToUpperCase } from '@/lib/dart/string';
import { pacific, YearMonthDay } from '@/lib/time/pacific';
import { TZDateTime } from '@/lib/time/tz-date-time';
import { getLocation, Location, UTC } from '@/lib/time/zone';

import { eventType, Meeting } from '../meeting';
import { cleanMeetingJson, maxMeetings, ScheduleError } from './clean';

export const maxIcsChars = 1000000;
export const maxEvents = 500;
export const defaultWeeks = 16;
const maxExpansionDays = 3 * 366;
const dayMs = 86400000;

const zoneAliases: Record<string, string> = {
  'Pacific Standard Time': 'America/Los_Angeles',
  'Pacific Daylight Time': 'America/Los_Angeles',
  'US/Pacific': 'America/Los_Angeles',
  PST8PDT: 'America/Los_Angeles',
};
const icsDayCodes: Record<string, number> = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };
const coursePattern = /\b[A-Z][A-Z&]{1,4}\s?\d{1,3}[A-Z]{0,2}\b/;
const componentPattern =
  /^(?:(?<course>.*?)[\s:\-\u2013\u2014]+)?(?<component>Lecture|Discussion|Laboratory|Lab|Seminar|Section|Studio)\b/i;
const durationPattern = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

type Prop = { readonly name: string; readonly params: Map<string, string>; readonly value: string };

function splitProperty(line: string): Prop | null {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ':' && !inQuotes) {
      const parts = line.substring(0, i).split(';');
      const params = new Map<string, string>();
      for (const part of parts.slice(1)) {
        const eq = part.indexOf('=');
        const key = dartToUpperCase(eq < 0 ? part : part.substring(0, eq));
        const value = eq < 0 ? '' : part.substring(eq + 1);
        params.set(key, value.replace(/^"+|"+$/g, ''));
      }
      return { name: dartToUpperCase(parts[0]!), params, value: line.substring(i + 1) };
    }
  }
  return null;
}

const unescape = (text: string) => text.replace(/\\(.)/g, (_, c: string) => ('nN'.includes(c) ? '\n' : c));

function readEvents(text: string): Prop[][] {
  const lines = text
    .replace(/\r?\n[ \t]/g, '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .split('\n');
  const events: Prop[][] = [];
  let current: Prop[] | null = null;
  let nested = 0;
  for (const line of lines) {
    const prop = splitProperty(dartTrim(line));
    if (prop === null) continue;
    if (prop.name === 'BEGIN' && dartToUpperCase(prop.value) === 'VEVENT') {
      current = [];
      nested = 0;
    } else if (current === null) {
      continue;
    } else if (prop.name === 'BEGIN') {
      nested++;
    } else if (prop.name === 'END' && dartToUpperCase(prop.value) === 'VEVENT') {
      events.push(current);
      current = null;
    } else if (prop.name === 'END') {
      nested--;
    } else if (nested === 0) {
      current.push(prop);
    }
  }
  return events;
}

/** A calendar time in Pacific time, or a plain date (UTC midnight) for an all-day value. */
type When = { readonly at: TZDateTime; readonly day: null } | { readonly at: null; readonly day: TZDateTime };

const utcDay = (d: YearMonthDay) => TZDateTime.of(UTC, d.year, d.month, d.day);

const iso = (d: YearMonthDay) =>
  `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

function ymd(s: string): TZDateTime | null {
  const y = dartIntParse(dartSubstring(s, 0, 4));
  const m = dartIntParse(dartSubstring(s, 4, 6));
  const d = dartIntParse(dartSubstring(s, 6, 8));
  const date = TZDateTime.of(UTC, y, m, d);
  return date.year === y && date.month === m && date.day === d ? date : null;
}

class Reader {
  readonly notes: string[] = [];

  zone(name: string): Location {
    const home = pacific();
    try {
      return getLocation(Object.hasOwn(zoneAliases, name) ? zoneAliases[name]! : name);
    } catch {
      const note = `The calendar uses a time zone I don't know (${name}), so I treated those times as Pacific time.`;
      if (!this.notes.includes(note)) this.notes.push(note);
      return home;
    }
  }

  moment(raw: string, params: ReadonlyMap<string, string>, defaultZone?: Location | null): When | null {
    const value = dartTrim(raw);
    if (params.get('VALUE') === 'DATE' || /^\d{8}$/.test(value)) {
      if (!/^\d{8}$/.test(value)) return null;
      const d = ymd(value);
      return d === null ? null : { at: null, day: d };
    }
    const m = /^(\d{8})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
    if (m === null) return null;
    const date = ymd(m[1]!);
    const h = dartIntParse(m[2]!);
    const mi = dartIntParse(m[3]!);
    const s = dartIntParse(m[4]!);
    if (date === null || h > 23 || mi > 59 || s > 60) return null;
    if (m[5] !== '') {
      return { at: TZDateTime.from(TZDateTime.of(UTC, date.year, date.month, date.day, h, mi, s).millisecondsSinceEpoch, pacific()), day: null };
    }
    const loc = params.has('TZID') ? this.zone(params.get('TZID')!) : (defaultZone ?? pacific());
    return { at: TZDateTime.from(TZDateTime.of(loc, date.year, date.month, date.day, h, mi, s).millisecondsSinceEpoch, pacific()), day: null };
  }
}

/** A duration in milliseconds, or null. */

/** A Dart `Duration` in microseconds. Its sums wrap at 64 bits, as Dart's ints do. */
function parseDuration(value: string): bigint | null {
  const m = durationPattern.exec(dartTrim(value));
  if (m === null || [2, 3, 4, 5, 6].every((i) => m[i] === undefined)) return null;
  const g = (i: number) => dartIntParseBig(m[i] ?? '0');
  const days = wrap64(g(2) * BigInt(7) + g(3));
  const span = wrap64(days * BigInt(86_400_000_000) + g(4) * BigInt(3_600_000_000) + g(5) * BigInt(60_000_000) + g(6) * BigInt(1_000_000));
  return m[1] === '-' ? wrap64(-span) : span;
}

/** `start.add(duration)`, and whether that end is after the start to the microsecond, as Dart compares them. */
function addDuration(start: TZDateTime, micros: bigint): { end: TZDateTime; after: boolean } {
  const value = dartAddMicrosExact(start.millisecondsSinceEpoch, micros);
  return { end: TZDateTime.from(floorMs(value), start.location), after: value > BigInt(start.millisecondsSinceEpoch) * BigInt(1000) };
}

const two = (n: number) => String(n).padStart(2, '0');

const title = (s: string) => (s === '' ? s : dartToUpperCase(s[0]!) + dartToLowerCase(s.substring(1)));

function eventToMeeting(props: readonly Prop[], termOn: TermOn, reader: Reader): Meeting | null {
  const notes = reader.notes;
  const first = (name: string) => props.find((p) => p.name === name) ?? null;
  const summaryRaw = first('SUMMARY');
  const summary = unescape(summaryRaw?.value ?? '')
    .split(/\s+/)
    .filter((w) => w !== '')
    .join(' ');
  const name = summary === '' ? 'Event' : summary;
  const status = first('STATUS');
  if (status !== null && dartToUpperCase(dartTrim(status.value)) === 'CANCELLED') {
    notes.push(`Skipped "${name}" (cancelled).`);
    return null;
  }
  if (first('RECURRENCE-ID') !== null) {
    notes.push(`Skipped a changed single day of "${name}"; edit that day by hand if you need it.`);
    return null;
  }
  const startProp = first('DTSTART');
  const startWhen = startProp === null ? null : reader.moment(startProp.value, startProp.params);
  if (startWhen === null) {
    notes.push(`Skipped "${name}" (couldn't read when it starts).`);
    return null;
  }
  const start = startWhen.at;
  if (start === null) {
    notes.push(`Skipped "${name}" (an all-day event, not a class).`);
    return null;
  }
  const startZone = startProp!.params.has('TZID') ? reader.zone(startProp!.params.get('TZID')!) : null;
  let end: TZDateTime | null = null;
  let after = false;
  const endProp = first('DTEND');
  const durationProp = first('DURATION');
  if (endProp !== null) {
    end = reader.moment(endProp.value, endProp.params, startZone)?.at ?? null;
    after = end !== null && end.isAfter(start);
  } else if (durationProp !== null && parseDuration(durationProp.value) !== null) {
    ({ end, after } = addDuration(start, parseDuration(durationProp.value)!));
  }
  if (end === null || !after) {
    notes.push(`Skipped "${name}" (couldn't read when it ends).`);
    return null;
  }
  if (iso(end) !== iso(start)) {
    notes.push(`Skipped "${name}" (it runs past midnight, so it isn't a class).`);
    return null;
  }
  let days: number[] = [];
  const startDay = utcDay(start);
  const startDate = startDay;
  let endDate = startDay;
  let skip: string[] = [];
  const rrule = first('RRULE');
  if (rrule !== null) {
    const rule = new Map<string, string>();
    for (const part of rrule.value.split(';')) {
      const eq = part.indexOf('=');
      rule.set(dartToUpperCase(eq < 0 ? part : part.substring(0, eq)), eq < 0 ? '' : part.substring(eq + 1));
    }
    const interval = rule.get('INTERVAL') ?? '1';
    if (rule.get('FREQ') !== 'WEEKLY' || interval !== '1') {
      notes.push(
        `Skipped "${name}" (it repeats ${dartToLowerCase(rule.get('FREQ') ?? 'oddly')}` +
          `${interval === '1' ? '' : ` every ${interval}`}, and I only handle every week).`,
      );
      return null;
    }
    const byday = (rule.get('BYDAY') ?? '').split(',').filter((d) => d !== '');
    if (byday.some((d) => !Object.hasOwn(icsDayCodes, d))) {
      notes.push(`Skipped "${name}" (it repeats on days like 'the first Monday', which I can't handle).`);
      return null;
    }
    days = dartSort([...new Set(byday.map((d) => icsDayCodes[d]!))], compareNum);
    if (days.length === 0) days = [start.weekday - 1];
    let until: TZDateTime | null = null;
    const untilRaw = rule.get('UNTIL');
    if (untilRaw !== undefined && untilRaw !== '') {
      const when = reader.moment(untilRaw, new Map(), startZone);
      until = when === null ? null : when.at !== null ? utcDay(when.at) : when.day;
    }
    const count = dartIntTryParse(rule.get('COUNT') ?? '');
    if (count !== null && count > 0) {
      let seen = 0;
      let day = startDay;
      for (let i = 0; i < maxExpansionDays; i++) {
        if (days.includes(day.weekday - 1)) {
          seen++;
          until = day;
          if (seen >= count) break;
        }
        day = day.add(dayMs);
      }
    }
    if (until === null) {
      const term = termOn(iso(startDate));
      if (term !== null) {
        const termEnd = notNull(ymd(term.end.replaceAll('-', '')), 'termEnd');
        until = termEnd.isAfter(startDay) ? termEnd : startDay;
        notes.push(`"${name}" repeats with no end date, so I ended it with the term.`);
      } else {
        until = startDay.add(defaultWeeks * 7 * dayMs);
        notes.push(`"${name}" repeats with no end date, so I stopped it after ${defaultWeeks} weeks.`);
      }
    }
    endDate = until;
    for (const p of props) {
      if (p.name !== 'EXDATE') continue;
      for (const item of p.value.split(',')) {
        const when = reader.moment(item, p.params, startZone);
        if (when !== null) skip.push(iso(when.at ?? when.day!));
      }
    }
    skip = skip.filter((d) => compareStr(iso(startDate), d) <= 0 && compareStr(d, iso(endDate)) <= 0);
  }
  let location = dartTrim(
    unescape(first('LOCATION')?.value ?? '')
      .split('\n')[0]!
      .split(',')[0]!,
  );
  if (/^https?:\/\//i.test(location)) location = 'Online';
  const match = componentPattern.exec(name);
  const course = dartTrim(match?.groups?.course ?? name);
  const component = match?.groups?.course ? title(match.groups.component!) : match || coursePattern.test(name) ? '' : eventType;
  try {
    const label = course === '' ? name : course;
    return cleanMeetingJson({
      course: label.length > 40 ? label.substring(0, 40) : label,
      title: '',
      section: '',
      component,
      class_nbr: '',
      days,
      start: `${two(start.hour)}:${two(start.minute)}`,
      end: `${two(end.hour)}:${two(end.minute)}`,
      location,
      start_date: iso(startDate),
      end_date: iso(endDate),
      skip_dates: skip,
    });
  } catch (e) {
    if (!(e instanceof ScheduleError)) throw e;
    notes.push(`Skipped "${name}": ${e.message}.`);
    return null;
  }
}

/** One class from two events that differ only in when they end or the days they skip. It meets when either does. */
function joined(a: Meeting, b: Meeting): Meeting {
  const [short, long] = a.endDate <= b.endDate ? [a, b] : [b, a];
  return long.copyWith({ skipDates: long.skipDates.filter((d) => d > short.endDate || short.skips(d)) });
}

/**
 * Reads the text of an `.ics` calendar file. Anything that cannot be represented faithfully (daily or every-other-week
 * repeats, a changed single day, all-day or overnight events, cancelled events) is left out and named in the notes,
 * never guessed.
 */
/** The term that ends an event without an end of its own, for the first day of the event. */
export type TermOn = (startDate: string) => Dates | null;

export function parseIcs(text: string, term: Dates | null | TermOn = null): { meetings: Meeting[]; notes: string[] } {
  if (dartTrim(text) === '') throw new ScheduleError('choose a calendar (.ics) file first');
  if (text.length > maxIcsChars) throw new ScheduleError('that calendar file is too large');
  if (!dartToUpperCase(text).includes('BEGIN:VCALENDAR')) throw new ScheduleError("that doesn't look like a calendar (.ics) file");
  const reader = new Reader();
  const events = readEvents(text);
  const found = new Map<string, Meeting>();
  for (const props of events.slice(0, maxEvents)) {
    const meeting = eventToMeeting(props, typeof term === 'function' ? term : () => term, reader);
    if (meeting === null) continue;
    const key = [
      meeting.course,
      meeting.component,
      meeting.days.join(','),
      meeting.start,
      meeting.end,
      meeting.location,
      meeting.startDate,
    ].join('|');
    const same = found.get(key);
    found.set(key, same === undefined ? meeting : joined(same, meeting));
  }
  const meetings = [...found.values()];
  const notes = [...new Set(reader.notes)];
  if (events.length > maxEvents) notes.push(`The calendar has ${events.length} events; I only read the first ${maxEvents}.`);
  let kept = meetings;
  if (meetings.length > maxMeetings) {
    notes.push(`Only the first ${maxMeetings} classes were kept.`);
    kept = meetings.slice(0, maxMeetings);
  }
  if (kept.length === 0 && notes.length === 0) notes.push("I couldn't find any classes in that calendar.");
  return { meetings: kept, notes };
}
