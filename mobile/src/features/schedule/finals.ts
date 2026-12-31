import type { AcademicCalendar } from '@/lib/campus/academic-calendar';
import { isoDate } from '@/lib/time/pacific';

import { dayOf } from '../today/day-plan';
import { Meeting } from './meeting';

/** The `component` of an exam that the app works out from a class. It is never saved. */
export const finalType = 'Final exam';

export type ClassTime = Pick<Meeting, 'course' | 'component' | 'days' | 'isEvent' | 'noFinal' | 'label' | 'timeLabel'> & { readonly start: string | null; readonly startDate: string | null; readonly endDate: string | null };
export type Exam = { readonly date: string; readonly start: string; readonly end: string };

const on = (days: readonly number[], which: readonly number[]) => days.length > 0 && days.every((d) => which.includes(d));

function meetsBy(days: readonly number[], from: string, to: string, holidays: ReadonlySet<string>): boolean {
  if (days.length === 0) return false;
  for (let day = dayOf(from); isoDate(day) <= to; day = day.add(86_400_000)) {
    if (days.includes(day.weekday - 1) && !holidays.has(isoDate(day))) return true;
  }
  return false;
}

/**
 * When the registrar's schedule puts the final of a class, or null if it has none or the schedule doesn't say. Labs and
 * sections have none. A class without a type counts only at a start time that is on the schedule.
 */
export function finalOf({ component, days, isEvent, start, startDate, endDate }: ClassTime, { finals }: AcademicCalendar, holidays: ReadonlySet<string>): Exam | null {
  if (isEvent || start === null || startDate === null || endDate === null || !(component === '' || /^(lec|sem)/i.test(component))) return null;
  // A class that ends weeks before the others is over before finals.
  const week = finals.find((f) => endDate >= isoDate(dayOf(f.lastClass).add(-6 * 86_400_000)) && endDate <= f.end);
  if (week === undefined || !meetsBy(days, startDate, endDate < week.lastClass ? endDate : week.lastClass, holidays)) return null;
  // The two evening times are for Monday and Wednesday only.
  if (days.includes(4) && (start === '17:20' || start === '19:10')) return null;
  const times = on(days, [0, 2, 4]) ? week.mwf : on(days, [1, 3]) ? week.tuth : null;
  const time = times?.[start] ?? (component === '' ? undefined : times?.other);
  if (time === undefined) return null;
  const [date, from, to] = time.split(' ') as [string, string, string];
  return { date, start: from, end: to };
}

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The exam of each course, on the one class that stands for it. The registrar doesn't say which of two lecture times
 * counts, so if they lead to different exams, each has null.
 */
export function examsOf<T extends ClassTime>(classes: readonly T[], calendar: AcademicCalendar, holidays: ReadonlySet<string>): Map<T, Exam | null> {
  const courses = new Map<string, { of: T; exam: Exam }[]>();
  for (const of of classes) {
    const exam = finalOf(of, calendar, holidays);
    if (exam === null) continue;
    const key = `${plain(of.course)}|${exam.date.slice(0, 7)}`;
    courses.set(key, [...(courses.get(key) ?? []), { of, exam }]);
  }
  const exams = new Map<T, Exam | null>();
  for (const all of courses.values()) {
    const { exam } = all[0]!;
    if (all.some((c) => c.exam.date !== exam.date || c.exam.start !== exam.start)) for (const { of } of all) exams.set(of, null);
    // The class that says there is no final speaks for the course.
    else exams.set((all.find((c) => c.of.noFinal) ?? all[0]!).of, exam);
  }
  return exams;
}

export function replacementOf({ course }: ClassTime, { date }: Exam, meetings: readonly ClassTime[], calendar: AcademicCalendar) {
  const week = calendar.finals.find((f) => f.start <= date && date <= f.end)!;
  const prefix = `${plain(course)} `;
  return meetings.find((m) => {
    if (m.days.length > 0 || m.startDate === null || m.startDate.slice(0, 7) !== date.slice(0, 7)) return false;
    const label = plain(m.label);
    if (!label.startsWith(prefix)) return false;
    const name = label.slice(prefix.length);
    return /^finals?( exam)?$/.test(name) || (name === 'exam' && m.startDate >= week.start && m.startDate <= week.end);
  });
}

/** The exams to show, each with the class that it is worked out from. A final that the student entered takes its place. */
export function finalsOf(meetings: readonly Meeting[], calendar: AcademicCalendar, holidays: ReadonlySet<string>): Map<Meeting, Meeting> {
  const finals = new Map<Meeting, Meeting>();
  for (const [of, exam] of examsOf(meetings, calendar, holidays)) {
    if (exam === null || of.noFinal || replacementOf(of, exam, meetings, calendar)) continue;
    const { date, start, end } = exam;
    finals.set(of.copyWith({ component: finalType, days: [], start, end, startDate: date, endDate: date, skipDates: [] }), of);
  }
  return finals;
}

export const withFinals = (meetings: readonly Meeting[], calendar: AcademicCalendar, holidays: ReadonlySet<string>): readonly Meeting[] => [...meetings, ...finalsOf(meetings, calendar, holidays).keys()];
