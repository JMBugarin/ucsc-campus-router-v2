import type { FlutterPrefEntry, FlutterPrefsSource } from '../../../modules/flutter-prefs';
import { asMap, asNum } from '../dart/json';
import type { PrefValue } from './prefs';
import { encodePref, type KeyValueStorage } from './stored-prefs';

/** Set once the Flutter app's values have been copied, so the copy runs once. */
export const migratedKey = 'migrated_from_flutter';

/** shared_preferences_android 2.5: lists are this prefix, `!`, then JSON; doubles and big integers have their own. */
const listPrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu';
const doublePrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBEb3VibGUu';
const bigIntegerPrefix = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBCaWdJbnRlZ2Vy';

type Kind = 'string' | 'bool' | 'int' | 'stringList';

/** Every key the Flutter app saved, with its type. Nothing else is copied. */
const known: Readonly<Record<string, Kind>> = {
  schedule_v1: 'string',
  reminders_on: 'bool',
  remind_lead_v2: 'int',
  home_place: 'string',
  reminders_v1: 'string',
  activity_install: 'string',
  activity_sent_week: 'string',
  activity_pending_weeks: 'stringList',
  activity_withdraw: 'stringList',
};

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** The value as shared_preferences would read it back, or undefined for anything it could not be. */
function decode(entry: FlutterPrefEntry, platform: 'ios' | 'android'): { kind: Kind; value: PrefValue } | undefined {
  const { type, value } = entry;
  if (type === 'bool' && typeof value === 'boolean') return { kind: 'bool', value };
  if (type === 'int' && typeof value === 'number' && Number.isSafeInteger(value)) return { kind: 'int', value };
  if (type === 'stringList' && isStringList(value)) return { kind: 'stringList', value };
  if (type !== 'string' || typeof value !== 'string') return undefined;
  if (platform === 'android') {
    if (value.startsWith(`${listPrefix}!`)) {
      try {
        const list: unknown = JSON.parse(value.slice(listPrefix.length + 1));
        return isStringList(list) ? { kind: 'stringList', value: list } : undefined;
      } catch {
        return undefined;
      }
    }
    if (value.startsWith(listPrefix) || value.startsWith(doublePrefix) || value.startsWith(bigIntegerPrefix)) return undefined;
  }
  return { kind: 'string', value };
}

/** Only the reminders already shown: the Flutter app's pending ones are cancelled and planned again. */
function firedReminders(text: string, nowMs: number): string | undefined {
  try {
    const due = Object.entries(asMap(JSON.parse(text), 'reminders_v1')).filter(([k, at]) => asNum(at, k) <= nowMs);
    return JSON.stringify(Object.fromEntries(due));
  } catch {
    return undefined;
  }
}

/**
 * Copies the values the Flutter build saved into this app's store, once. A key this app already has is left as it
 * is. The Flutter app's notifications still waiting are cancelled, so this app plans them again with its own ids.
 * The Flutter values stay where they are. Returns how many values were copied.
 */
export async function migrateFlutterPrefs({
  source,
  storage,
  platform,
  nowMs,
  cancelPendingNotifications,
}: {
  source: FlutterPrefsSource | null;
  storage: KeyValueStorage;
  platform: 'ios' | 'android';
  nowMs: number;
  cancelPendingNotifications: () => Promise<void>;
}): Promise<number> {
  if (source === null || (await storage.getItemAsync(migratedKey)) !== null) return 0;
  let copied = 0;
  let hadReminders = false;
  for (const entry of await source.readAll()) {
    if (!entry.key.startsWith('flutter.')) continue;
    const name = entry.key.slice('flutter.'.length);
    const decoded = decode(entry, platform);
    if (decoded === undefined || known[name] !== decoded.kind) continue;
    let value = decoded.value;
    if (name === 'reminders_v1') {
      hadReminders = true;
      const fired = firedReminders(value as string, nowMs);
      if (fired === undefined) continue;
      value = fired;
    }
    if ((await storage.getItemAsync(name)) !== null) continue;
    await storage.setItemAsync(name, encodePref(value));
    copied++;
  }
  if (hadReminders) await cancelPendingNotifications();
  await storage.setItemAsync(migratedKey, encodePref(true));
  return copied;
}
