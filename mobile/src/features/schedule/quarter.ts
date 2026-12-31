import type { Dates, Term } from '@/lib/campus/terms';
import { dartDateTimeParse } from '@/lib/dart/date';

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

const days = (from: string, to: string) => (dartDateTimeParse(`${to}T00:00:00Z`).ms - dartDateTimeParse(`${from}T00:00:00Z`).ms) / 86_400_000 + 1;

/** Two weeks: a class whose dates run a few days into another quarter is not in it. */
const least = 14;
const most = 8;

/** The quarters that [m] is in: more than one for an event that goes on. An event without a near end stays in the first ones and in that of [today]. */
export function quartersOf(m: Meeting, today: string): Quarter[] {
  const all: Quarter[] = [];
  for (let q = quarterOf(m.startDate); q.start <= m.endDate && all.length < most; q = quarterAfter(q)) all.push(q);
  const now = quarterOf(today);
  if (m.startDate <= now.start && m.endDate >= now.end && !all.some((q) => q.name === now.name)) all.push(now);
  const spent = (q: Quarter) => days(m.startDate > q.start ? m.startDate : q.start, m.endDate < q.end ? m.endDate : q.end);
  const long = all.filter((q) => spent(q) >= least);
  if (long.length > 0) return long;
  return all.length < 2 ? [quarterOf(m.startDate)] : [all.reduce((a, b) => (spent(b) > spent(a) ? b : a))];
}

/** The classes and events of one quarter, in the order of the schedule. */
export type Schedule = Quarter & { readonly meetings: readonly Meeting[] };

/** The saved classes by quarter, the newest quarter first. */
export function schedulesOf(meetings: readonly Meeting[], today: string): Schedule[] {
  const by = new Map<string, { quarter: Quarter; meetings: Meeting[] }>();
  for (const m of meetings) {
    for (const quarter of quartersOf(m, today)) {
      const found = by.get(quarter.name);
      if (found === undefined) by.set(quarter.name, { quarter, meetings: [m] });
      else found.meetings.push(m);
    }
  }
  return [...by.values()].map(({ quarter, meetings: of }) => ({ ...quarter, meetings: of })).sort((a, b) => (a.start < b.start ? 1 : -1));
}

/** The quarter that the map shows: the first one that still has a class ahead, or else the last one. */
export function currentSchedule(schedules: readonly Schedule[], today: string): Schedule | null {
  const ahead = schedules.filter((s) => s.end >= today && s.meetings.some((m) => m.endDate >= today));
  return ahead.at(-1) ?? schedules[0] ?? null;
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
