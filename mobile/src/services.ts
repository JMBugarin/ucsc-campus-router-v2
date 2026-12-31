import { LocalSearchRepository, type SearchRepository } from '@/features/search/search-repository';
import { ActivityController, defaultActivitySender, type ActivitySender } from '@/features/activity/activity';
import { EasyRooms } from '@/features/feedback/easy-rooms';
import { HomePlace } from '@/features/home/home-place';
import { ParkingPermit } from '@/features/parking/parking-permit';
import type { ReminderScheduler } from '@/features/reminders/reminder';
import { ReminderController } from '@/features/reminders/reminder-controller';
import { ReminderSync } from '@/features/reminders/reminder-sync';
import { SchedulePage } from '@/features/schedule/schedule-page';
import { LocationInfoStore, ScheduleController } from '@/features/schedule/schedule-controller';
import { LocalScheduleRepository, type ScheduleRepository } from '@/features/schedule/schedule-repository';
import { SettingsController } from '@/features/settings/settings';
import { MinuteClock, ViewedDay } from '@/features/today/today-controller';
import type { Campus } from '@/lib/campus/campus';
import { bundledCampus, bundledHousing, bundledTerms } from '@/lib/campus/campus-data';
import type { HousingIndex, NameIndex } from '@/lib/campus/housing';
import { bundledCalendar, type AcademicCalendar } from '@/lib/campus/academic-calendar';
import type { Term } from '@/lib/campus/terms';
import type { Prefs } from '@/lib/storage/prefs';
import { bundledBusStops, type BusStop } from '@/lib/transit/bus-stops';
import { defaultTransitClient, type TransitClient } from '@/lib/transit/transit-client';

export type ServiceOptions = {
  prefs: Prefs;
  scheduler: ReminderScheduler;
  /** Milliseconds since 1970. Tests pin it. */
  clock?: () => number;
  campus?: () => Campus;
  housing?: () => HousingIndex;
  terms?: readonly Term[];
  academic?: AcademicCalendar;
  search?: SearchRepository;
  repository?: ScheduleRepository;
  /** Null is a build without the weekly count. */
  activitySender?: ActivitySender | null;
  /** Null is a build without the transit service, which shows no bus times or Bus stops shortcut and takes no room feedback. */
  transit?: TransitClient | null;
  /** How often Today's clock ticks; null stops it (tests). */
  refreshIntervalMs?: number | null;
};

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
};

/** Everything the screens use, made once at start. */
export function createServices(o: ServiceOptions) {
  const clock = o.clock ?? Date.now;
  const terms = o.terms ?? bundledTerms();
  const academic = o.academic ?? bundledCalendar();
  const campus = once(o.campus ?? bundledCampus);
  const housing = once(o.housing ?? bundledHousing);
  const repository =
    o.repository ?? new LocalScheduleRepository(o.prefs, async () => campus(), async () => terms, clock);
  const schedule = new ScheduleController(repository);
  const settings = new SettingsController(o.prefs);
  const transit = o.transit === undefined ? defaultTransitClient() : o.transit;
  const busStops: (() => NameIndex<BusStop>) | null = transit === null ? null : once(bundledBusStops);
  return {
    prefs: o.prefs,
    clock,
    terms,
    academic,
    campus,
    housing,
    search: o.search ?? new LocalSearchRepository(async () => campus(), async () => housing()),
    repository,
    schedule,
    locations: new LocationInfoStore(schedule, repository),
    settings,
    home: new HomePlace(o.prefs),
    schedulePage: new SchedulePage(o.prefs),
    parkingPermit: new ParkingPermit(o.prefs),
    viewedDay: new ViewedDay(clock),
    now: new MinuteClock(clock, o.refreshIntervalMs === undefined ? 60_000 : o.refreshIntervalMs),
    transit,
    busStops,
    easyRooms: new EasyRooms(o.prefs),
    scheduler: o.scheduler,
    reminders: new ReminderController(schedule, settings, terms, academic, new ReminderSync(o.scheduler, o.prefs), clock),
    activity: new ActivityController(o.prefs, clock, o.activitySender === undefined ? defaultActivitySender() : o.activitySender),
  };
}

export type Services = ReturnType<typeof createServices>;
