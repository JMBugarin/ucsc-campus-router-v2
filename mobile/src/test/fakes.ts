import type { ActivitySender, Sent } from '@/features/activity/activity';
import type { Reminder, ReminderScheduler } from '@/features/reminders/reminder';

/** Records what would have been shown, scheduled and cancelled on the phone. */
export class FakeReminderScheduler implements ReminderScheduler {
  allowed = true;
  failing = false;
  readonly shown: string[] = [];
  /** key -> when, in milliseconds since 1970. */
  readonly scheduled = new Map<string, number>();
  readonly cancelled: string[] = [];
  scheduleCalls = 0;

  private check(): void {
    if (this.failing) throw new Error('notifications are broken');
  }

  async requestPermission(): Promise<boolean> {
    return this.allowed;
  }

  async show(reminder: Reminder): Promise<void> {
    this.check();
    this.shown.push(reminder.key);
  }

  async schedule(reminder: Reminder, atMs: number): Promise<void> {
    this.check();
    this.scheduleCalls++;
    this.scheduled.set(reminder.key, atMs);
  }

  async cancel(key: string): Promise<void> {
    this.cancelled.push(key);
    this.scheduled.delete(key);
  }
}

/** Records the weekly pings and withdrawals that went through, and answers with [next]. */
export class FakeActivitySender implements ActivitySender {
  readonly recorded: [string, string][] = [];
  readonly withdrawn: string[] = [];
  next: Sent = 'ok';

  async record(install: string, week: string): Promise<Sent> {
    if (this.next === 'ok') this.recorded.push([install, week]);
    return this.next;
  }

  async withdraw(install: string): Promise<Sent> {
    if (this.next === 'ok') this.withdrawn.push(install);
    return this.next;
  }
}
