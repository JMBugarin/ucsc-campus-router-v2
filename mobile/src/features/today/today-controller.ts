import { isoDate, pacificTime, utcDay, type YearMonthDay } from '@/lib/time/pacific';
import { Store } from '@/lib/store';

import type { Day } from './day-plan';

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
