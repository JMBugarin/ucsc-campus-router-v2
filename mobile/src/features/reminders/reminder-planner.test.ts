import { utcMs } from '@/lib/time/tz-date-time';
import { meeting, mondayNoon } from '@/test/helpers';

import { planReminders } from './reminder-planner';

const classes = [
  meeting({ days: [0, 2, 4] }),
  meeting({ course: 'ABC 20', days: [1], start: '09:00', end: '09:50', location: '' }),
];

describe('planReminders', () => {
  it('a reminder a lead time before each class over the next week, soonest first', () => {
    const plan = planReminders({ meetings: classes, now: mondayNoon, holidays: new Set(), leadMinutes: 10 });
    expect(plan.map((r) => r.key)).toEqual([
      '2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201',
      '2026-10-13T09:00:00-07:00|class|ABC 20 Lecture|',
      '2026-10-14T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201',
      '2026-10-16T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201',
    ]);
    expect(plan[0]!.inSeconds).toBe(150 * 60);
    expect(plan[0]!.title).toBe('XYZ 10 Lecture in 10 min');
    expect(plan[0]!.body).toBe('Kresge Acad 3201 at 2:40 PM.');
  });

  it('a class without a room says only when it starts', () => {
    const plan = planReminders({ meetings: classes, now: mondayNoon, holidays: new Set(), leadMinutes: 5 });
    expect(plan.find((r) => r.key.startsWith('2026-10-13'))!.body).toBe('Starts at 9:00 AM.');
  });

  it('a lead of zero reminds at the start', () => {
    const plan = planReminders({ meetings: classes, now: mondayNoon, holidays: new Set(), leadMinutes: 0 });
    expect(plan[0]!.inSeconds).toBe(160 * 60);
    expect(plan[0]!.title).toBe('XYZ 10 Lecture is starting');
  });

  it('a class whose reminder time has passed gets none, and a sent one is not repeated', () => {
    const late = utcMs(2026, 10, 12, 21, 35);
    expect(planReminders({ meetings: classes, now: late, holidays: new Set(), leadMinutes: 10 })[0]!.key.startsWith('2026-10-13')).toBe(
      true,
    );
    const sent = planReminders({
      meetings: classes,
      now: mondayNoon,
      holidays: new Set(),
      leadMinutes: 10,
      sent: new Set(['2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201']),
    });
    expect(sent[0]!.key.startsWith('2026-10-13')).toBe(true);
  });

  it('two classes at the same time get a reminder each', () => {
    const exam = meeting({ course: 'ABC 20', component: 'Midterm', days: [0], location: 'Kresge Acad 3201' });
    const plan = planReminders({ meetings: [meeting({ days: [0] }), exam], now: mondayNoon, holidays: new Set(), leadMinutes: 10 });
    expect(plan.map((r) => r.title)).toEqual(['XYZ 10 Lecture in 10 min', 'ABC 20 Midterm in 10 min']);
    expect(new Set(plan.map((r) => r.key)).size).toBe(2);
  });

  it('holidays and skipped days are left out', () => {
    const withSkip = meeting({ days: [0, 1, 2, 3, 4, 5, 6] }).skipping('2026-10-13', '2026-10-12')!;
    const plan = planReminders({ meetings: [withSkip], now: mondayNoon, holidays: new Set(['2026-10-14']), leadMinutes: 10 });
    const days = plan.map((r) => r.key.substring(0, 10));
    expect(days).not.toContain('2026-10-13');
    expect(days).not.toContain('2026-10-14');
    expect(new Set(days)).toEqual(new Set(['2026-10-12', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18']));
  });

  it('nothing is planned beyond the week', () => {
    const plan = planReminders({ meetings: classes, now: mondayNoon, holidays: new Set(), leadMinutes: 10 });
    expect(plan.every((r) => r.key < '2026-10-19')).toBe(true);
  });

  it('across the clocks going back, a class keeps its wall-clock time and the lead is real minutes', () => {
    const daily = meeting({ days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '09:00' });
    const plan = planReminders({ meetings: [daily], now: utcMs(2026, 10, 31, 19), holidays: new Set(), leadMinutes: 10 });
    expect(plan.slice(0, 2).map((r) => r.key)).toEqual(['2026-11-01T08:00:00-08:00|class|XYZ 10 Lecture|Kresge Acad 3201', '2026-11-02T08:00:00-08:00|class|XYZ 10 Lecture|Kresge Acad 3201']);
    expect(plan[0]!.inSeconds).toBe((21 * 60 - 10) * 60);
  });
});
