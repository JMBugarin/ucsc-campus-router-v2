import { DatabaseSync } from 'node:sqlite';
import { Platform } from 'react-native';

import type { FlutterPrefsSource } from '../../../modules/flutter-prefs';

import { loadDevicePrefs } from './device-prefs';
import { handoffKey, migratedKey } from './flutter-migration';

let mockDb: DatabaseSync;
const mockModule = jest.fn<FlutterPrefsSource | null, []>();
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockModule() }));

// Run the migration SQL against a real storage table, including competing writes outside its transactions.
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string, options: { useNewConnection: boolean }) => {
    expect(name).toBe('ExpoSQLiteStorage');
    expect(options.useNewConnection).toBe(true);
    return {
      getFirstAsync: async (sql: string, ...args: string[]) => mockDb.prepare(sql).get(...args),
      runAsync: async (sql: string, ...args: string[]) => mockDb.prepare(sql).run(...args),
      closeAsync: async () => {},
      async withTransactionAsync(task: () => Promise<void>) {
        mockDb.exec('BEGIN');
        try {
          await task();
          mockDb.exec('COMMIT');
        } catch (error) {
          mockDb.exec('ROLLBACK');
          throw error;
        }
      },
    };
  },
}));

jest.mock('expo-sqlite/kv-store', () => ({
  Storage: {
    getItemAsync: async (key: string) => mockDb.prepare('SELECT value FROM storage WHERE key = ?').get(key)?.value ?? null,
    getAllKeysAsync: async () => mockDb.prepare('SELECT key FROM storage').all().map((row) => row.key),
  },
}));

const schedule = '[{"course":"XYZ 10"}]';
const phone: FlutterPrefsSource = {
  readAll: async () => [
    { key: 'flutter.schedule_v1', type: 'string', value: schedule },
    { key: 'flutter.activity_install', type: 'string', value: 'old-install' },
    { key: 'flutter.home_place', type: 'string', value: 'old-home' },
  ],
  pendingLegacyNotificationIds: async () => [],
  cancelLegacyNotifications: async () => {},
};

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec('CREATE TABLE storage (key TEXT PRIMARY KEY NOT NULL, value TEXT)');
  mockModule.mockReset().mockReturnValue(phone);
});

afterEach(() => {
  jest.restoreAllMocks();
  mockDb.close();
});

it.each(['ios', 'android'] as const)('blocks %s startup on missing or unreadable Flutter prefs until a working retry', async (os) => {
  jest.replaceProperty(Platform, 'OS', os);
  mockModule.mockReturnValueOnce(null).mockReturnValueOnce({
    ...phone,
    readAll: async () => {
      throw new Error('read failed');
    },
  });
  await expect(loadDevicePrefs()).rejects.toThrow('FlutterPrefs');
  await expect(loadDevicePrefs()).rejects.toThrow('read failed');
  expect(mockDb.prepare('SELECT * FROM storage').all()).toEqual([]);
  expect((await loadDevicePrefs()).getString('schedule_v1')).toBe(schedule);
  mockModule.mockReturnValue(null);
  expect((await loadDevicePrefs()).getString('schedule_v1')).toBe(schedule);
  expect(mockModule).toHaveBeenCalledTimes(3);
});

it('shares an outstanding first open through cleanup and preserves a row saved before commit', async () => {
  let entered = () => {};
  let release = () => {};
  const cleaning = new Promise<void>((resolve) => (entered = resolve));
  const hold = new Promise<void>((resolve) => (release = resolve));
  mockModule.mockReturnValueOnce({
    ...phone,
    async cancelLegacyNotifications() {
      entered();
      await hold;
    },
  });
  const first = loadDevicePrefs();
  await cleaning;
  mockDb.prepare('INSERT INTO storage VALUES (?, ?)').run('home_place', '"new-home"');
  const second = loadDevicePrefs();
  const published = jest.fn();
  void second.then(published);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const exposedDuringCleanup = published.mock.calls.length;
  release();
  const [prefs, other] = await Promise.all([first, second]);
  expect(exposedDuringCleanup).toBe(0);
  expect(other).toBe(prefs);
  expect(prefs.getString('home_place')).toBe('new-home');
  expect(mockModule).toHaveBeenCalledTimes(1);
});

it('a competing completion and withdrawal during cleanup prevent a stale copy from restoring any rows', async () => {
  mockModule.mockReturnValueOnce({
    ...phone,
    async cancelLegacyNotifications() {
      mockDb.prepare('DELETE FROM storage WHERE key = ?').run(handoffKey);
      mockDb.prepare('INSERT INTO storage VALUES (?, ?)').run(migratedKey, '"other-runtime"');
      mockDb.prepare('INSERT INTO storage VALUES (?, ?)').run('schedule_v1', '"[]"');
    },
  });
  const prefs = await loadDevicePrefs();
  expect(prefs.getString(migratedKey)).toBe('other-runtime');
  expect(prefs.getString('activity_install')).toBeNull();
  expect(prefs.getString('home_place')).toBeNull();
  expect(prefs.getString('schedule_v1')).toBe('[]');
});

it('rolls back a failed SQL copy and retries without exposing the marker or partial rows', async () => {
  mockDb.exec("CREATE TRIGGER fail BEFORE INSERT ON storage WHEN NEW.key = 'home_place' BEGIN SELECT RAISE(ABORT, 'full'); END");
  await expect(loadDevicePrefs()).rejects.toThrow('full');
  expect(mockDb.prepare('SELECT key FROM storage').all()).toEqual([{ key: handoffKey }]);
  mockDb.exec('DROP TRIGGER fail');
  expect((await loadDevicePrefs()).getString('schedule_v1')).toBe(schedule);
});
