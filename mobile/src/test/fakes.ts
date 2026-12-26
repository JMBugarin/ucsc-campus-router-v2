import type { ActivitySender, Sent } from '@/features/activity/activity';
import type { Reminder, ReminderScheduler } from '@/features/reminders/reminder';
import type { ImportResult, Meeting } from '@/features/schedule/meeting';
import type { ScheduleRepository } from '@/features/schedule/schedule-repository';
import type { Departures, FeedbackResult, RoomFeedback, TransitClient } from '@/lib/transit/transit-client';
import type { MigrationStorage, MigrationTransaction } from '@/lib/storage/flutter-migration';
import type { KeyValueStorage } from '@/lib/storage/stored-prefs';

/** Records what would have been shown, scheduled and cancelled on the phone. */
export class FakeReminderScheduler implements ReminderScheduler {
  allowed = true;
  failing = false;
  readonly shown: string[] = [];
  /** key -> when, in milliseconds since 1970. */
  readonly scheduled = new Map<string, number>();
  readonly cancelled: string[] = [];
  scheduleCalls = 0;
  /** Makes scheduling fail while showing still works. */
  scheduleFails = false;
  scheduleAttempts = 0;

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
    this.scheduleAttempts++;
    this.check();
    if (this.scheduleFails) throw new Error('could not schedule');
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

/** Answers with what [answers] says for a stop, or fails for a stop without an answer. */
export class FakeTransit implements TransitClient {
  readonly answers = new Map<string, Departures>();
  readonly asked: string[] = [];
  readonly sent: RoomFeedback[] = [];
  next: FeedbackResult = 'ok';
  /** When set, answers wait for it, like a slow connection. */
  hold: Promise<void> | null = null;

  async departures(stop: string): Promise<Departures> {
    this.asked.push(stop);
    await this.hold;
    const answer = this.answers.get(stop);
    if (answer === undefined) throw new Error('no connection');
    return answer;
  }

  async sendFeedback(feedback: RoomFeedback): Promise<FeedbackResult> {
    if (this.next === 'ok') this.sent.push(feedback);
    await this.hold;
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
  /** Makes loading fail with this. */
  loadFails: unknown = null;
  /** When true, each load waits in [pendingLoads] until the test settles it. */
  holdLoads = false;
  readonly pendingLoads: { resolve: (meetings: Meeting[]) => void; reject: (error: unknown) => void }[] = [];

  constructor(stored: readonly Meeting[] = []) {
    this.stored = [...stored];
  }

  private async result(): Promise<ImportResult> {
    await this.hold;
    if (this.failWith !== null) throw this.failWith;
    return this.nextImport ?? { meetings: [], notes: [], locations: [] };
  }

  async load(): Promise<Meeting[]> {
    if (this.holdLoads) return new Promise((resolve, reject) => this.pendingLoads.push({ resolve, reject }));
    if (this.loadFails !== null) throw this.loadFails;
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

/** An in-memory kv-store. Writes can be held until [release], or take the time given in [delays], one per write. */
export class FakeStorage implements KeyValueStorage, MigrationStorage {
  readonly rows = new Map<string, string>();
  readonly writes: string[] = [];
  readonly delays: number[] = [];
  failing = false;
  /** Keys whose next write fails, once each. A transaction with one of them stores nothing. */
  readonly failNext = new Set<string>();
  private gate: Promise<void> | null = null;
  private open = () => {};

  constructor(rows: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(rows)) this.rows.set(k, v);
  }

  hold(): void {
    this.gate = new Promise((go) => (this.open = go));
  }

  release(): void {
    this.open();
    this.gate = null;
  }

  private async pause(): Promise<void> {
    await this.gate;
    const ms = this.delays.shift() ?? 0;
    if (ms > 0) await new Promise((go) => setTimeout(go, ms));
    if (this.failing) throw new Error('disk full');
  }

  async getAllKeysAsync(): Promise<string[]> {
    return [...this.rows.keys()];
  }
  async getItemAsync(key: string): Promise<string | null> {
    return this.rows.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    await this.pause();
    if (this.failNext.delete(key)) throw new Error(`could not write ${key}`);
    this.writes.push(`set ${key}=${value}`);
    this.rows.set(key, value);
  }
  async transaction(task: (tx: MigrationTransaction) => Promise<void>): Promise<void> {
    await this.pause();
    const rows = new Map(this.rows);
    await task({
      get: async (key) => rows.get(key) ?? null,
      insertIfAbsent: async (key, value) => {
        if (rows.has(key)) return false;
        if (this.failNext.delete(key)) throw new Error(`could not write ${key}`);
        rows.set(key, value);
        return true;
      },
      remove: async (key) => {
        rows.delete(key);
      },
    });
    this.rows.clear();
    for (const [key, value] of rows) this.rows.set(key, value);
  }
  async removeItemAsync(key: string): Promise<boolean> {
    await this.pause();
    this.writes.push(`remove ${key}`);
    return this.rows.delete(key);
  }
}

/** Records the links the app tried to open. */
export class FakeUrlOpener {
  readonly opened: string[] = [];
  succeeds = true;

  readonly open = async (url: string): Promise<boolean> => {
    this.opened.push(url);
    return this.succeeds;
  };
}
