import { holidaysOf, type Term } from '@/lib/campus/terms';
import { Store } from '@/lib/store';

import type { ScheduleController } from '../schedule/schedule-controller';
import type { SettingsController } from '../settings/settings';
import { planReminders } from './reminder-planner';
import type { ReminderSync } from './reminder-sync';

export const reminderProblem = "Couldn't set up reminders on this phone.";

/**
 * Keeps the phone's scheduled reminders in step with the saved schedule and the settings. Its state is a message
 * when reminders could not be set up, otherwise null. It plans again when the schedule or settings change, and when
 * the app comes back to the foreground. Plans run one at a time; a change during a plan starts one more after it.
 */
export class ReminderController extends Store<string | null> {
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly schedule: ScheduleController,
    private readonly settings: SettingsController,
    private readonly terms: readonly Term[],
    private readonly sync: ReminderSync,
    private readonly clock: () => number,
  ) {
    super(null);
    schedule.subscribe(() => void this.replan());
    settings.subscribe(() => void this.replan());
    void this.replan();
  }

  /** Plans again. Resolves once the plan follows the latest schedule and settings. */
  replan(): Promise<void> {
    this.again = true;
    return (this.running ??= this.loop());
  }

  /** Resolves when no plan is running (`reminderControllerProvider.future` in the Flutter tests). */
  settled(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private async loop(): Promise<void> {
    try {
      while (this.again) {
        this.again = false;
        this.state = await this.plan();
      }
    } finally {
      this.running = null;
    }
  }

  private async plan(): Promise<string | null> {
    let meetings;
    try {
      meetings = await this.schedule.meetings();
    } catch {
      return null;
    }
    const settings = this.settings.state;
    const now = this.clock();
    try {
      if (!settings.remindersOn || meetings.length === 0) {
        if (this.sync.hasAny) await this.sync.clear(now);
        return null;
      }
      await this.sync.apply(
        planReminders({
          meetings,
          now,
          holidays: holidaysOf(this.terms),
          leadMinutes: settings.remindLeadMinutes,
          sent: new Set(this.sync.firedKeys(now)),
        }),
        now,
      );
      return null;
    } catch {
      return reminderProblem;
    }
  }
}
