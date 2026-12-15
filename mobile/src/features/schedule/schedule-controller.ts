import type { AsyncValue } from '@/lib/async-value';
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

/** The saved classes. Each change is saved to the phone before it shows. */
export class ScheduleController extends Store<AsyncValue<readonly Meeting[]>> {
  private loading: Promise<void>;

  constructor(private readonly repo: ScheduleRepository) {
    super({ kind: 'loading' });
    this.loading = this.load();
  }

  private load(): Promise<void> {
    return this.repo.load().then(
      (meetings) => {
        this.state = { kind: 'data', value: meetings };
      },
      (error: unknown) => {
        this.state = { kind: 'error', error };
      },
    );
  }

  /** Reads the saved classes again, after a load that failed. */
  reload(): Promise<void> {
    this.state = { kind: 'loading' };
    return (this.loading = this.load());
  }

  /** The classes once loaded (`scheduleProvider.future`). Throws what stopped the load. */
  async meetings(): Promise<readonly Meeting[]> {
    await this.loading;
    const s = this.state;
    if (s.kind === 'error') throw s.error;
    return s.kind === 'data' ? s.value : this.meetings();
  }

  private get loaded(): readonly Meeting[] {
    return this.state.kind === 'data' ? this.state.value : [];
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
    this.state = { kind: 'data', value: meetings };
  }
}

/**
 * What the campus data made of each class's room, to flag the ones it cannot place. Like the Flutter provider it is
 * worked out when first wanted, and again after each schedule change while something listens; until then it keeps
 * the last answer. A failure gives an empty list.
 */
export class LocationInfoStore extends Store<readonly LocationInfo[]> {
  private runs = 0;
  private latest: Promise<readonly LocationInfo[]> | null = null;

  constructor(
    private readonly schedule: ScheduleController,
    private readonly repo: ScheduleRepository,
  ) {
    super([]);
    schedule.subscribe(() => {
      this.latest = null;
      if (this.listened) void this.infos();
    });
  }

  protected override onListen(): void {
    void this.infos();
  }

  /** The answer for the schedule as it is now (`locationInfoProvider.future`). */
  infos(): Promise<readonly LocationInfo[]> {
    return (this.latest ??= this.refresh());
  }

  private async refresh(): Promise<readonly LocationInfo[]> {
    const run = ++this.runs;
    const infos = await this.read();
    if (run === this.runs) this.state = infos;
    return infos;
  }

  private async read(): Promise<readonly LocationInfo[]> {
    try {
      const meetings = await this.schedule.meetings();
      if (meetings.length === 0) return [];
      return (await this.repo.clean(meetings)).locations;
    } catch {
      return [];
    }
  }
}
