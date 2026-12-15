import { Platform } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';

import { getFlutterPrefs } from '../../../modules/flutter-prefs';
import { migrateFlutterPrefs, type MigrationStorage } from './flutter-migration';
import { StoredPrefs } from './stored-prefs';

// The first kv-store read initializes ExpoSQLiteStorage and its storage table. multiSet upserts, so use
// a private connection for conditional inserts, with no other callers inside either transaction.
const migrationStorage: MigrationStorage = {
  getItemAsync: (key) => Storage.getItemAsync(key),
  async transaction(task) {
    const db = await openDatabaseAsync('ExpoSQLiteStorage', { useNewConnection: true });
    try {
      await db.withTransactionAsync(() =>
        task({
          async get(key) {
            const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM storage WHERE key = ?', key);
            return row?.value ?? null;
          },
          async insertIfAbsent(key, value) {
            const result = await db.runAsync('INSERT OR IGNORE INTO storage (key, value) VALUES (?, ?)', key, value);
            return result.changes > 0;
          },
          async remove(key) {
            await db.runAsync('DELETE FROM storage WHERE key = ?', key);
          },
        }),
      );
    } finally {
      await db.closeAsync();
    }
  },
};

async function open(): Promise<StoredPrefs> {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await migrateFlutterPrefs({ source: getFlutterPrefs, storage: migrationStorage, platform: Platform.OS, nowMs: Date.now() });
  }
  return StoredPrefs.load(Storage);
}

let opening: Promise<StoredPrefs> | null = null;

/** Share startup for the device store. A failed attempt rejects every caller and can be retried. */
export function loadDevicePrefs(): Promise<StoredPrefs> {
  return (opening ??= open().finally(() => {
    opening = null;
  }));
}
