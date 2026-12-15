import type { ActivitySender, Sent } from '@/features/activity/activity';
import type { Reminder, ReminderScheduler } from '@/features/reminders/reminder';
import type { ImportResult, Meeting } from '@/features/schedule/meeting';
import type { ScheduleRepository } from '@/features/schedule/schedule-repository';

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

/** Stands in for the phone's storage and the schedule reader. */
export class FakeScheduleRepository implements ScheduleRepository {
  stored: Meeting[];
  nextImport: ImportResult | null = null;
  failWith: unknown = null;
  readonly calls: string[] = [];
  /** When set, imports wait for it, like a slow reader. */
  hold: Promise<void> | null = null;
  /** When set, saving waits for it; [saveFails] makes saving throw. */
  saveHold: Promise<void> | null = null;
  saveFails: unknown = null;

  constructor(stored: readonly Meeting[] = []) {
    this.stored = [...stored];
  }

  private async result(): Promise<ImportResult> {
    await this.hold;
    if (this.failWith !== null) throw this.failWith;
    return this.nextImport ?? { meetings: [], notes: [], locations: [] };
  }

  async load(): Promise<Meeting[]> {
    return [...this.stored];
  }

  async save(meetings: readonly Meeting[]): Promise<void> {
    await this.saveHold;
    if (this.saveFails !== null) throw this.saveFails;
    this.stored = [...meetings];
  }

  async importText(text: string): Promise<ImportResult> {
    this.calls.push(`text:${text}`);
    return this.result();
  }

  async importCalendar(text: string): Promise<ImportResult> {
    this.calls.push(`ics:${text}`);
    return this.result();
  }

  async clean(meetings: readonly Meeting[]): Promise<ImportResult> {
    this.calls.push(`clean:${meetings.length}`);
    await this.hold;
    if (this.failWith !== null) throw this.failWith;
    return (
      this.nextImport ?? {
        meetings,
        notes: [],
        locations: meetings.map(() => ({ kind: 'building', buildingName: 'Some Hall', roomKnown: null })),
      }
    );
  }
}
