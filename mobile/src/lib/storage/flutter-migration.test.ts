import type { FlutterPrefEntry, FlutterPrefsSource } from '../../../modules/flutter-prefs';
import { notificationId } from '@/features/reminders/reminder';
import { FakeActivitySender, FakeReminderScheduler, FakeStorage } from '@/test/fakes';
import { testCampus, testHousing, testTerms } from '@/test/helpers';
import { createServices } from '@/services';

import { migratedKey, migrateFlutterPrefs } from './flutter-migration';
import { StoredPrefs } from './stored-prefs';

const listPrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu';
const doublePrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBEb3VibGUu';
const schedule = JSON.stringify([{ course: 'CSE 101', days: [0, 2, 4], start: '09:20', end: '10:25' }]);
const now = 1_791_820_800_000;
const reminders = JSON.stringify({ 'shown|class': now - 60_000, 'due now|class': now, 'later|class': now + 60_000 });
const install = '0123456789abcdef0123456789abcdef';

const ios: FlutterPrefEntry[] = [
  { key: 'flutter.schedule_v1', type: 'string', value: schedule },
  { key: 'flutter.reminders_on', type: 'bool', value: true },
  { key: 'flutter.remind_lead_v2', type: 'int', value: 15 },
  { key: 'flutter.home_place', type: 'string', value: 'college-nine-apartment-building-2' },
  { key: 'flutter.reminders_v1', type: 'string', value: reminders },
  { key: 'flutter.activity_install', type: 'string', value: install },
  { key: 'flutter.activity_sent_week', type: 'string', value: '2026-10-05' },
  { key: 'flutter.activity_pending_weeks', type: 'stringList', value: ['2026-10-12'] },
  { key: 'flutter.activity_withdraw', type: 'stringList', value: [] },
  { key: 'flutter.something_else', type: 'string', value: 'x' },
  { key: 'AppleLanguages', type: 'stringList', value: ['en'] },
];

/** The Flutter build's leftovers on a phone: its values, and a record of what was cancelled and when. */
class FakeFlutterPhone implements FlutterPrefsSource {
  readonly cancelled: number[][] = [];
  readonly events: string[] = [];
  readFails = 0;
  cancelFails = 0;

  constructor(
    private readonly entries: FlutterPrefEntry[],
    private readonly storage?: FakeStorage,
  ) {}

  async readAll(): Promise<FlutterPrefEntry[]> {
    if (this.readFails > 0) {
      this.readFails--;
      throw new Error('could not read the Flutter values');
    }
    return this.entries;
  }

  async cancelLegacyNotifications(ids: number[]): Promise<number> {
    if (this.cancelFails > 0) {
      this.cancelFails--;
      throw new Error('could not cancel');
    }
    this.cancelled.push([...ids].sort((a, b) => a - b));
    this.events.push(`cancel (marker ${this.storage?.rows.has(migratedKey) ? 'set' : 'not set'})`);
    return ids.length;
  }
}

function migrate(phone: FakeFlutterPhone | null, storage: FakeStorage, platform: 'ios' | 'android' = 'ios', nowMs = now) {
  return migrateFlutterPrefs({ source: phone, storage, platform, nowMs });
}

describe('the one-time copy from the Flutter app', () => {
  it('copies every key the Flutter app saved, with its type, and nothing else', async () => {
    const storage = new FakeStorage();
    expect(await migrate(new FakeFlutterPhone(ios), storage)).toBe(9);
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getString('schedule_v1')).toBe(schedule);
    expect(prefs.getBool('reminders_on')).toBe(true);
    expect(prefs.getInt('remind_lead_v2')).toBe(15);
    expect(prefs.getString('home_place')).toBe('college-nine-apartment-building-2');
    expect(prefs.getString('activity_install')).toBe(install);
    expect(prefs.getString('activity_sent_week')).toBe('2026-10-05');
    expect(prefs.getStringList('activity_pending_weeks')).toEqual(['2026-10-12']);
    expect(prefs.getStringList('activity_withdraw')).toEqual([]);
    expect(prefs.getString('something_else')).toBeNull();
    expect(prefs.getStringList('AppleLanguages')).toBeNull();
    expect(prefs.getBool(migratedKey)).toBe(true);
  });

  it('keeps only the reminders already shown, and cancels the Flutter notifications before it stores anything', async () => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(ios, storage);
    await migrate(phone, storage);
    const prefs = await StoredPrefs.load(storage);
    expect(JSON.parse(prefs.getString('reminders_v1')!)).toEqual({ 'shown|class': now - 60_000, 'due now|class': now });
    const ids = ['shown|class', 'due now|class', 'later|class'].map(notificationId).sort((a, b) => a - b);
    expect(phone.cancelled).toEqual([ids]);
    expect(phone.events).toEqual(['cancel (marker not set)']);
    expect(storage.writes).toEqual([`multiSet ${[...ios.slice(0, 9).map((e) => e.key.slice(8)), migratedKey].join(',')}`]);
  });

  it('cancels the Flutter notifications even with no saved reminders, as on a phone that never had the Flutter app', async () => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone([], storage);
    expect(await migrate(phone, storage)).toBe(0);
    expect(phone.cancelled).toEqual([[]]);
    expect([...storage.rows.keys()]).toEqual([migratedKey]);
  });

  it('reads the saved reminders with the Flutter app rules: a damaged map counts as none, times are cut to whole ms', async () => {
    const damaged = new FakeStorage();
    const phone = new FakeFlutterPhone([{ key: 'flutter.reminders_v1', type: 'string', value: '{"a":1,"b":1e400}' }]);
    expect(await migrateFlutterPrefs({ source: phone, storage: damaged, platform: 'ios', nowMs: 10 })).toBe(0);
    expect(damaged.rows.has('reminders_v1')).toBe(false);
    expect(phone.cancelled).toEqual([[]]);

    const fraction = new FakeStorage();
    const entries: FlutterPrefEntry[] = [{ key: 'flutter.reminders_v1', type: 'string', value: '{"a":10.9,"b":11}' }];
    await migrateFlutterPrefs({ source: new FakeFlutterPhone(entries), storage: fraction, platform: 'ios', nowMs: 10 });
    expect(JSON.parse(JSON.parse(fraction.rows.get('reminders_v1')!) as string)).toEqual({ a: 10 });
  });

  it('reads the Android encodings of lists and leaves out what the app never stored', async () => {
    const android: FlutterPrefEntry[] = [
      { key: 'flutter.activity_pending_weeks', type: 'string', value: `${listPrefix}!["2026-10-12","2026-10-19"]` },
      { key: 'flutter.activity_withdraw', type: 'string', value: `${listPrefix}rO0ABXNyABNqYXZhLnV0aWwuQXJyYXlMaXN0` },
      { key: 'flutter.remind_lead_v2', type: 'string', value: `${doublePrefix}15.0` },
      { key: 'flutter.reminders_on', type: 'bool', value: false },
      { key: 'flutter.home_place', type: 'string', value: 'stevenson-casa-primera' },
    ];
    const storage = new FakeStorage();
    expect(await migrate(new FakeFlutterPhone(android), storage, 'android')).toBe(3);
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getStringList('activity_pending_weeks')).toEqual(['2026-10-12', '2026-10-19']);
    expect(prefs.getStringList('activity_withdraw')).toBeNull();
    expect(prefs.getInt('remind_lead_v2')).toBeNull();
    expect(prefs.getBool('reminders_on')).toBe(false);
    expect(prefs.getString('home_place')).toBe('stevenson-casa-primera');
  });

  it('leaves out values of the wrong type or that cannot be read', async () => {
    const odd: FlutterPrefEntry[] = [
      { key: 'flutter.reminders_on', type: 'string', value: 'true' },
      { key: 'flutter.remind_lead_v2', type: 'int', value: 1.5 },
      { key: 'flutter.home_place', type: 'other' },
      { key: 'flutter.activity_pending_weeks', type: 'stringList', value: ['a', 1 as unknown as string] },
      { key: 'flutter.reminders_v1', type: 'string', value: 'not json' },
      { key: 'flutter.schedule_v1', type: 'string', value: '[{"broken":' },
      { key: 'flutter.activity_sent_week', type: 'int', value: 2 ** 53 },
    ];
    const storage = new FakeStorage();
    expect(await migrate(new FakeFlutterPhone(odd), storage)).toBe(1);
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getString('schedule_v1')).toBe('[{"broken":');
    expect([...storage.rows.keys()].sort()).toEqual([migratedKey, 'schedule_v1'].sort());
  });

  it('runs once, and never overwrites a value this app already has', async () => {
    const storage = new FakeStorage({ home_place: '"porter-a"' });
    const phone = new FakeFlutterPhone(ios, storage);
    expect(await migrate(phone, storage)).toBe(8);
    expect(storage.rows.get('home_place')).toBe('"porter-a"');
    expect(await migrate(phone, storage)).toBe(0);
    expect(phone.cancelled).toHaveLength(1);
  });

  it('without the native module (Expo Go, web, tests) it does nothing and tries again next time', async () => {
    const storage = new FakeStorage();
    expect(await migrate(null, storage)).toBe(0);
    expect(storage.rows.size).toBe(0);
  });

  it.each([
    ['reading the Flutter values', (phone: FakeFlutterPhone) => (phone.readFails = 1)],
    ['cancelling the Flutter notifications', (phone: FakeFlutterPhone) => (phone.cancelFails = 1)],
    ['storing the marker', (_: FakeFlutterPhone, storage: FakeStorage) => storage.failNext.add(migratedKey)],
    ['storing a value', (_: FakeFlutterPhone, storage: FakeStorage) => storage.failNext.add('home_place')],
  ])('a failure %s stores nothing, and the next try copies everything', async (_, fail) => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(ios, storage);
    fail(phone, storage);
    await expect(migrate(phone, storage)).rejects.toThrow();
    expect(storage.rows.size).toBe(0);
    expect(await migrate(phone, storage)).toBe(9);
    expect(storage.rows.size).toBe(10);
    expect(phone.events.every((e) => e === 'cancel (marker not set)')).toBe(true);
  });
});

describe('starting the app over the Flutter build', () => {
  const sender = new FakeActivitySender();
  const scheduler = new FakeReminderScheduler();

  /** One start of the app: the copy, then the services, or the error that the app shows with a Retry button. */
  async function start(phone: FakeFlutterPhone, storage: FakeStorage) {
    await migrate(phone, storage);
    const prefs = await StoredPrefs.load(storage);
    return createServices({
      prefs,
      scheduler,
      clock: () => now,
      campus: () => testCampus,
      housing: () => testHousing,
      terms: testTerms,
      activitySender: sender,
      refreshIntervalMs: null,
    });
  }

  beforeEach(() => {
    sender.recorded.length = 0;
    sender.withdrawn.length = 0;
    sender.next = 'ok';
  });

  it.each(['ok', 'failed'] as const)(
    'a copy that failed once does not undo turning the count off later (withdrawal %s)',
    async (withdrawal) => {
      const storage = new FakeStorage();
      const phone = new FakeFlutterPhone(ios, storage);
      storage.failNext.add(migratedKey);
      await expect(start(phone, storage)).rejects.toThrow();

      const first = await start(phone, storage);
      expect(first.activity.state.install).toBe(install);
      sender.next = withdrawal;
      await first.activity.setOn(false);

      const second = await start(phone, storage);
      expect(second.activity.state.install).toBeNull();
      expect(storage.rows.has('activity_install')).toBe(false);
      const sent = sender.recorded.length;
      await second.activity.meaningfulAction();
      expect(sender.recorded).toHaveLength(sent);
      expect(phone.cancelled).toHaveLength(2);
    },
  );

  it('a first read that failed does not hide the Flutter schedule behind a new one', async () => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(ios, storage);
    phone.readFails = 1;
    await expect(start(phone, storage)).rejects.toThrow('could not read the Flutter values');
    expect(storage.rows.size).toBe(0);

    const services = await start(phone, storage);
    const meetings = await services.schedule.meetings();
    expect(meetings.map((m) => m.course)).toEqual(['CSE 101']);
  });
});
