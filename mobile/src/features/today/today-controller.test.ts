import { utcDay } from '@/lib/time/pacific';
import type { Services } from '@/services';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { dayPlanOf } from '@/test/day-plan';

import { MinuteClock } from './today-controller';

/** `container.read(dayPlanProvider).requireValue`. */
function plan(s: Services) {
  const p = dayPlanOf(s.schedule.state, s.terms, s.viewedDay.state, s.now.state);
  if (p.kind !== 'data') throw new Error(`the day plan is ${p.kind}`);
  return p.value;
}

describe('today', () => {
  it('the day follows the saved schedule and the clock', async () => {
    const s = new TestRig({ stored: [meeting()], now: mondayNoon }).services();
    await s.schedule.meetings();
    const p = plan(s);
    expect(p.isToday).toBe(true);
    expect(p.state).toBe('beforeClasses');
    expect(p.classes.map((o) => o.label)).toEqual(['XYZ 10 Lecture']);
    expect(p.next!.label).toBe('XYZ 10 Lecture');
  });

  it('with no classes there is no plan to show beyond the reason', async () => {
    const s = new TestRig({ now: mondayNoon }).services();
    await s.schedule.meetings();
    const p = plan(s);
    expect([p.state, p.reason, p.next]).toEqual(['noClasses', 'no_schedule', null]);
  });

  it('another day is shown by its date and has no now or next', async () => {
    const s = new TestRig({ stored: [meeting()], now: mondayNoon }).services();
    await s.schedule.meetings();
    s.viewedDay.show({ year: 2026, month: 10, day: 14 });
    const p = plan(s);
    expect([p.isToday, p.day.equals(utcDay(2026, 10, 14)), p.classes.length, p.next]).toEqual([false, true, 1, null]);
  });

  it('picking today goes back to today rather than a fixed date', () => {
    const s = new TestRig({ stored: [meeting()], now: mondayNoon }).services();
    s.viewedDay.show({ year: 2026, month: 10, day: 12 });
    expect(s.viewedDay.state).toBeNull();
  });

  it('changing the schedule recomputes the day', async () => {
    const s = new TestRig({ stored: [meeting()], now: mondayNoon }).services();
    await s.schedule.meetings();
    expect(plan(s).classes).toHaveLength(1);
    await s.schedule.removeAll(await s.schedule.meetings());
    expect(plan(s).classes).toHaveLength(0);
  });

  it('is loading until the schedule is read, and shows the error if it cannot be', async () => {
    const s = new TestRig({ now: mondayNoon }).services();
    expect(dayPlanOf(s.schedule.state, s.terms, null, s.now.state).kind).toBe('loading');
    const error = new Error('broken');
    expect(dayPlanOf({ kind: 'error', error }, s.terms, null, s.now.state)).toEqual({ kind: 'error', error });
  });
});

describe('the minute clock', () => {
  it('ticks with the clock it is given and can be refreshed', () => {
    jest.useFakeTimers();
    try {
      let now = mondayNoon;
      const clock = new MinuteClock(() => now, 60_000);
      now += 30_000;
      expect(clock.state).toBe(mondayNoon);
      jest.advanceTimersByTime(60_000);
      expect(clock.state).toBe(mondayNoon + 30_000);
      now += 1;
      clock.refresh();
      expect(clock.state).toBe(mondayNoon + 30_001);
      clock.dispose();
    } finally {
      jest.useRealTimers();
    }
  });
});
