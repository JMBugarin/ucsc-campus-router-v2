import type { PictureReader } from '@/features/schedule/ocr/picture-reader';
import type { SearchRepository } from '@/features/search/search-repository';
import { createAppServices, type AppServices } from '@/app-services';
import type { Meeting } from '@/features/schedule/meeting';
import type { LookSettings } from '@/theme/accessibility';
import { createServices, type ServiceOptions, type Services } from '@/services';
import { MapPrefs, type PrefValue } from '@/lib/storage/prefs';

import { FakeActivitySender, FakeReminderScheduler, FakeScheduleRepository, FakeUrlOpener, type FakeTransit } from './fakes';
import { testCampus, testHousing, testTerms } from './helpers';

/** The app's services with fakes for the phone, exposed so tests can look at them (the Flutter tests' `TestRig`). */
export class TestRig {
  readonly schedule: FakeScheduleRepository;
  readonly scheduler = new FakeReminderScheduler();
  readonly urls = new FakeUrlOpener();
  /** Shared by every [services] call, so a second call is the app started again. */
  readonly prefs: MapPrefs;
  /** Pins the app's clock when set (milliseconds since 1970). */
  readonly now: number | null;
  /** Stands in for the weekly-count server; null is a build without counting. */
  readonly activity: FakeActivitySender | null;
  /** Stands in for the transit service; null is a build without it. */
  readonly transit: FakeTransit | null;
  /** What the calendar file picker returns; null is backing out of it. */
  pickedCalendarText: string | null = null;
  pictures: PictureReader | null = null;
  search?: SearchRepository;
  terms = testTerms;
  /** What the phone's own settings say, and whether it can draw glass. */
  look: LookSettings & { supported: boolean } = { supported: false, reduceTransparency: false, increaseContrast: false, reduceMotion: false };

  constructor({
    stored = [],
    remindersOn = false,
    now = null,
    prefs = {},
    activity = null,
    transit = null,
  }: {
    stored?: readonly Meeting[];
    remindersOn?: boolean;
    now?: number | null;
    prefs?: Readonly<Record<string, PrefValue>>;
    activity?: FakeActivitySender | null;
    transit?: FakeTransit | null;
  } = {}) {
    this.schedule = new FakeScheduleRepository(stored);
    this.prefs = new MapPrefs({ reminders_on: remindersOn, ...prefs });
    this.now = now;
    this.activity = activity;
    this.transit = transit;
  }

  private options(): ServiceOptions {
    const pinned = this.now;
    return {
      prefs: this.prefs,
      scheduler: this.scheduler,
      // Looked up on each call, so it follows Jest's fake timers.
      clock: () => pinned ?? Date.now(),
      campus: () => testCampus,
      housing: () => testHousing,
      terms: this.terms,
      search: this.search,
      repository: this.schedule,
      activitySender: this.activity,
      transit: this.transit,
      refreshIntervalMs: null,
    };
  }

  services(): Services {
    return createServices(this.options());
  }

  /** The services the screens use, with links and the file picker faked. */
  appServices(): AppServices {
    return createAppServices({
      ...this.options(),
      pictures: this.pictures,
      openUrl: this.urls.open,
      pickCalendarText: async () => this.pickedCalendarText,
    });
  }
}
