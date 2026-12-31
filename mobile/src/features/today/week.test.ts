import { isoDate, utcDay } from '@/lib/time/pacific';
import { meeting } from '@/test/helpers';

import { scheduleSpan } from './week';

const cls = ({ course = 'XYZ 10', days = [0, 2, 4], start = '09:00', end = '09:50' } = {}) =>
  meeting({ course, days, start, end });

describe('the days of a schedule', () => {
  const classes = [cls(), cls({ course: 'ABC 20', days: [0, 2], start: '13:00', end: '13:50' })];

  it('the span covers the schedule and today', () => {
    const span = scheduleSpan(classes, utcDay(2026, 10, 19));
    expect([isoDate(span.first), isoDate(span.last)]).toEqual(['2026-09-24', '2026-12-04']);
    expect(span.first.millisecondsSinceEpoch).toBe(utcDay(2026, 9, 24).millisecondsSinceEpoch);
    const late = scheduleSpan(classes, utcDay(2027, 1, 5));
    expect(late.last.millisecondsSinceEpoch).toBe(utcDay(2027, 1, 5).millisecondsSinceEpoch);
  });
});
