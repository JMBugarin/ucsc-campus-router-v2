import { asyncData, asyncError, asyncLoading, type AsyncValue } from '@/lib/async-value';
import type { AcademicCalendar } from '@/lib/campus/academic-calendar';
import { holidaysOf, type Term } from '@/lib/campus/terms';
import { Store } from '@/lib/store';

import { withFinals } from '../schedule/finals';
import type { Meeting } from '../schedule/meeting';
import type { ScheduleController } from '../schedule/schedule-controller';
import type { SettingsController } from '../settings/settings';
import { planReminders } from './reminder-planner';
import type { ReminderSync } from './reminder-sync';

export const reminderProblem = "Couldn't set up reminders on this phone.";

/**
 * Keeps the phone's scheduled reminders in step with the saved schedule and the settings. Its value is a message
 * when reminders could not be set up, otherwise null; a schedule that failed to load is its error. It plans again when
 * the schedule gets a new value or the settings change, and when the app comes back to the foreground. Plans run one
 * at a time; a change during a plan starts one more after it.
 */
export class ReminderController extends Store<AsyncValue<string | null>> {
  private running: Promise<void> | null = null;
  private again = false;
  private seen: number;

  constructor(
    private readonly schedule: ScheduleController,
    private readonly settings: SettingsController,
    private readonly terms: readonly Term[],
    private readonly academic: AcademicCalendar,
    private readonly sync: ReminderSync,
    private readonly clock: () => number,
  ) {
    super(asyncLoading());
    this.seen = schedule.revision;
    schedule.subscribe(() => {
      if (schedule.revision === this.seen) return;
      this.seen = schedule.revision;
      void this.replan();
    });
    settings.subscribe(() => void this.replan());
    void this.replan();
  }

  /** Plans again. Resolves once the plan follows the latest schedule and settings. */
  replan(): Promise<void> {
    this.again = true;
    return (this.running ??= this.loop());
  }

  /** Resolves when no plan is running. */
  settled(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private async loop(): Promise<void> {
    try {
      while (this.again) {
        if (this.state.kind !== 'loading') this.state = asyncLoading(this.state);
        // Read the latest snapshot after waking, even if a save or reload superseded the awaited result.
        await this.schedule.meetings().catch(() => undefined);
        const schedule = this.schedule.state;
        if (schedule.kind === 'loading') continue;
        this.again = false;
        this.state = schedule.kind === 'error' ? asyncError(schedule.error, this.state) : await this.plan(schedule.value);
      }
    } finally {
      this.running = null;
    }
  }

  private async plan(meetings: readonly Meeting[]): Promise<AsyncValue<string | null>> {
    const settings = this.settings.state;
    const now = this.clock();
    try {
      if (!settings.remindersOn || meetings.length === 0) {
        if (this.sync.hasAny) await this.sync.clear(now);
        return asyncData(null);
      }
      const holidays = holidaysOf(this.terms, this.academic);
      await this.sync.apply(
        planReminders({
          meetings: withFinals(meetings, this.academic, holidays),
          now,
          holidays,
          leadMinutes: settings.remindLeadMinutes,
          sent: new Set(this.sync.firedKeys(now)),
        }),
        now,
      );
      return asyncData(null);
    } catch {
      return asyncData(reminderProblem);
    }
  }
}
