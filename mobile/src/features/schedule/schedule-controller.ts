import { asyncData, asyncError, asyncLoading, valueOf, type AsyncValue } from '@/lib/async-value';
import type { Dates } from '@/lib/campus/terms';
import { Store } from '@/lib/store';

import type { ImportResult, LocationInfo, Meeting } from './meeting';
import type { ScheduleRepository } from './schedule-repository';

/** What an import did, for the message shown afterwards. */
export class ImportSummary {
  constructor(
    readonly added: number,
    readonly alreadyThere: number,
    readonly notes: readonly string[],
    /** The added classes as they are saved. */
    readonly meetings: readonly Meeting[] = [],
  ) {}

  get title(): string {
    const already = this.alreadyThere > 0 ? ` (${this.alreadyThere} already there)` : '';
    const events = this.meetings.filter((m) => m.isEvent).length;
    const noun = events === 0 ? (this.added === 1 ? 'class' : 'classes') : events < this.added ? 'entries' : this.added === 1 ? 'event' : 'events';
    return `Added ${this.added} ${noun}${already}`;
  }

  get message(): string {
    return [this.title + '.', ...this.notes].join(' ');
  }
}

type Waiter<T> = { resolve: (value: T) => void; reject: (error: unknown) => void };

function answer<T>(waiters: Waiter<T>[], result: AsyncValue<T>): void {
  for (const w of waiters) {
    if (result.kind === 'data') w.resolve(result.value);
    else if (result.kind === 'error') w.reject(result.error);
  }
}

const allFields = (m: Meeting) => JSON.stringify(m.toJson());

/** The saved classes. Each change is saved to the phone before it shows. */
export class ScheduleController extends Store<AsyncValue<readonly Meeting[]>> {
  private generation = 0;
  private changes = 0;
  private waiters: Waiter<readonly Meeting[]>[] = [];
  private last: Promise<unknown> = Promise.resolve();
  /** What each change made of a class, or null if it took the class out. */
  private readonly became = new WeakMap<Meeting, Meeting | null>();

  constructor(private readonly repo: ScheduleRepository) {
    super(asyncLoading());
    this.load();
  }

  /**
   * Counts the times the schedule got a value nobody was waiting for (Riverpod's new `.future`): a saved change, or
   * reading it again. What depends on the schedule works itself out again on each; the first read finishing is not
   * one, since whatever waited has the answer.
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
      if (generation === this.generation) this.publish(result);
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

  /** Runs [work] on the classes as the changes before it left them, once a read still running is done. */
  private change<T>(work: (classes: readonly Meeting[]) => Promise<T>): Promise<T> {
    const done = this.last.then(async () => {
      await this.meetings().catch(() => undefined);
      return work(valueOf(this.state) ?? []);
    });
    this.last = done.catch(() => undefined);
    return done;
  }

  private placeIn(classes: readonly Meeting[], meeting: Meeting): number {
    let current = meeting;
    for (;;) {
      const index = classes.indexOf(current);
      if (index >= 0) return index;
      const next = this.became.get(current);
      if (next === null) return -1;
      if (next === undefined) break;
      current = next;
    }
    // A reload makes new objects. Prefer a complete match to distinguish equal classes.
    const fields = allFields(current);
    const equal = classes.findIndex((m) => allFields(m) === fields);
    return equal >= 0 ? equal : classes.findIndex((m) => current.sameClassAs(m));
  }

  /** [meeting] as the changes still being saved leave it, or null if they take it out. */
  asSaved(meeting: Meeting): Promise<Meeting | null> {
    return this.change(async (classes) => classes[this.placeIn(classes, meeting)] ?? null);
  }

  importText(text: string, term?: Dates): Promise<ImportSummary> {
    return this.merge(() => this.repo.importText(text, term));
  }

  importCalendar(text: string, term?: Dates): Promise<ImportSummary> {
    return this.merge(() => this.repo.importCalendar(text, term));
  }

  /** Adds classes the student has checked one by one, after reading them from a picture. */
  addChecked(meetings: readonly Meeting[], notes: readonly string[] = []): Promise<ImportSummary> {
    return this.merge(async () => ({ meetings, notes, locations: [] }));
  }

  /** Adds one hand-typed class after checking it. */
  add(meeting: Meeting): Promise<ImportSummary> {
    return this.merge(() => this.repo.clean([meeting]));
  }

  /** Only a newly skipped date earns an Undo. Null means the class is gone. */
  async skipDay(meeting: Meeting, iso: string, today: string): Promise<(() => Promise<void>) | 'already' | 'full' | null> {
    const skipped = await this.update(meeting, (m) => m.skips(iso) ? 'already' : m.skipping(iso, today) ?? 'full');
    if (skipped === null || typeof skipped === 'string') return skipped;
    return async () => {
      await this.update(skipped, (m) => m.meetingOn(iso));
    };
  }

  /** Puts [edited] in the place of [meeting], after checking it. False if [meeting] is no longer in the schedule. */
  async edit(meeting: Meeting, edited: Meeting): Promise<boolean> {
    const [checked] = (await this.repo.clean([edited])).meetings;
    return (await this.update(meeting, () => checked ?? null)) !== null;
  }

  /** Puts what [edit] makes of [meeting] in its place, and answers with it. */
  private update<T extends string>(meeting: Meeting, edit: (saved: Meeting) => Meeting | T | null): Promise<Meeting | T | null> {
    return this.change(async (classes) => {
      const i = this.placeIn(classes, meeting);
      const updated = i < 0 ? null : edit(classes[i]!);
      if (updated === null || typeof updated === 'string') return updated;
      await this.replace(classes.map((m, k) => (k === i ? updated : m)));
      // Restoring an earlier object must not leave a cycle when a reload replaces every identity.
      this.became.delete(updated);
      if (classes[i] !== updated) this.became.set(classes[i]!, updated);
      return updated;
    });
  }

  /**
   * Takes [meeting] out. The answer puts it back where it was, unless the class was added again since. Null if it was
   * gone already.
   */
  remove(meeting: Meeting): Promise<(() => Promise<void>) | null> {
    return this.change(async (classes) => {
      const i = this.placeIn(classes, meeting);
      if (i < 0) return null;
      const removed = classes[i]!;
      const copies = (all: readonly Meeting[]) => all.filter((m) => removed.sameClassAs(m)).length;
      await this.replace(classes.filter((_, k) => k !== i));
      this.became.set(removed, null);
      return () =>
        this.change(async (now) => {
          if (copies(now) < copies(classes)) {
            await this.replace([...now.slice(0, i), removed, ...now.slice(i)]);
            this.became.delete(removed);
          }
        });
    });
  }

  /** Takes all of [meetings] out. */
  removeAll(meetings: readonly Meeting[]): Promise<void> {
    return this.change((classes) => {
      const gone = new Set(meetings.map((m) => classes[this.placeIn(classes, m)]));
      return this.replace(classes.filter((m) => !gone.has(m)));
    });
  }

  private merge(read: () => Promise<ImportResult>): Promise<ImportSummary> {
    return this.change(async (existing) => {
      const result = await read();
      const fresh = result.meetings.filter((m) => !existing.some((e) => m.sameClassAs(e)));
      await this.replace([...existing, ...fresh]);
      return new ImportSummary(fresh.length, result.meetings.length - fresh.length, result.notes, fresh);
    });
  }

  private async replace(meetings: readonly Meeting[]): Promise<void> {
    await this.repo.save(meetings);
    this.generation++;
    this.changes++;
    this.publish(asyncData(meetings));
  }
}

/**
 * What the campus data made of each class's room, to flag the ones it cannot place. It is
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
