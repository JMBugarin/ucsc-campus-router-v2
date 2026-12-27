import type { FlutterPrefEntry, FlutterPrefsSource } from '../../../modules/flutter-prefs';
import { notificationId } from '@/features/reminders/reminder';
import { planAheadDays } from '@/features/reminders/reminder-planner';
import { maxPendingReminders, readReminderLedger } from '@/features/reminders/reminder-sync';
import { maxMeetings } from '@/features/schedule/import/clean';
import { Meeting } from '@/features/schedule/meeting';
import { occurrences } from '@/features/today/day-plan';
import { asList, asMap, jsonDecode } from '@/lib/dart/json';
import { isoWithOffset, pacificTime, utcDay } from '@/lib/time/pacific';

import type { PrefValue } from './prefs';
import { encodePref } from './stored-prefs';

/** Set once the Flutter app's values have been copied, so the copy runs once. */
export const migratedKey = 'migrated_from_flutter';
export const handoffKey = 'flutter_pending_notifications';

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

export interface MigrationTransaction {
  get(key: string): Promise<string | null>;
  insertIfAbsent(key: string, value: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}

export interface MigrationStorage {
  getItemAsync(key: string): Promise<string | null>;
  transaction(task: (tx: MigrationTransaction) => Promise<void>): Promise<void>;
}

/**
 * A crash can leave an Android alarm without either index. Include yesterday for delayed alarms. The keys built here
 * are the Flutter app's; this app's name the class too.
 */
function addAndroidCandidates(ids: Set<number>, raw: PrefValue | undefined, schedule: PrefValue | undefined, nowMs: number): void {
  if (typeof raw === 'string') {
    try {
      // A bad time invalidates the ledger for sync, but the keys can still identify alarms.
      for (const key of Object.keys(asMap(jsonDecode(raw), 'reminders_v1')).slice(0, 2 * maxPendingReminders)) {
        ids.add(notificationId(key));
      }
    } catch {
      // Try the saved schedule independently.
    }
  }
  if (typeof schedule !== 'string') return;
  let rows;
  try {
    rows = asList(jsonDecode(schedule), 'schedule_v1');
  } catch {
    return;
  }
  const here = pacificTime(nowMs);
  const today = utcDay(here.year, here.month, here.day);
  const holidays = new Set<string>();
  for (const row of rows.slice(0, maxMeetings)) {
    try {
      const meeting = Meeting.fromJson(asMap(row, 'schedule_v1'));
      for (let offset = -1; offset < planAheadDays; offset++) {
        for (const c of occurrences([meeting], today.add(offset * 86_400_000), holidays)) {
          ids.add(notificationId(`${isoWithOffset(c.start)}|class`));
        }
      }
    } catch {
      // A damaged class must not hide the others.
    }
  }
}

function pendingIds(text: string): number[] {
  const ids: unknown = JSON.parse(text);
  if (!Array.isArray(ids) || !ids.every(Number.isSafeInteger)) throw new Error('Invalid Flutter notification handoff');
  return ids;
}

/** Record the pending ids before removing anything. Retries and competing copies must use the same snapshot. */
async function handoff(storage: MigrationStorage, source: FlutterPrefsSource, candidates: Set<number>): Promise<number[] | null> {
  const saved = await storage.getItemAsync(handoffKey);
  if (saved !== null) return pendingIds(saved);
  const found = await source.pendingLegacyNotificationIds([...candidates]);
  let pending: number[] | null = null;
  await storage.transaction(async (tx) => {
    if ((await tx.get(migratedKey)) !== null) return;
    const inserted = await tx.insertIfAbsent(handoffKey, JSON.stringify(found));
    pending = inserted ? found : pendingIds((await tx.get(handoffKey))!);
  });
  return pending;
}

/** Startup stays blocked until the copy and marker commit together. An interrupted cleanup leaves only the handoff. */
export async function migrateFlutterPrefs({
  source,
  storage,
  platform,
  nowMs,
}: {
  source: () => FlutterPrefsSource | null;
  storage: MigrationStorage;
  platform: 'ios' | 'android';
  nowMs: number;
}): Promise<number> {
  if ((await storage.getItemAsync(migratedKey)) !== null) return 0;
  const phone = source();
  if (phone === null) throw new Error('FlutterPrefs is unavailable');

  const values = new Map<string, PrefValue>();
  for (const entry of await phone.readAll()) {
    if (!entry.key.startsWith('flutter.')) continue;
    const name = entry.key.slice('flutter.'.length);
    const decoded = decode(entry, platform);
    if (decoded !== undefined && known[name] === decoded.kind) values.set(name, decoded.value);
  }
  const raw = values.get('reminders_v1');
  const ledger = typeof raw === 'string' ? ledgerOf(raw) : null;
  const candidates = new Set<number>();
  if (ledger) for (const key of ledger.keys()) candidates.add(notificationId(key));
  if (platform === 'android') addAndroidCandidates(candidates, ledger ? undefined : raw, values.get('schedule_v1'), nowMs);
  const pending = await handoff(storage, phone, candidates);
  if (pending === null) return 0;
  await phone.cancelLegacyNotifications(pending);

  if (ledger === null) values.delete('reminders_v1');
  else {
    const removed = new Set(pending);
    const fired = [...ledger].filter(([key, at]) => at <= nowMs && !removed.has(notificationId(key)));
    values.set('reminders_v1', JSON.stringify(Object.fromEntries(fired)));
  }
  let copied = 0;
  await storage.transaction(async (tx) => {
    if (!(await tx.insertIfAbsent(migratedKey, encodePref(true)))) return;
    for (const [key, value] of values) {
      if (await tx.insertIfAbsent(key, encodePref(value))) copied++;
    }
    await tx.remove(handoffKey);
  });
  return copied;
}
