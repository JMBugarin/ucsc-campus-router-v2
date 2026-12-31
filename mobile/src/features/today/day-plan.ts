import { dartDateTimeParse } from '@/lib/dart/date';
import { dartIntParse } from '@/lib/dart/num';
import { dartSort } from '@/lib/dart/sort';
import { clock12, durationText } from '@/lib/format';
import { isoDate, pacific, pacificTime, utcDay } from '@/lib/time/pacific';
import { TZDateTime } from '@/lib/time/tz-date-time';
import { UTC } from '@/lib/time/zone';

import { finalType } from '../schedule/finals';
import type { Meeting } from '../schedule/meeting';

export const searchDays = 21;

const dayMs = 86_400_000;

/** A calendar date, as midnight UTC (see `utcDay`). */
export type Day = TZDateTime;

export const dayOf = (iso: string): Day => {
  const [y, m, d] = iso.split('-').map(Number);
  return utcDay(y!, m!, d!);
};

export class Occurrence {
  constructor(
    readonly start: TZDateTime,
    readonly end: TZDateTime,
    readonly meeting: Meeting,
  ) {}

  get label(): string {
    return this.meeting.label;
  }
}

export function occursOn(m: Meeting, day: Day, holidays: ReadonlySet<string>): boolean {
  const iso = isoDate(day);
  if (iso < m.startDate || iso > m.endDate) return false;
  if (m.skipDates.includes(iso)) return false;
  if (m.days.length === 0) return iso === m.startDate;
  // A club can meet on a campus holiday.
  return (m.isEvent || !holidays.has(iso)) && m.days.includes(day.weekday - 1);
}

function at(day: Day, hhmm: string): TZDateTime {
  const parts = hhmm.split(':');
  if (parts.length < 2) throw new RangeError(`Invalid time: ${hhmm}`);
  return TZDateTime.of(pacific(), day.year, day.month, day.day, dartIntParse(parts[0]!), dartIntParse(parts[1]!));
}

export function occurrences(meetings: readonly Meeting[], day: Day, holidays: ReadonlySet<string>): Occurrence[] {
  const found = meetings.filter((m) => occursOn(m, day, holidays)).map((m) => new Occurrence(at(day, m.start), at(day, m.end), m));
  return dartSort(found, (a, b) => {
    const byStart = a.start.compareTo(b.start);
    return byStart !== 0 ? byStart : a.end.compareTo(b.end);
  });
}

const earliest = (dates: string[]) => dates.reduce((a, b) => (a < b ? a : b));
const latest = (dates: string[]) => dates.reduce((a, b) => (a > b ? a : b));

/** The first class that starts after [now]: within three weeks, or else in the next quarter that has classes. */
export function nextOccurrence(meetings: readonly Meeting[], now: TZDateTime, holidays: ReadonlySet<string>): Occurrence | null {
  if (meetings.length === 0) return null;
  const first = earliest(meetings.map((m) => m.startDate));
  const base =
    isoDate(now) >= first ? utcDay(now.year, now.month, now.day) : TZDateTime.from(dartDateTimeParse(`${first}T00:00:00Z`).ms, UTC);
  for (let offset = 0; offset <= searchDays; offset++) {
    const day = base.add(offset * dayMs);
    for (const occ of occurrences(meetings, day, holidays)) {
      if (occ.start.isAfter(now)) return occ;
    }
  }
  const later = meetings.filter((m) => m.startDate > isoDate(base));
  return later.length === 0 ? null : nextOccurrence(later, now, holidays);
}

export type NoClassesReason = 'no_schedule' | 'holiday' | 'before_term' | 'after_term' | 'weekend' | 'no_classes';

/** Why [day] has no class. */
export function whyNoClasses(meetings: readonly Meeting[], day: Day, holidays: ReadonlySet<string>): NoClassesReason {
  if (meetings.length === 0) return 'no_schedule';
  const iso = isoDate(day);
  const first = earliest(meetings.map((m) => m.startDate));
  const last = latest(meetings.map((m) => m.endDate));
  if (holidays.has(iso)) return 'holiday';
  if (iso < first) return 'before_term';
  if (iso > last) return 'after_term';
  if (day.weekday >= 6) return 'weekend';
  return 'no_classes';
}

export type DayState = 'inClass' | 'beforeClasses' | 'betweenClasses' | 'doneForToday' | 'noClasses';

/**
 * Where a day stands. For today it knows what is on now and what is next; for another day it is just the list of
 * classes (or why there are none).
 */
export class DayPlan {
  readonly day: Day;
  readonly isToday: boolean;
  readonly state: DayState;
  readonly classes: readonly Occurrence[];
  /** Why there are no classes (see `whyNoClasses`). */
  readonly reason: NoClassesReason | null;
  readonly current: Occurrence | null;
  /** For today, the next class to start, which may be on a later day. Null when another day is shown. */
  readonly next: Occurrence | null;

  constructor(f: {
    day: Day;
    isToday: boolean;
    state: DayState;
    classes: readonly Occurrence[];
    reason?: NoClassesReason | null;
    current?: Occurrence | null;
    next?: Occurrence | null;
  }) {
    this.day = f.day;
    this.isToday = f.isToday;
    this.state = f.state;
    this.classes = f.classes;
    this.reason = f.reason ?? null;
    this.current = f.current ?? null;
    this.next = f.next ?? null;
  }

  /** Minutes between the end of the class before [index] and its start, or null for the first class. */
  breakBefore(index: number): number | null {
    if (index <= 0) return null;
    return Math.trunc(this.classes[index]!.start.difference(this.classes[index - 1]!.end) / 1000) / 60;
  }
}

/**
 * Works out the day from the saved schedule and the clock ([now] in milliseconds since 1970). [viewDay] picks another
 * day, which has no "now" or "next".
 */
export function planDay({
  meetings,
  now,
  holidays,
  viewDay = null,
}: {
  meetings: readonly Meeting[];
  now: number;
  holidays: ReadonlySet<string>;
  viewDay?: Day | null;
}): DayPlan {
  const here = pacificTime(now);
  if (viewDay !== null) {
    const classes = occurrences(meetings, viewDay, holidays);
    return new DayPlan({
      day: viewDay,
      isToday: false,
      state: classes.length === 0 ? 'noClasses' : 'beforeClasses',
      classes,
      reason: classes.length === 0 ? whyNoClasses(meetings, viewDay, holidays) : null,
    });
  }
  const day = utcDay(here.year, here.month, here.day);
  const today = occurrences(meetings, day, holidays);
  const current = today.find((o) => !o.start.isAfter(here) && here.isBefore(o.end)) ?? null;
  const previousEnded = today.some((o) => !o.end.isAfter(here));
  const upcoming = today.filter((o) => o.start.isAfter(here));
  const next = upcoming.length > 0 ? upcoming[0]! : nextOccurrence(meetings, here, holidays);
  const state: DayState =
    current !== null
      ? 'inClass'
      : upcoming.length > 0
        ? previousEnded
          ? 'betweenClasses'
          : 'beforeClasses'
        : today.length > 0
          ? 'doneForToday'
          : 'noClasses';
  return new DayPlan({
    day,
    isToday: true,
    state,
    classes: today,
    reason: today.length === 0 ? whyNoClasses(meetings, day, holidays) : null,
    current,
    next,
  });
}

const noClassesReasons: Record<NoClassesReason, string> = {
  weekend: 'No classes on weekends.',
  holiday: 'No classes today (holiday).',
  before_term: "The term hasn't started yet.",
  after_term: 'The term is over.',
  no_schedule: 'Add your classes to see what is next.',
  no_classes: 'No classes today.',
};

const noClassesOnOtherDays: Record<NoClassesReason, string> = {
  weekend: 'No classes: weekend.',
  holiday: 'No classes: holiday.',
  before_term: 'The term has not started.',
  after_term: 'The term is over.',
  no_schedule: 'No classes yet.',
  no_classes: 'No classes.',
};

/** The message for [reason], or the plain one for a reason it does not know, as the Dart map lookup falls back. */
const reasonText = (table: Record<NoClassesReason, string>, reason: string | null): string =>
  reason !== null && Object.hasOwn(table, reason) ? table[reason as NoClassesReason] : table.no_classes;

export const noClassesOnOtherDayText = (reason: string | null) => reasonText(noClassesOnOtherDays, reason);

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Mon, Oct 12`. */
export const dayLabel = (day: TZDateTime) => `${weekdays[day.weekday - 1]}, ${months[day.month - 1]} ${day.day}`;

/** `Oct 12`. */
export const shortDayLabel = (day: TZDateTime) => `${months[day.month - 1]} ${day.day}`;

const clock = (t: TZDateTime) => clock12(t.hour, t.minute);

const minutesBetween = (later: TZDateTime, earlier: TZDateTime) => Math.trunc(later.difference(earlier) / 1000) / 60;

/** `3 classes, 9:00 AM to 3:45 PM.` */
export const classCountText = (count: number, firstStart: string, lastEnd: string, finals = false) =>
  `${count} ${finals ? (count === 1 ? 'final exam' : 'final exams') : count === 1 ? 'class' : 'classes'}, ${firstStart} to ${lastEnd}.`;

/**
 * `XYZ 10 Lecture at 2:40 PM in 40 min`, for a later day `Tue 9:50 AM, XYZ 10 Lecture`, and from a week ahead on, where
 * the weekday alone would name a nearer day, `Tue, Jan 5 at 9:50 AM, XYZ 10 Lecture`.
 */
export function nextClassText(next: Occurrence, now: TZDateTime): string {
  if (isoDate(next.start) === isoDate(now)) {
    return `${next.label} at ${clock(next.start)} in ${durationText(minutesBetween(next.start, now))}`;
  }
  const thisWeek = isoDate(next.start) < isoDate(utcDay(now.year, now.month, now.day + 7));
  const day = thisWeek ? weekdays[next.start.weekday - 1] : `${dayLabel(next.start)} at`;
  return `${day} ${clock(next.start)}, ${next.label}`;
}

/** The headline for the day. [period] is the break or finals week that the day is in. */
export function daySummary(plan: DayPlan, nowUtcInstant: number, period: string | null = null): string {
  const now = pacificTime(nowUtcInstant);
  if (!plan.isToday) {
    if (plan.classes.length === 0) return period === null || plan.reason === 'no_schedule' ? noClassesOnOtherDayText(plan.reason) : `${period}.`;
    return classCountText(plan.classes.length, clock(plan.classes[0]!.start), clock(plan.classes[plan.classes.length - 1]!.end), plan.classes.every((c) => c.meeting.component === finalType));
  }
  const next = plan.next;
  switch (plan.state) {
    case 'inClass': {
      const current = plan.current!;
      const head = `In ${current.label} until ${clock(current.end)} (${durationText(minutesBetween(current.end, now))} left).`;
      return next === null ? head : `${head} Next: ${nextClassText(next, now)}.`;
    }
    case 'beforeClasses':
    case 'betweenClasses':
      return next === null ? 'No more classes today.' : `Next: ${nextClassText(next, now)}.`;
    case 'doneForToday':
      return next === null ? 'Done for today.' : `Done for today. Next class: ${nextClassText(next, now)}.`;
    case 'noClasses': {
      const why = period === null || plan.reason === 'no_schedule' ? reasonText(noClassesReasons, plan.reason) : `${period}.`;
      return next === null ? why : `${why} Next class: ${nextClassText(next, now)}.`;
    }
  }
}
