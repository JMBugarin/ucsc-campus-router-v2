import { PrefTypeError } from './prefs';
import { decodePref, encodePref, StoredPrefs, type KeyValueStorage } from './stored-prefs';

/** An in-memory kv-store. Writes can be held until [release], or take the time given in [delays], one per write. */
class FakeStorage implements KeyValueStorage {
  readonly rows = new Map<string, string>();
  readonly writes: string[] = [];
  readonly delays: number[] = [];
  failing = false;
  private gate: Promise<void> | null = null;
  private open = () => {};

  constructor(rows: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(rows)) this.rows.set(k, v);
  }

  hold(): void {
    this.gate = new Promise((go) => (this.open = go));
  }

  release(): void {
    this.open();
    this.gate = null;
  }

  private async pause(): Promise<void> {
    await this.gate;
    const ms = this.delays.shift() ?? 0;
    if (ms > 0) await new Promise((go) => setTimeout(go, ms));
    if (this.failing) throw new Error('disk full');
  }

  async getAllKeysAsync(): Promise<string[]> {
    return [...this.rows.keys()];
  }
  async getItemAsync(key: string): Promise<string | null> {
    return this.rows.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    await this.pause();
    this.writes.push(`set ${key}=${value}`);
    this.rows.set(key, value);
  }
  async removeItemAsync(key: string): Promise<boolean> {
    await this.pause();
    this.writes.push(`remove ${key}`);
    return this.rows.delete(key);
  }
}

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

  it('refuse a number that is not whole, as an int', async () => {
    const prefs = await StoredPrefs.load(new FakeStorage());
    expect(() => prefs.setInt('remind_lead_v2', 1.5)).toThrow(PrefTypeError);
  });
});
