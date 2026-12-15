import { isoDate, utcDay } from '@/lib/time/pacific';
import { meeting } from '@/test/helpers';

import { scheduleSpan, weekDayText, weekFrom } from './week';

const cls = ({ course = 'XYZ 10', days = [0, 2, 4], start = '09:00', end = '09:50' } = {}) =>
  meeting({ course, days, start, end });

describe('a week from the saved schedule', () => {
  const classes = [cls(), cls({ course: 'ABC 20', days: [0, 2], start: '13:00', end: '13:50' })];
  const start = utcDay(2026, 10, 19);

  it('counts the classes of each day and says why a day has none', () => {
    const week = weekFrom({ meetings: classes, start, holidays: new Set() });
    expect(week.map((d) => d.classes.length)).toEqual([2, 0, 2, 0, 1, 0, 0]);
    expect(week.map((d) => d.reason)).toEqual([null, 'no_classes', null, 'no_classes', null, 'weekend', 'weekend']);
    expect(weekDayText(week[0]!)).toBe('2 classes, 9:00 AM to 1:50 PM.');
    expect(weekDayText(week[4]!)).toBe('1 class, 9:00 AM to 9:50 AM.');
    expect(weekDayText(week[1]!)).toBe('No classes.');
    expect(weekDayText(week[5]!)).toBe('No classes: weekend.');
  });

  it('a holiday is marked, and the days either side are not', () => {
    const week = weekFrom({ meetings: classes, start, holidays: new Set(['2026-10-21']) });
    expect(week[2]!.classes).toEqual([]);
    expect(weekDayText(week[2]!)).toBe('No classes: holiday.');
    expect(week[0]!.classes).toHaveLength(2);
    expect(week[4]!.classes).toHaveLength(1);
  });

  it('over the end of the term the days say the term is over', () => {
    const week = weekFrom({ meetings: classes, start: utcDay(2026, 12, 3), holidays: new Set() });
    expect(week.map(weekDayText)).toEqual([
      'No classes.',
      '1 class, 9:00 AM to 9:50 AM.',
      'The term is over.',
      'The term is over.',
      'The term is over.',
      'The term is over.',
      'The term is over.',
    ]);
  });

  it('before the term starts it says so', () => {
    const week = weekFrom({ meetings: classes, start: utcDay(2026, 9, 14), holidays: new Set() });
    expect(new Set(week.slice(0, 5).map((d) => d.reason))).toEqual(new Set(['before_term']));
  });

  it('the span covers the schedule and today', () => {
    const span = scheduleSpan(classes, utcDay(2026, 10, 19));
    expect([isoDate(span.first), isoDate(span.last)]).toEqual(['2026-09-24', '2026-12-04']);
    expect(span.first.millisecondsSinceEpoch).toBe(utcDay(2026, 9, 24).millisecondsSinceEpoch);
    const late = scheduleSpan(classes, utcDay(2027, 1, 5));
    expect(late.last.millisecondsSinceEpoch).toBe(utcDay(2027, 1, 5).millisecondsSinceEpoch);
  });

  it('a week across the end of a month rolls over', () => {
    const week = weekFrom({ meetings: classes, start: utcDay(2026, 10, 29), holidays: new Set() });
    expect(week.map((d) => isoDate(d.day))).toEqual([
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
    ]);
  });
});
