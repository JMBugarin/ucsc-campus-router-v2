import { dayOf, occursOn } from '@/features/today/day-plan';
import type { Dates, Term } from '@/lib/campus/terms';
import { isoDate } from '@/lib/time/pacific';

import type { Meeting } from './meeting';

/** A quarter of a year with its days, `YYYY-MM-DD`. Its [name] is `Fall 2026`. */
export type Quarter = { readonly name: string; readonly start: string; readonly end: string };

/** The seasons with the days they cover, finals and the break after them included. They hold for every year. */
const seasons = [
  ['Winter', '01-01', '03-21'],
  ['Spring', '03-22', '06-15'],
  ['Summer', '06-16', '09-14'],
  ['Fall', '09-15', '12-31'],
] as const;

const inYear = (year: string, [season, start, end]: (typeof seasons)[number]): Quarter => ({
  name: `${season} ${year}`,
  start: `${year}-${start}`,
  end: `${year}-${end}`,
});

export function quarterOf(iso: string): Quarter {
  const [year, day] = [iso.slice(0, 4), iso.slice(5)];
  return inYear(year, seasons.find(([, , end]) => day <= end) ?? seasons[3]);
}

export function quarterAfter(q: Quarter): Quarter {
  const at = seasons.findIndex(([season]) => q.name.startsWith(season));
  const year = q.start.slice(0, 4);
  return at === 3 ? inYear(String(Number(year) + 1).padStart(4, '0'), seasons[0]) : inYear(year, seasons[at + 1]!);
}

const dayMs = 86_400_000;
const dayCount = (from: string, to: string) => dayOf(to).difference(dayOf(from)) / dayMs + 1;
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

const noHolidays: ReadonlySet<string> = new Set();

/** Whether [m] meets on a day from [from] to [to]. Holidays do not count, because an event can be on one. */
export function meetsBetween(m: Meeting, from: string, to: string): boolean {
  const end = earlier(m.endDate, to);
  for (let day = dayOf(later(m.startDate, from)); isoDate(day) <= end; day = day.add(dayMs)) {
    if (occursOn(m, day, noHolidays)) return true;
    if (m.days.length === 0) return false;
  }
  return false;
}

/** Two weeks: a class whose dates run a few days into another quarter is not in it. */
const least = 14;
const most = 8;

/**
 * The quarters that [m] is in: more than one for an event that goes on. One without a near end is in its first ones and
 * in those of [others] that it reaches.
 */
export function quartersOf(m: Meeting, others: readonly Quarter[]): Quarter[] {
  const all: Quarter[] = [];
  for (let q = quarterOf(m.startDate); q.start <= m.endDate && all.length < most; q = quarterAfter(q)) all.push(q);
  for (const q of others) if (m.startDate <= q.end && m.endDate >= q.start && !all.some(({ name }) => name === q.name)) all.push(q);
  if (m.isEvent) {
    const met = all.filter((q) => meetsBetween(m, q.start, q.end));
    return met.length > 0 ? met : [quarterOf(m.startDate)];
  }
  const spent = (q: Quarter) => dayCount(later(m.startDate, q.start), earlier(m.endDate, q.end));
  const long = all.filter((q) => spent(q) >= least);
  if (long.length > 0) return long;
  return all.length < 2 ? [quarterOf(m.startDate)] : [all.reduce((a, b) => (spent(b) > spent(a) ? b : a))];
}

/** The classes and events of one quarter, in the order of the schedule. */
export type Schedule = Quarter & { readonly meetings: readonly Meeting[] };

/** The saved classes by quarter, the newest quarter first. */
export function schedulesOf(meetings: readonly Meeting[], today: string): Schedule[] {
  const now = quarterOf(today);
  const classes = new Map(meetings.filter((m) => !m.isEvent).flatMap((m) => quartersOf(m, [now])).map((q) => [q.name, q]));
  const others = [now, ...classes.values()];
  const by = new Map<string, { quarter: Quarter; meetings: Meeting[] }>();
  for (const m of meetings) {
    for (const quarter of quartersOf(m, m.isEvent ? others : [now])) {
      const found = by.get(quarter.name);
      if (found === undefined) by.set(quarter.name, { quarter, meetings: [m] });
      else found.meetings.push(m);
    }
  }
  return [...by.values()].map(({ quarter, meetings: of }) => ({ ...quarter, meetings: of })).sort((a, b) => (a.start < b.start ? 1 : -1));
}

/** What goes when [s] is removed: all of it, but no event that also meets before or after the quarter. */
export function onlyIn(s: Schedule, schedules: readonly Schedule[]): Meeting[] {
  const elsewhere = (m: Meeting) =>
    schedules.some((other) => other.name !== s.name && other.meetings.includes(m)) ||
    ((m.isEvent || m.component === '') && ((m.startDate < s.start && meetsBetween(m, m.startDate, dayBefore(s.start))) || meetsBetween(m, dayAfter(s.end), m.endDate)));
  return s.meetings.filter((m) => !elsewhere(m));
}

const dayBefore = (iso: string) => isoDate(dayOf(iso).add(-dayMs));
const dayAfter = (iso: string) => isoDate(dayOf(iso).add(dayMs));

/** The present quarter: the first one that still has a class ahead, or else an event, or else the last one. */
export function currentSchedule(schedules: readonly Schedule[], today: string): Schedule | null {
  const ahead = (of: (m: Meeting, q: Quarter) => boolean) =>
    schedules.filter((s) => s.end >= today && s.meetings.some((m) => m.endDate >= today && of(m, s))).at(-1);
  return ahead((m) => !m.isEvent) ?? ahead((m, q) => meetsBetween(m, later(today, q.start), q.end)) ?? schedules[0] ?? null;
}

/** What the map marks: the present quarter, and the events in the break before it. */
export function presentMeetings(schedules: readonly Schedule[], today: string): readonly Meeting[] {
  const current = currentSchedule(schedules, today);
  if (current === null) return [];
  const before = schedules
    .filter((s) => s.start < current.start)
    .flatMap((s) => s.meetings)
    .filter((m) => m.isEvent && meetsBetween(m, today, current.start));
  return [...new Set([...before, ...current.meetings])];
}

/** The days of instruction of [q], or null for a quarter that the campus calendar doesn't have yet. */
export function termOf(q: Quarter, terms: readonly Term[]): Dates | null {
  return terms.find((t) => quarterOf(t.start).name === q.name) ?? null;
}

/** The quarter that a new schedule is most likely for: the first one from now on that has no classes yet. */
export function quarterToAdd(schedules: readonly Schedule[], terms: readonly Term[], today: string): Quarter {
  const over = (q: Quarter) => (termOf(q, terms) ?? q).end < today;
  let q = quarterOf(today);
  if (over(q)) q = quarterAfter(q);
  const taken = (at: Quarter) => schedules.some((s) => s.name === at.name && s.meetings.some((m) => !m.isEvent));
  if (!taken(q)) return q;
  const next = quarterAfter(q);
  return taken(next) ? q : next;
}
