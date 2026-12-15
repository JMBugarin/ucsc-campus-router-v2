import { asyncData, asyncError, asyncLoading, shown, type AsyncValue } from '@/lib/async-value';
import { holidaysOf, type Term } from '@/lib/campus/terms';
import { isoDate, pacificTime, utcDay, type YearMonthDay } from '@/lib/time/pacific';
import { Store } from '@/lib/store';

import type { Meeting } from '../schedule/meeting';
import { planDay, type Day, type DayPlan } from './day-plan';

/** The day the day picker is showing; null means today (whatever today is when you look). */
export class ViewedDay extends Store<Day | null> {
  constructor(private readonly clock: () => number) {
    super(null);
  }

  show(day: YearMonthDay): void {
    const picked = utcDay(day.year, day.month, day.day);
    this.state = isoDate(picked) === isoDate(pacificTime(this.clock())) ? null : picked;
  }

  backToToday(): void {
    this.state = null;
  }
}

/** The current time in milliseconds, refreshed every [intervalMs] so "in 40 min" stays right. Tests pass null. */
export class MinuteClock extends Store<number> {
  private readonly timer: ReturnType<typeof setInterval> | null;

  constructor(
    private readonly clock: () => number,
    intervalMs: number | null = 60_000,
  ) {
    super(clock());
    this.timer = intervalMs === null ? null : setInterval(() => this.refresh(), intervalMs);
  }

  refresh(): void {
    this.state = this.clock();
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }
}

/**
 * What Today shows: worked out on the phone from the saved schedule and the clock. While the schedule is read again,
 * the plan follows what it showed before.
 */
export function dayPlanOf(
  schedule: AsyncValue<readonly Meeting[]>,
  terms: readonly Term[],
  viewDay: Day | null,
  now: number,
): AsyncValue<DayPlan> {
  const s = shown(schedule);
  if (s.kind === 'error') return asyncError(s.error);
  if (s.kind !== 'data') return asyncLoading();
  return asyncData(planDay({ meetings: s.value, now, holidays: holidaysOf(terms), viewDay }));
}
