import type { AcademicCalendar } from '@/lib/campus/academic-calendar';
import { compareStr } from '@/lib/dart/sort';
import { isoDate } from '@/lib/time/pacific';

import { dayOf } from '../today/day-plan';
import { Meeting } from './meeting';

/** The `component` of an exam that the app works out from a class. It is never saved. */
export const finalType = 'Final exam';

export type ClassTime = Pick<Meeting, 'component' | 'days' | 'isEvent'> & { readonly start: string | null; readonly endDate: string | null };
export type Exam = { readonly date: string; readonly start: string; readonly end: string };

const on = (days: readonly number[], which: readonly number[]) => days.length > 0 && days.every((d) => which.includes(d));

/**
 * When the registrar's schedule puts the final of a class, or null if it has none or the schedule doesn't say. Labs and
 * sections have none. A class without a type counts only at a start time that is on the schedule.
 */
export function finalOf({ component, days, isEvent, start, endDate }: ClassTime, { finals }: AcademicCalendar): Exam | null {
  if (isEvent || start === null || endDate === null || !(component === '' || /^(lec|sem)/i.test(component))) return null;
  // A class that ends weeks before the others is over before finals.
  const week = finals.find((f) => endDate >= isoDate(dayOf(f.lastClass).add(-6 * 86_400_000)) && endDate <= f.end);
  if (week === undefined) return null;
  const times = on(days, [0, 2, 4]) ? week.mwf : on(days, [1, 3]) ? week.tuth : null;
  const time = times?.[start] ?? (component === '' ? undefined : times?.other);
  if (time === undefined) return null;
  const [date, from, to] = time.split(' ') as [string, string, string];
  return { date, start: from, end: to };
}

/** The exam of each course, each with the class that it is worked out from. A final that the student entered takes its place. */
export function finalsOf(meetings: readonly Meeting[], calendar: AcademicCalendar): Map<Meeting, Meeting> {
  const mains = new Map<string, { of: Meeting; exam: Exam }>();
  for (const of of meetings) {
    const exam = finalOf(of, calendar);
    if (exam === null) continue;
    const key = `${of.course}|${exam.date.slice(0, 7)}`;
    const main = mains.get(key)?.of;
    // A course can meet at two times. Its exam goes by the one with the most days.
    if (main === undefined || of.days.length > main.days.length || (of.days.length === main.days.length && compareStr(of.start, main.start) < 0)) mains.set(key, { of, exam });
  }
  const own = ({ course }: Meeting, { date }: Exam) =>
    meetings.some((m) => m.days.length === 0 && m.course.toLowerCase().startsWith(course.toLowerCase()) && /final|exam/i.test(`${m.label} ${m.title}`) && m.startDate.slice(0, 7) === date.slice(0, 7));
  return new Map(
    [...mains.values()]
      .filter(({ of, exam }) => !of.noFinal && !own(of, exam))
      .map(({ of, exam: { date, start, end } }) => [of.copyWith({ component: finalType, days: [], start, end, startDate: date, endDate: date, skipDates: [] }), of]),
  );
}

export const withFinals = (meetings: readonly Meeting[], calendar: AcademicCalendar): readonly Meeting[] => [...meetings, ...finalsOf(meetings, calendar).keys()];
