import type { FlutterPrefEntry, FlutterPrefsSource } from '../../../modules/flutter-prefs';
import { notificationId } from '@/features/reminders/reminder';
import { readReminderLedger } from '@/features/reminders/reminder-sync';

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

/** The saved reminders as the Flutter app read them, or null when it would have read none. */
function ledgerOf(text: string): Map<string, number> | null {
  try {
    return readReminderLedger(text);
  } catch {
    return null;
  }
}

/**
 * Copies the values the Flutter build saved into this app's store, once. A key this app already has is left as it
 * is, and the Flutter values stay where they are. The Flutter app's notifications still waiting are cancelled first,
 * so this app plans them again under its own ids; of its saved reminders only those already shown are kept.
 *
 * The copied values and the marker are stored in one transaction, after the cancelling. Anything that fails throws
 * and nothing is stored, so the next try starts from the same place. Until this succeeds the app must not let anyone
 * change their data: a value saved first would hide the Flutter one for good. Returns how many values were copied.
 */
export async function migrateFlutterPrefs({
  source,
  storage,
  platform,
  nowMs,
}: {
  source: FlutterPrefsSource | null;
  storage: KeyValueStorage;
  platform: 'ios' | 'android';
  nowMs: number;
}): Promise<number> {
  if (source === null || (await storage.getItemAsync(migratedKey)) !== null) return 0;
  const rows: [string, string][] = [];
  const legacyIds = new Set<number>();
  for (const entry of await source.readAll()) {
    if (!entry.key.startsWith('flutter.')) continue;
    const name = entry.key.slice('flutter.'.length);
    const decoded = decode(entry, platform);
    if (decoded === undefined || known[name] !== decoded.kind) continue;
    let value = decoded.value;
    if (name === 'reminders_v1') {
      const ledger = ledgerOf(value as string);
      if (ledger === null) continue;
      for (const key of ledger.keys()) legacyIds.add(notificationId(key));
      value = JSON.stringify(Object.fromEntries([...ledger].filter(([, at]) => at <= nowMs)));
    }
    if ((await storage.getItemAsync(name)) !== null) continue;
    rows.push([name, encodePref(value)]);
  }
  await source.cancelLegacyNotifications([...legacyIds]);
  await storage.multiSet([...rows, [migratedKey, encodePref(true)]]);
  return rows.length;
}
