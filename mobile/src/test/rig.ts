import type { Meeting } from '@/features/schedule/meeting';
import { createServices, type Services } from '@/services';
import { MapPrefs, type PrefValue } from '@/lib/storage/prefs';

import { FakeReminderScheduler, FakeScheduleRepository } from './fakes';
import { testCampus, testHousing, testTerms } from './helpers';

/** The app's services with fakes for the phone, exposed so tests can look at them (the Flutter tests' `TestRig`). */
export class TestRig {
  readonly schedule: FakeScheduleRepository;
  readonly scheduler = new FakeReminderScheduler();
  /** Shared by every [services] call, so a second call is the app started again. */
  readonly prefs: MapPrefs;
  /** Pins the app's clock when set (milliseconds since 1970). */
  readonly now: number | null;

  constructor({
    stored = [],
    remindersOn = false,
    now = null,
    prefs = {},
  }: {
    stored?: readonly Meeting[];
    remindersOn?: boolean;
    now?: number | null;
    prefs?: Readonly<Record<string, PrefValue>>;
  } = {}) {
    this.schedule = new FakeScheduleRepository(stored);
    this.prefs = new MapPrefs({ reminders_on: remindersOn, ...prefs });
    this.now = now;
  }

  services(): Services {
    const pinned = this.now;
    return createServices({
      prefs: this.prefs,
      scheduler: this.scheduler,
      clock: pinned === null ? undefined : () => pinned,
      campus: () => testCampus,
      housing: () => testHousing,
      terms: testTerms,
      repository: this.schedule,
      activitySender: null,
      refreshIntervalMs: null,
    });
  }
}
