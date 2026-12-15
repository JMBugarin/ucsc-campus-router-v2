import { dartIntTryParse } from '@/lib/dart/num';
import { compareNum, compareStr, dartSort } from '@/lib/dart/sort';
import { utcMs } from '@/lib/time/tz-date-time';

import { Meeting } from '../meeting';

/** A schedule or meeting that cannot be used. The message is safe to show. */
export class ScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScheduleError';
  }

  override toString(): string {
    return this.message;
  }
}

/** Dart's `FormatException`: text that is not a time or date. */
export class FormatException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatException';
  }
}

export const maxMeetings = 60;
export const maxSkipDates = 60;
export const maxPastedChars = 100000;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function text(raw: Record<string, unknown>, key: string, maxLen: number, required = false): string {
  const value = raw[key] ?? '';
  if (typeof value !== 'string' && !isInt(value)) throw new ScheduleError(`${key} must be text`);
  const t = String(value)
    .split(/\s+/)
    .filter((w) => w !== '')
    .join(' ');
  if (required && t === '') throw new ScheduleError(`${key} is required`);
  if (t.length > maxLen) throw new ScheduleError(`${key} is too long`);
  return t;
}

function clock(value: unknown, key: string): string {
  const m = typeof value === 'string' ? /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value) : null;
  if (m && Number(m[1]) < 24 && Number(m[2]) < 60 && Number(m[3] ?? '0') < 60) return `${m[1]}:${m[2]}`;
  throw new ScheduleError(`${key} must look like 14:40`);
}

function day(value: unknown, key: string): string {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const date = new Date(utcMs(y, mo, d));
    if (y > 0 && date.getUTCFullYear() === y && date.getUTCMonth() + 1 === mo && date.getUTCDate() === d) return value as string;
  }
  throw new ScheduleError(`${key} must look like 2026-09-24`);
}

/** Checks one meeting and returns a tidy copy, or throws [ScheduleError]. */
export function cleanMeetingJson(raw: Record<string, unknown>): Meeting {
  const days = raw.days ?? [];
  if (!Array.isArray(days) || !days.every((d) => isInt(d) && d >= 0 && d <= 6)) {
    throw new ScheduleError('days must be a list of weekday numbers, 0 (Monday) to 6 (Sunday)');
  }
  const skip = raw.skip_dates ?? [];
  if (!Array.isArray(skip) || skip.length > maxSkipDates) {
    throw new ScheduleError(`skip_dates must be a list of at most ${maxSkipDates} dates`);
  }
  const course = text(raw, 'course', 40, true);
  const title = text(raw, 'title', 80);
  const section = text(raw, 'section', 10);
  const component = text(raw, 'component', 30);
  const classNbr = text(raw, 'class_nbr', 10);
  const sortedDays = dartSort([...new Set(days as number[])], compareNum);
  const start = clock(raw.start, 'start');
  const end = clock(raw.end, 'end');
  const location = text(raw, 'location', 80);
  const startDate = day(raw.start_date, 'start_date');
  const endDate = day(raw.end_date, 'end_date');
  const skipDates = dartSort([...new Set(skip.map((d) => day(d, 'skip_dates')))], compareStr);
  if (compareStr(end, start) <= 0) throw new ScheduleError(`${course}: the end time must be after the start time`);
  if (compareStr(endDate, startDate) < 0) throw new ScheduleError(`${course}: the end date is before the start date`);
  if (sortedDays.length === 0 && startDate !== endDate) {
    throw new ScheduleError(`${course}: pick the days it meets, or use one date for a one-off event`);
  }
  return new Meeting({
    course,
    title,
    section,
    component,
    classNbr,
    days: sortedDays,
    start,
    end,
    location,
    startDate,
    endDate,
    skipDates,
  });
}

export function cleanMeeting(meeting: Meeting): Meeting {
  return cleanMeetingJson(meeting.toJson());
}

export function cleanSchedule(meetings: readonly Meeting[]): Meeting[] {
  if (meetings.length > maxMeetings) throw new ScheduleError(`too many meetings (the limit is ${maxMeetings})`);
  return meetings.map(cleanMeeting);
}

/** Dart's `int.parse` for text a pattern already checked. */
export function parseInt10(s: string): number {
  const v = dartIntTryParse(s);
  if (v === null) throw new FormatException(`Invalid radix-10 number (at character 1)\n${s}`);
  return v;
}
