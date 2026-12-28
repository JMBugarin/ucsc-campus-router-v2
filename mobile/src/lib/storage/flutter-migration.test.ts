import type { FlutterPrefEntry, FlutterPrefsSource } from '../../../modules/flutter-prefs';
import { notificationId } from '@/features/reminders/reminder';
import { FakeActivitySender, FakeReminderScheduler, FakeStorage } from '@/test/fakes';
import { meeting, mondayNoon, testCampus, testHousing, testTerms } from '@/test/helpers';
import { createServices } from '@/services';

import { handoffKey, migratedKey, migrateFlutterPrefs } from './flutter-migration';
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
  readonly scanned: number[][] = [];
  readonly pending = new Set<number>();
  readFails = 0;
  cancelFails = 0;

  constructor(
    private readonly entries: FlutterPrefEntry[],
    private readonly storage: FakeStorage,
  ) {}

  async readAll(): Promise<FlutterPrefEntry[]> {
    if (this.readFails > 0) {
      this.readFails--;
      throw new Error('could not read the Flutter values');
    }
    return this.entries;
  }

  async pendingLegacyNotificationIds(ids: number[]): Promise<number[]> {
    this.scanned.push(ids);
    return [...this.pending];
  }

  async cancelLegacyNotifications(ids: number[]): Promise<void> {
    expect(this.storage.rows.get(handoffKey)).toBe(JSON.stringify(ids));
    expect(this.storage.rows.has(migratedKey)).toBe(false);
    this.cancelled.push(ids);
    for (const id of ids) this.pending.delete(id);
    if (this.cancelFails > 0) {
      this.cancelFails--;
      throw new Error('could not cancel');
    }
  }
}

function migrate(phone: FakeFlutterPhone | null, storage: FakeStorage, platform: 'ios' | 'android' = 'ios', nowMs = now) {
  return migrateFlutterPrefs({ source: () => phone, storage, platform, nowMs });
}

describe('the one-time copy from the Flutter app', () => {
  it('copies every key the Flutter app saved, with its type, and nothing else', async () => {
    const storage = new FakeStorage();
    expect(await migrate(new FakeFlutterPhone(ios, storage), storage)).toBe(9);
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

  it('records pending requests before cancellation and keeps only reminders already shown', async () => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(ios, storage);
    phone.pending.add(notificationId('later|class'));
    await migrate(phone, storage);
    const prefs = await StoredPrefs.load(storage);
    expect(JSON.parse(prefs.getString('reminders_v1')!)).toEqual({ 'shown|class': now - 60_000, 'due now|class': now });
    const ids = ['shown|class', 'due now|class', 'later|class'].map(notificationId).sort((a, b) => a - b);
    expect(phone.scanned[0]!.sort((a, b) => a - b)).toEqual(ids);
    expect(phone.cancelled).toEqual([[notificationId('later|class')]]);
    expect(storage.rows.has(handoffKey)).toBe(false);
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
    const phone = new FakeFlutterPhone([{ key: 'flutter.reminders_v1', type: 'string', value: '{"a":1,"b":1e400}' }], damaged);
    expect(await migrate(phone, damaged, 'ios', 10)).toBe(0);
    expect(damaged.rows.has('reminders_v1')).toBe(false);
    expect(phone.cancelled).toEqual([[]]);

    const fraction = new FakeStorage();
    const entries: FlutterPrefEntry[] = [{ key: 'flutter.reminders_v1', type: 'string', value: '{"a":10.9,"b":11}' }];
    await migrate(new FakeFlutterPhone(entries, fraction), fraction, 'ios', 10);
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
    expect(await migrate(new FakeFlutterPhone(android, storage), storage, 'android')).toBe(3);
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
    expect(await migrate(new FakeFlutterPhone(odd, storage), storage)).toBe(1);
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

  it('requires the native source until migration is complete', async () => {
    const storage = new FakeStorage();
    await expect(migrate(null, storage)).rejects.toThrow('FlutterPrefs');
    expect(storage.rows.size).toBe(0);
    await migrate(new FakeFlutterPhone([], storage), storage);
    expect(await migrate(null, storage)).toBe(0);
  });

  it.each([
    ['reading the Flutter values', (phone: FakeFlutterPhone) => (phone.readFails = 1)],
    ['saving pending ids', (_: FakeFlutterPhone, storage: FakeStorage) => storage.failNext.add(handoffKey)],
    ['cancelling the Flutter notifications', (phone: FakeFlutterPhone) => (phone.cancelFails = 1)],
    ['storing the marker', (_: FakeFlutterPhone, storage: FakeStorage) => storage.failNext.add(migratedKey)],
    ['storing a value', (_: FakeFlutterPhone, storage: FakeStorage) => storage.failNext.add('home_place')],
  ])('a failure %s publishes no prefs, and the next try copies everything', async (step, fail) => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(ios, storage);
    fail(phone, storage);
    await expect(migrate(phone, storage)).rejects.toThrow();
    if (step === 'reading the Flutter values' || step === 'saving pending ids') {
      expect(storage.rows.size).toBe(0);
      expect(phone.cancelled).toEqual([]);
    } else {
      expect([...storage.rows.keys()]).toEqual([handoffKey]);
    }
    expect(await migrate(phone, storage)).toBe(9);
    expect(storage.rows.size).toBe(10);
    expect(storage.rows.has(handoffKey)).toBe(false);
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

describe('reminder handoff', () => {
  const key = '2026-10-12T14:40:00-07:00|class';
  const due = mondayNoon + 150 * 60_000;
  const classes = JSON.stringify([meeting().toJson()]);
  const entries: FlutterPrefEntry[] = [
    { key: 'flutter.schedule_v1', type: 'string', value: classes },
    { key: 'flutter.reminders_on', type: 'bool', value: true },
    { key: 'flutter.reminders_v1', type: 'string', value: JSON.stringify({ [key]: due, shown: due - 60_000 }) },
  ];

  it.each(['marker failure', 'interrupted cancellation', 'late alarm'])(
    '%s never turns a pending alarm into a fired reminder or a late alert',
    async (step) => {
      const storage = new FakeStorage();
      const phone = new FakeFlutterPhone(entries, storage);
      phone.pending.add(notificationId(key));
      if (step !== 'late alarm') {
        if (step === 'marker failure') storage.failNext.add(migratedKey);
        else phone.cancelFails = 1;
        await expect(migrate(phone, storage, 'android', mondayNoon)).rejects.toThrow();
        expect(phone.pending.size).toBe(0);
        expect(storage.rows.get(handoffKey)).toBe(JSON.stringify([notificationId(key)]));
      }
      const retry = due + 1_000;
      await migrate(phone, storage, 'android', retry);
      expect(phone.pending.size).toBe(0);
      expect(phone.scanned).toHaveLength(1);
      const prefs = await StoredPrefs.load(storage);
      expect(JSON.parse(prefs.getString('reminders_v1')!)).toEqual({ shown: due - 60_000 });
      const scheduler = new FakeReminderScheduler();
      const s = createServices({
        prefs,
        scheduler,
        clock: () => retry,
        terms: testTerms,
        refreshIntervalMs: null,
        activitySender: null,
      });
      await s.reminders.settled();
      expect(scheduler.shown).toEqual([]);
      const planned = `${key}|XYZ 10 Lecture|Kresge Acad 3201`;
      expect(scheduler.scheduled.has(planned)).toBe(false);
      await s.settings.setRemindLead(5);
      await s.reminders.settled();
      expect(scheduler.scheduled.get(planned)).toBe(due + 5 * 60_000);
    },
  );

  it('finds Android alarms from the saved schedule with neither a cache nor a ledger', async () => {
    const storage = new FakeStorage();
    const phone = new FakeFlutterPhone(entries.slice(0, 2), storage);
    phone.pending.add(notificationId(key));
    jest.spyOn(phone, 'pendingLegacyNotificationIds').mockImplementation(async (ids) => {
      expect(ids).toEqual([key, '2026-10-14T14:40:00-07:00|class', '2026-10-16T14:40:00-07:00|class'].map(notificationId));
      return ids.filter((id) => phone.pending.has(id));
    });
    await migrate(phone, storage, 'android', mondayNoon);
    expect(phone.cancelled).toEqual([[notificationId(key)]]);
  });

  it('uses Android keys despite bad times and still checks good classes across the Pacific offset change', async () => {
    const storage = new FakeStorage();
    const sunday = meeting({ days: [6] }).toJson();
    const phone = new FakeFlutterPhone([
      { key: 'flutter.schedule_v1', type: 'string', value: JSON.stringify([null, sunday]) },
      { key: 'flutter.reminders_v1', type: 'string', value: JSON.stringify({ [key]: 'bad' }) },
    ], storage);
    await migrate(phone, storage, 'android', Date.parse('2026-10-26T12:00:00-07:00'));
    expect(phone.scanned[0]).toEqual([
      key, '2026-10-25T14:40:00-07:00|class', '2026-11-01T14:40:00-08:00|class',
    ].map(notificationId));
    expect(storage.rows.has('reminders_v1')).toBe(false);
  });
});
