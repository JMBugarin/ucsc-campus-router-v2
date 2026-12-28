import { FakeStorage } from '@/test/fakes';

import { PrefTypeError } from './prefs';
import { decodePref, encodePref, StoredPrefs } from './stored-prefs';

describe('values', () => {
  it('keep their type through the store', () => {
    for (const v of ['text', '', '42', 'true', true, false, 0, 15, -3, [], ['2026-11-16', 'a b']] as const) {
      expect(decodePref(encodePref(v))).toEqual(v);
    }
    expect(encodePref('15')).toBe('"15"');
    expect(encodePref(15)).toBe('15');
  });

  it('that are not one of the four types are not read', () => {
    for (const bad of ['', 'not json', '1.5', '1e400', 'null', '{}', '[1]', '["a", null]', String(2 ** 53)]) {
      expect(decodePref(bad)).toBeUndefined();
    }
  });
});

describe('stored prefs', () => {
  it('read what was stored, and leave out what cannot be read', async () => {
    const storage = new FakeStorage({
      schedule_v1: '"[]"',
      reminders_on: 'true',
      remind_lead_v2: '30',
      activity_pending_weeks: '["2026-11-16"]',
      broken: '{"a":',
    });
    const prefs = await StoredPrefs.load(storage);
    expect(prefs.getString('schedule_v1')).toBe('[]');
    expect(prefs.getBool('reminders_on')).toBe(true);
    expect(prefs.getInt('remind_lead_v2')).toBe(30);
    expect(prefs.getStringList('activity_pending_weeks')).toEqual(['2026-11-16']);
    expect(prefs.getString('broken')).toBeNull();
    expect(() => prefs.getBool('remind_lead_v2')).toThrow(PrefTypeError);
  });

  it('are written through and still there after a restart', async () => {
    const storage = new FakeStorage();
    const prefs = await StoredPrefs.load(storage);
    await prefs.setString('home_place', 'porter-a');
    await prefs.setInt('remind_lead_v2', 5);
    await prefs.setBool('reminders_on', false);
    await prefs.setStringList('activity_withdraw', ['id-1']);
    await prefs.remove('home_place');

    const again = await StoredPrefs.load(storage);
    expect(again.getString('home_place')).toBeNull();
    expect(again.getInt('remind_lead_v2')).toBe(5);
    expect(again.getBool('reminders_on')).toBe(false);
    expect(again.getStringList('activity_withdraw')).toEqual(['id-1']);
  });

  it('show a write at once, before it is stored', async () => {
    const storage = new FakeStorage();
    const prefs = await StoredPrefs.load(storage);
    storage.hold();
    const writing = prefs.setString('home_place', 'porter-a');
    expect(prefs.getString('home_place')).toBe('porter-a');
    expect(storage.rows.has('home_place')).toBe(false);
    storage.release();
    await writing;
    expect(storage.rows.get('home_place')).toBe('"porter-a"');
  });

  it('store writes in the order they were made', async () => {
    const storage = new FakeStorage();
    const prefs = await StoredPrefs.load(storage);
    storage.delays.push(40, 0, 0);
    await Promise.all([prefs.setInt('remind_lead_v2', 5), prefs.setInt('remind_lead_v2', 15), prefs.remove('home_place')]);
    expect(storage.writes).toEqual(['set remind_lead_v2=5', 'set remind_lead_v2=15', 'remove home_place']);
    expect(storage.rows.get('remind_lead_v2')).toBe('15');
  });

  it('report a failed write to the caller, and keep storing later ones', async () => {
    const storage = new FakeStorage();
    const prefs = await StoredPrefs.load(storage);
    storage.failing = true;
    await expect(prefs.setString('schedule_v1', '[]')).rejects.toThrow('disk full');
    storage.failing = false;
    await prefs.setString('home_place', 'porter-a');
    expect(storage.rows.get('home_place')).toBe('"porter-a"');
  });

  it('keep the stored value when a write fails, unless a later one has set another', async () => {
    const storage = new FakeStorage({ schedule_v1: '"[]"' });
    const prefs = await StoredPrefs.load(storage);
    storage.failing = true;
    await expect(prefs.setString('schedule_v1', '[1]')).rejects.toThrow('disk full');
    expect(prefs.getString('schedule_v1')).toBe('[]');
    await expect(prefs.remove('schedule_v1')).rejects.toThrow('disk full');
    expect(prefs.getString('schedule_v1')).toBe('[]');
    await expect(prefs.setString('home_place', 'porter-a')).rejects.toThrow('disk full');
    expect(prefs.getString('home_place')).toBeNull();
    storage.failing = false;

    storage.failNext.add('schedule_v1');
    const first = prefs.setString('schedule_v1', '[2]');
    const second = prefs.setString('schedule_v1', '[3]');
    await expect(first).rejects.toThrow('could not write');
    expect(prefs.getString('schedule_v1')).toBe('[3]');
    await second;
    storage.failNext.add('schedule_v1');
    await expect(prefs.setString('schedule_v1', '[4]')).rejects.toThrow('could not write');
    expect(prefs.getString('schedule_v1')).toBe('[3]');
    expect((await StoredPrefs.load(storage)).getString('schedule_v1')).toBe('[3]');
  });

  it('refuse a number that is not whole, as an int', async () => {
    const prefs = await StoredPrefs.load(new FakeStorage());
    expect(() => prefs.setInt('remind_lead_v2', 1.5)).toThrow(PrefTypeError);
  });

  it('take only the whole numbers they read back after a restart', async () => {
    const storage = new FakeStorage();
    const prefs = await StoredPrefs.load(storage);
    await prefs.setInt('largest', Number.MAX_SAFE_INTEGER);
    await prefs.setInt('smallest', Number.MIN_SAFE_INTEGER);
    expect(() => prefs.setInt('remind_lead_v2', 2 ** 53)).toThrow(RangeError);
    expect(() => prefs.setInt('remind_lead_v2', -(2 ** 53))).toThrow(RangeError);
    expect(prefs.getInt('remind_lead_v2')).toBeNull();
    const reopened = await StoredPrefs.load(storage);
    expect(reopened.getInt('largest')).toBe(Number.MAX_SAFE_INTEGER);
    expect(reopened.getInt('smallest')).toBe(Number.MIN_SAFE_INTEGER);
    expect(reopened.getInt('remind_lead_v2')).toBeNull();
  });
});
