import { Platform } from 'react-native';
import { Storage } from 'expo-sqlite/kv-store';

import { FlutterPrefs } from '../../../modules/flutter-prefs';
import { migrateFlutterPrefs } from './flutter-migration';
import { StoredPrefs } from './stored-prefs';

/**
 * The prefs saved on this phone, in the app's SQLite key-value store. On the first start after the Flutter build,
 * its values are copied in first. Rejects when that copy fails: nothing was copied, and the app should offer to try
 * again instead of starting without the data.
 */
export async function loadDevicePrefs(): Promise<StoredPrefs> {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await migrateFlutterPrefs({ source: FlutterPrefs, storage: Storage, platform: Platform.OS, nowMs: Date.now() });
  }
  return StoredPrefs.load(Storage);
}
