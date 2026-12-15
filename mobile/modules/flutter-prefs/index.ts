import { requireOptionalNativeModule } from 'expo';

/** One value the Flutter app saved through `shared_preferences`, with its full key (`flutter.schedule_v1`). */
export type FlutterPrefEntry = {
  readonly key: string;
  readonly type: 'string' | 'bool' | 'int' | 'double' | 'stringList' | 'other';
  readonly value?: string | boolean | number | readonly string[];
};

export type FlutterPrefsSource = {
  /** Every `flutter.` value: from `UserDefaults` on iOS, from the `FlutterSharedPreferences` file on Android. */
  readAll(): Promise<FlutterPrefEntry[]>;
};

/** Null where the native module is not built in (Jest, Expo Go, web). */
export const FlutterPrefs = requireOptionalNativeModule<FlutterPrefsSource>('FlutterPrefs');
