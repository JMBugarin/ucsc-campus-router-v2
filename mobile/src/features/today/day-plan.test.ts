import { dartDateTimeParse } from '@/lib/dart/date';
import { isoDate, isoWithOffset, pacificTime, utcDay } from '@/lib/time/pacific';
import { utcMs } from '@/lib/time/tz-date-time';
import { fixture } from '@/test/helpers';

import { Meeting } from '../schedule/meeting';
import { daySummary, planDay, type DayState } from './day-plan';

type Case = {
  name: string;
  now: string;
  meetings: string[];
  expect: {
    state: string;
    reason: string | null;
    current_start: string | null;
    next_start: string | null;
    today_starts: string[];
    next_is_today?: boolean;
    starts_in_min?: number;
  };
};

const data = fixture<{ holidays: string[]; meetings: Record<string, Record<string, unknown>>; cases: Case[] }>('schedule_cases');
const holidays = new Set(data.holidays);
const named = new Map(Object.entries(data.meetings).map(([k, v]) => [k, Meeting.fromJson(v)]));
const states: Record<string, DayState> = {
  in_class: 'inClass',
  before_classes: 'beforeClasses',
  between_classes: 'betweenClasses',
  done_for_today: 'doneForToday',
  no_classes_today: 'noClasses',
};

describe('the day logic against fixtures/schedule_cases.json, recorded from the Python the app replaced', () => {
  it('has the shared cases', () => {
    expect(data.cases.length).toBeGreaterThanOrEqual(15);
  });

  it.each(data.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const want = c.expect;
    const now = dartDateTimeParse(c.now).ms;
    const plan = planDay({ meetings: c.meetings.map((n) => named.get(n)!), now, holidays });
    expect(plan.state).toBe(states[want.state]);
    expect(plan.reason).toBe(want.reason);
    expect(plan.current === null ? null : isoWithOffset(plan.current.start)).toBe(want.current_start);
    expect(plan.next === null ? null : isoWithOffset(plan.next.start)).toBe(want.next_start);
    expect(plan.classes.map((o) => isoWithOffset(o.start))).toEqual(want.today_starts);
    const next = plan.next;
    if (next !== null) {
      expect(isoDate(next.start) === isoDate(pacificTime(now))).toBe(want.next_is_today);
      expect(Math.abs(Math.trunc(next.start.difference(pacificTime(now)) / 1000) / 60 - want.starts_in_min!)).toBeLessThanOrEqual(0.06);
    }
  });
});

describe('around a clock change', () => {
  const early = new Meeting({
    course: 'XYZ 10',
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '08:00',
    end: '09:00',
    startDate: '2026-09-24',
    endDate: '2027-06-04',
  });

  it('a class at 8 AM is still at 8 AM after the clocks go back (2026-11-01)', () => {
    const plan = planDay({ meetings: [early], now: utcMs(2026, 11, 1, 12), holidays: new Set() });
    expect(plan.classes.map((o) => isoWithOffset(o.start))).toEqual(['2026-11-01T08:00:00-08:00']);
    expect(plan.state).toBe('beforeClasses');
  });

  it('and after they go forward (2027-03-14)', () => {
    const plan = planDay({ meetings: [early], now: utcMs(2027, 3, 14, 12), holidays: new Set() });
    expect(plan.classes.map((o) => isoWithOffset(o.start))).toEqual(['2027-03-14T08:00:00-07:00']);
  });

  it('the next class across the change is the right number of minutes away', () => {
    // 11 PM Pacific on Oct 31 (PDT) to 8 AM Nov 1 (PST) is nine hours on the wall clock and ten really.
    const now = utcMs(2026, 11, 1, 6);
    const plan = planDay({ meetings: [early], now, holidays: new Set() });
    expect(Math.trunc(plan.next!.start.difference(pacificTime(now)) / 60000)).toBe(10 * 60);
  });
});

describe('the summary line', () => {
  const lecture = new Meeting({
    course: 'XYZ 10',
    component: 'Lecture',
    days: [0],
    start: '14:40',
    end: '15:45',
    location: 'Kresge Acad 3201',
    startDate: '2026-09-24',
    endDate: '2026-12-04',
  });
  const summary = (now: number, viewDay: ReturnType<typeof utcDay> | null = null) =>
    daySummary(planDay({ meetings: [lecture], now, holidays: new Set(), viewDay }), now);

  it('before class', () => {
    expect(summary(utcMs(2026, 10, 12, 19))).toBe('Next: XYZ 10 Lecture at 2:40 PM in 2 h 40 min.');
  });

  it('in class', () => {
    expect(summary(utcMs(2026, 10, 12, 22))).toBe(
      'In XYZ 10 Lecture until 3:45 PM (45 min left). Next: Mon, Oct 19 at 2:40 PM, XYZ 10 Lecture.',
    );
  });

  it('after the last class', () => {
    expect(summary(utcMs(2026, 10, 13, 2))).toBe('Done for today. Next class: Mon, Oct 19 at 2:40 PM, XYZ 10 Lecture.');
  });

  it('a day with no class', () => {
    expect(summary(utcMs(2026, 10, 13, 19))).toBe('No classes today. Next class: Mon 2:40 PM, XYZ 10 Lecture.');
  });

  it('a class a week or more away is named by its date', () => {
    const winter = lecture.copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
    const over = (day: number) => {
      const now = utcMs(2026, 12, day, 20);
      return daySummary(planDay({ meetings: [winter], now, holidays: new Set() }), now);
    };
    expect(over(26)).toBe("The term hasn't started yet. Next class: Mon, Jan 4 at 2:40 PM, XYZ 10 Lecture.");
    expect(over(28)).toBe("The term hasn't started yet. Next class: Mon, Jan 4 at 2:40 PM, XYZ 10 Lecture.");
    expect(over(29)).toBe("The term hasn't started yet. Next class: Mon 2:40 PM, XYZ 10 Lecture.");
  });

  it('another day', () => {
    expect(summary(utcMs(2026, 10, 12, 19), utcDay(2026, 10, 19))).toBe('1 class, 2:40 PM to 3:45 PM.');
    expect(summary(utcMs(2026, 10, 12, 19), utcDay(2026, 10, 17))).toBe('No classes: weekend.');
  });
});
