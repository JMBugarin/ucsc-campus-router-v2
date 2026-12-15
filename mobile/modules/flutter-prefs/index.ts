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
  /** iOS checks the plugin's request metadata. Android checks its receiver with the supplied and cached ids. */
  pendingLegacyNotificationIds(ids: number[]): Promise<number[]>;
  /** Only remove the Flutter requests recorded for handoff. Safe to repeat after an interrupted copy. */
  cancelLegacyNotifications(ids: number[]): Promise<void>;
};

export function getFlutterPrefs(): FlutterPrefsSource | null {
  return requireOptionalNativeModule<FlutterPrefsSource>('FlutterPrefs');
}
