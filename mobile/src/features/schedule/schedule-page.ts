import { Store } from '@/lib/store';
import type { Prefs } from '@/lib/storage/prefs';

export type ScheduleView = 'week' | 'day';
export type WeekView = 'list' | 'calendar';

const weekKey = 'week_view';

/** What the Schedule page has open: the name of a quarter, and how it shows it. The phone keeps the last choice for the week. */
export class SchedulePage extends Store<{ readonly open: string | null; readonly view: ScheduleView; readonly week: WeekView }> {
  constructor(private readonly prefs: Prefs) {
    super({ open: null, view: 'week', week: prefs.getString(weekKey) === 'calendar' ? 'calendar' : 'list' });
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

  async showWeek(week: WeekView): Promise<void> {
    this.state = { ...this.state, week };
    await this.prefs.setString(weekKey, week);
  }
}
