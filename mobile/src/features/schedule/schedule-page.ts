import { Store } from '@/lib/store';

export type ScheduleView = 'week' | 'day';

/** What the Schedule page has open: the name of a quarter, and how it shows it. */
export class SchedulePage extends Store<{ readonly open: string | null; readonly view: ScheduleView }> {
  constructor() {
    super({ open: null, view: 'week' });
  }

  open(quarter: string): void {
    this.state = { ...this.state, open: quarter };
  }

  close(): void {
    this.state = { ...this.state, open: null };
  }

  show(view: ScheduleView): void {
    this.state = { ...this.state, view };
  }
}
