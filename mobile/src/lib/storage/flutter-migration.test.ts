import type { FlutterPrefEntry } from '../../../modules/flutter-prefs';
import { FakeStorage } from '@/test/fakes';

import { migratedKey, migrateFlutterPrefs } from './flutter-migration';
import { StoredPrefs } from './stored-prefs';

const listPrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu';
const doublePrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBEb3VibGUu';
const schedule = JSON.stringify([{ course: 'CSE 101', days: [0, 2, 4], start: '09:20', end: '10:25' }]);
const now = 1_791_820_800_000;
const reminders = JSON.stringify({ 'shown|class': now - 60_000, 'due now|class': now, 'later|class': now + 60_000 });

const ios: FlutterPrefEntry[] = [
  { key: 'flutter.schedule_v1', type: 'string', value: schedule },
  { key: 'flutter.reminders_on', type: 'bool', value: true },
  { key: 'flutter.remind_lead_v2', type: 'int', value: 15 },
  { key: 'flutter.home_place', type: 'string', value: 'college-nine-apartment-building-2' },
  { key: 'flutter.reminders_v1', type: 'string', value: reminders },
  { key: 'flutter.activity_install', type: 'string', value: '0123456789abcdef' },
  { key: 'flutter.activity_sent_week', type: 'string', value: '2026-10-05' },
  { key: 'flutter.activity_pending_weeks', type: 'stringList', value: ['2026-10-12'] },
  { key: 'flutter.activity_withdraw', type: 'stringList', value: [] },
  { key: 'flutter.something_else', type: 'string', value: 'x' },
  { key: 'AppleLanguages', type: 'stringList', value: ['en'] },
];

function run(entries: FlutterPrefEntry[] | null, storage = new FakeStorage(), platform: 'ios' | 'android' = 'ios') {
  const cancelled: number[] = [];
  const copied = migrateFlutterPrefs({
    source: entries === null ? null : { readAll: async () => entries },
    storage,
    platform,
    nowMs: now,
    cancelPendingNotifications: async () => {
      cancelled.push(1);
    },
  });
  return { copied, storage, cancelled };
}

describe('the one-time copy from the Flutter app', () => {
  it('copies every key the Flutter app saved, with its type, and nothing else', async () => {
    const { copied, storage } = run(ios);
    expect(await copied).toBe(9);
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getString('schedule_v1')).toBe(schedule);
    expect(prefs.getBool('reminders_on')).toBe(true);
    expect(prefs.getInt('remind_lead_v2')).toBe(15);
    expect(prefs.getString('home_place')).toBe('college-nine-apartment-building-2');
    expect(prefs.getString('activity_install')).toBe('0123456789abcdef');
    expect(prefs.getString('activity_sent_week')).toBe('2026-10-05');
    expect(prefs.getStringList('activity_pending_weeks')).toEqual(['2026-10-12']);
    expect(prefs.getStringList('activity_withdraw')).toEqual([]);
    expect(prefs.getString('something_else')).toBeNull();
    expect(prefs.getStringList('AppleLanguages')).toBeNull();
    expect(prefs.getBool(migratedKey)).toBe(true);
  });

  it('keeps only the reminders already shown, and cancels the Flutter app notifications still waiting', async () => {
    const { copied, storage, cancelled } = run(ios);
    await copied;
    const prefs = await StoredPrefs.load(storage);
    expect(JSON.parse(prefs.getString('reminders_v1')!)).toEqual({ 'shown|class': now - 60_000, 'due now|class': now });
    expect(cancelled).toEqual([1]);
  });

  it('reads the Android encodings of lists and leaves out what the app never stored', async () => {
    const android: FlutterPrefEntry[] = [
      { key: 'flutter.activity_pending_weeks', type: 'string', value: `${listPrefix}!["2026-10-12","2026-10-19"]` },
      { key: 'flutter.activity_withdraw', type: 'string', value: `${listPrefix}rO0ABXNyABNqYXZhLnV0aWwuQXJyYXlMaXN0` },
      { key: 'flutter.remind_lead_v2', type: 'string', value: `${doublePrefix}15.0` },
      { key: 'flutter.reminders_on', type: 'bool', value: false },
      { key: 'flutter.home_place', type: 'string', value: 'stevenson-casa-primera' },
    ];
    const { copied, storage } = run(android, new FakeStorage(), 'android');
    expect(await copied).toBe(3);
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
    ];
    const { copied, storage, cancelled } = run(odd);
    expect(await copied).toBe(1);
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getString('schedule_v1')).toBe('[{"broken":');
    expect([...storage.rows.keys()].sort()).toEqual([migratedKey, 'schedule_v1'].sort());
    expect(cancelled).toEqual([1]);
  });

  it('runs once, and never overwrites a value this app already has', async () => {
    const storage = new FakeStorage({ home_place: '"porter-a"' });
    expect(await run(ios, storage).copied).toBe(8);
    expect(storage.rows.get('home_place')).toBe('"porter-a"');
    const again = run(ios, storage);
    expect(await again.copied).toBe(0);
    expect(again.cancelled).toEqual([]);
  });

  it('without the native module (Expo Go, web, tests) it does nothing and tries again next time', async () => {
    const { copied, storage } = run(null);
    expect(await copied).toBe(0);
    expect(storage.rows.size).toBe(0);
  });

  it('a phone that never had the Flutter app is marked and left alone', async () => {
    const { copied, storage, cancelled } = run([]);
    expect(await copied).toBe(0);
    expect([...storage.rows.keys()]).toEqual([migratedKey]);
    expect(cancelled).toEqual([]);
  });
});
