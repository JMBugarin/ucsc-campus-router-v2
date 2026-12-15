import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Storage } from 'expo-sqlite/kv-store';

import { FlutterPrefs } from '../../../modules/flutter-prefs';
import { migrateFlutterPrefs } from './flutter-migration';
import { StoredPrefs } from './stored-prefs';

/**
 * The prefs saved on this phone, in the app's SQLite key-value store. On the first start after the Flutter build,
 * its values are copied in first. A copy that fails is tried again at the next start.
 */
export async function loadDevicePrefs(): Promise<StoredPrefs> {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await migrateFlutterPrefs({
      source: FlutterPrefs,
      storage: Storage,
      platform: Platform.OS,
      nowMs: Date.now(),
      cancelPendingNotifications: () => Notifications.cancelAllScheduledNotificationsAsync(),
    }).catch(() => 0);
  }
  return StoredPrefs.load(Storage);
}
