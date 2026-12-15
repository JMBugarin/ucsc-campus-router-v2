import { requireOptionalNativeModule } from 'expo';

/** One value the Flutter app saved through `shared_preferences`, with its full key (`flutter.schedule_v1`). */
export type FlutterPrefEntry = {
  readonly key: string;
  readonly type: 'string' | 'bool' | 'int' | 'double' | 'stringList' | 'other';
  readonly value?: string | boolean | number | readonly string[];
};

export type FlutterPrefsSource = {
  /** Every `flutter.` value: from the app's `UserDefaults` domain on iOS, the `FlutterSharedPreferences` file on Android. */
  readAll(): Promise<FlutterPrefEntry[]>;
  /**
   * Cancels the notifications the Flutter app scheduled and returns how many. iOS finds them among the pending
   * requests by the keys flutter_local_notifications adds; Android cancels the alarms for [ids] and for the ids in
   * the plugin's own list. This app's notifications are left alone.
   */
  cancelLegacyNotifications(ids: number[]): Promise<number>;
};

/** Null where the native module is not built in (Jest, Expo Go, web). */
export const FlutterPrefs = requireOptionalNativeModule<FlutterPrefsSource>('FlutterPrefs');
