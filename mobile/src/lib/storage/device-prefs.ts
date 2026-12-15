import { Storage } from 'expo-sqlite/kv-store';

import { StoredPrefs } from './stored-prefs';

/** The prefs saved on this phone, in the app's SQLite key-value store. */
export const loadDevicePrefs = (): Promise<StoredPrefs> => StoredPrefs.load(Storage);
