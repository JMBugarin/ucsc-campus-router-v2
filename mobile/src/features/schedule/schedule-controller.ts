import { asyncData, asyncError, asyncLoading, valueOf, type AsyncValue } from '@/lib/async-value';
import { dartRemoveAt } from '@/lib/dart/list';
import { Store } from '@/lib/store';

import type { ImportResult, LocationInfo, Meeting } from './meeting';
import type { ScheduleRepository } from './schedule-repository';

/** What an import did, for the message shown afterwards. */
export class ImportSummary {
  constructor(
    readonly added: number,
    readonly alreadyThere: number,
    readonly notes: readonly string[],
  ) {}

  get message(): string {
    const already = this.alreadyThere > 0 ? ` (${this.alreadyThere} already there)` : '';
    return [`Added ${this.added} ${this.added === 1 ? 'class' : 'classes'}${already}.`, ...this.notes].join(' ');
  }
}

type Waiter<T> = { resolve: (value: T) => void; reject: (error: unknown) => void };

function answer<T>(waiters: Waiter<T>[], result: AsyncValue<T>): void {
  for (const w of waiters) {
    if (result.kind === 'data') w.resolve(result.value);
    else if (result.kind === 'error') w.reject(result.error);
  }
}

/** The saved classes. Each change is saved to the phone before it shows. */
export class ScheduleController extends Store<AsyncValue<readonly Meeting[]>> {
  private generation = 0;
  private changes = 0;
  private waiters: Waiter<readonly Meeting[]>[] = [];

  constructor(private readonly repo: ScheduleRepository) {
    super(asyncLoading());
    this.load();
  }

  /**
   * Counts the times the schedule got a value nobody was waiting for (Riverpod's new `.future`): a saved change,
   * reading it again, or a read that finishes after a change was already shown. What depends on the schedule works
   * itself out again on each; the first read finishing is not one, since whatever waited has the answer.
   */
  get revision(): number {
    return this.changes;
  }

  private publish(next: AsyncValue<readonly Meeting[]>): void {
    this.state = next;
    if (next.kind === 'loading') return;
    const waiting = this.waiters;
    this.waiters = [];
    answer(waiting, next);
  }

  private load(): void {
    const generation = ++this.generation;
    const settle = (result: AsyncValue<readonly Meeting[]>) => {
      if (generation !== this.generation) return;
      if (this.state.kind !== 'loading') this.changes++;
      this.publish(result);
    };
    this.repo.load().then(
      (meetings) => settle(asyncData(meetings)),
      (error: unknown) => settle(asyncError(error, this.state)),
    );
  }

  /** Reads the saved classes again; what was shown stays until then. A read still running is dropped. */
  reload(): Promise<void> {
    this.changes++;
    this.publish(asyncLoading(this.state));
    this.load();
    return this.meetings().then(
      () => undefined,
      () => undefined,
    );
  }

  /** The classes (`scheduleProvider.future`): now once read, otherwise the next value or error the schedule gets. */
  meetings(): Promise<readonly Meeting[]> {
    const s = this.state;
    if (s.kind === 'data') return Promise.resolve(s.value);
    if (s.kind === 'error') return Promise.reject(s.error);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  private get loaded(): readonly Meeting[] {
    return valueOf(this.state) ?? [];
  }

  async importText(text: string): Promise<ImportSummary> {
    return this.merge(await this.repo.importText(text));
  }

  async importCalendar(text: string): Promise<ImportSummary> {
    return this.merge(await this.repo.importCalendar(text));
  }

  /** Adds classes the student has checked one by one, after reading them from a picture. */
  addChecked(meetings: readonly Meeting[], notes: readonly string[] = []): Promise<ImportSummary> {
    return this.merge({ meetings, notes, locations: [] });
  }

  /** Adds one hand-typed class after checking it. */
  async add(meeting: Meeting): Promise<ImportSummary> {
    return this.merge(await this.repo.clean([meeting]));
  }

  /**
   * Marks [iso] (`2026-10-21`) as a day [meeting] does not meet. False if there is no room for another skipped date,
   * or the class is no longer in the schedule.
   */
  async skipDay(meeting: Meeting, iso: string, today: string): Promise<boolean> {
    const current = this.loaded;
    const i = current.findIndex((m) => meeting.sameClassAs(m));
    const updated = i < 0 ? null : current[i]!.skipping(iso, today);
    if (updated === null) return false;
    await this.replace(current.map((m, k) => (k === i ? updated : m)));
    return true;
  }

  /** Undoes [skipDay]: the class meets on [iso] again. */
  async restoreDay(meeting: Meeting, iso: string): Promise<void> {
    const current = this.loaded;
    const i = current.findIndex((m) => meeting.sameClassAs(m));
    if (i < 0) return;
    await this.replace(current.map((m, k) => (k === i ? m.meetingOn(iso) : m)));
  }

  /** Every day skipped for [meeting] meets again. */
  async restoreAllDays(meeting: Meeting): Promise<void> {
    const current = this.loaded;
    const i = current.findIndex((m) => meeting.sameClassAs(m));
    if (i < 0) return;
    let updated = current[i]!;
    for (const d of updated.skipDates) updated = updated.meetingOn(d);
    await this.replace(current.map((m, k) => (k === i ? updated : m)));
  }

  async removeAt(index: number): Promise<void> {
    await this.replace(dartRemoveAt(this.loaded, index));
  }

  clear(): Promise<void> {
    return this.replace([]);
  }

  private async merge(result: ImportResult): Promise<ImportSummary> {
    const existing = this.loaded;
    const fresh = result.meetings.filter((m) => !existing.some((e) => m.sameClassAs(e)));
    await this.replace([...existing, ...fresh]);
    return new ImportSummary(fresh.length, result.meetings.length - fresh.length, result.notes);
  }

  private async replace(meetings: readonly Meeting[]): Promise<void> {
    await this.repo.save(meetings);
    this.changes++;
    this.publish(asyncData(meetings));
  }
}

/**
 * What the campus data made of each class's room, to flag the ones it cannot place (`locationInfoProvider`). It is
 * worked out when first wanted, and again after each schedule change while something listens or waits; otherwise only
 * when next wanted. A schedule that failed to load is this store's error too; a failure to clean gives an empty list.
 */
export class LocationInfoStore extends Store<AsyncValue<readonly LocationInfo[]>> {
  private generation = 0;
  private running = false;
  private stale = true;
  private seen: number;
  private waiters: Waiter<readonly LocationInfo[]>[] = [];

  constructor(
    private readonly schedule: ScheduleController,
    private readonly repo: ScheduleRepository,
  ) {
    super(asyncLoading());
    this.seen = schedule.revision;
    schedule.subscribe(() => {
      if (schedule.revision === this.seen) return;
      this.seen = schedule.revision;
      this.generation++;
      this.running = false;
      this.stale = true;
      if (this.listened || this.waiters.length > 0) this.compute();
    });
  }

  protected override onListen(): void {
    if (this.stale && !this.running) this.compute();
  }

  /** The answer for the schedule as it is now (`locationInfoProvider.future`). */
  infos(): Promise<readonly LocationInfo[]> {
    const s = this.state;
    if (!this.stale && !this.running && s.kind !== 'loading') {
      return s.kind === 'data' ? Promise.resolve(s.value) : Promise.reject(s.error);
    }
    if (!this.running) this.compute();
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  private compute(): void {
    const generation = this.generation;
    this.running = true;
    this.stale = false;
    this.state = asyncLoading(this.state);
    const settle = (result: AsyncValue<readonly LocationInfo[]>) => {
      if (generation !== this.generation) return;
      this.running = false;
      this.state = result;
      const waiting = this.waiters;
      this.waiters = [];
      answer(waiting, result);
    };
    this.read().then(
      (infos) => settle(asyncData(infos)),
      (error: unknown) => settle(asyncError(error, this.state)),
    );
  }

  private async read(): Promise<readonly LocationInfo[]> {
    const meetings = await this.schedule.meetings();
    if (meetings.length === 0) return [];
    try {
      return (await this.repo.clean(meetings)).locations;
    } catch {
      return [];
    }
  }
}
