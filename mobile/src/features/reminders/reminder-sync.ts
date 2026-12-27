import { dartAddMicros, durationMicros } from '@/lib/dart/date';
import { asMap, asNum, jsonDecode } from '@/lib/dart/json';
import { dartRound, dartToInt } from '@/lib/dart/num';
import { compareNum, dartSort } from '@/lib/dart/sort';
import type { Prefs } from '@/lib/storage/prefs';

import type { Reminder, ReminderScheduler } from './reminder';

/**
 * The saved `reminders_v1` map, read as the Flutter app read it: reminder key -> when it is (or was) due, in
 * milliseconds since 1970. Throws for anything else, and the whole map then counts as empty.
 */
export function readReminderLedger(raw: string): Map<string, number> {
  return new Map(Object.entries(asMap(jsonDecode(raw), prefsKey)).map(([k, v]) => [k, dartToInt(asNum(v, k))]));
}

/** iOS keeps at most 64 pending notifications and silently drops the rest, so fewer are scheduled. */
export const maxPendingReminders = 60;

const prefsKey = 'reminders_v1';
/** Reminders are forgotten this long after they were due. */
const keepForMs = 24 * 3_600_000;
/** A reminder already set for a moment this close to the new one is not set again. */
const sameMomentMs = 2_000;

/**
 * Keeps the phone's scheduled notifications in step with what is still to come. The planner decides when to remind;
 * this only remembers what it has scheduled, so each reminder fires once and a changed plan replaces the old one.
 */
export class ReminderSync {
  /** What the phone was told last, while that could not be saved. */
  private unsaved: ReadonlyMap<string, number> | null = null;

  constructor(
    private readonly scheduler: ReminderScheduler,
    private readonly prefs: Prefs,
  ) {}

  /** reminder key -> when it is (or was) due, in milliseconds since 1970. */
  private load(): Map<string, number> {
    if (this.unsaved !== null) return new Map(this.unsaved);
    try {
      const raw = this.prefs.getString(prefsKey);
      return raw === null ? new Map() : readReminderLedger(raw);
    } catch {
      return new Map();
    }
  }

  private async save(due: ReadonlyMap<string, number>): Promise<void> {
    this.unsaved = due;
    await this.prefs.setString(prefsKey, JSON.stringify(Object.fromEntries(due)));
    this.unsaved = null;
  }

  get hasAny(): boolean {
    return this.load().size > 0;
  }

  /** Keys already shown (or due by now), so the planner does not plan them again. */
  firedKeys(nowMs: number): string[] {
    return [...this.load()].filter(([, at]) => at <= nowMs).map(([key]) => key);
  }

  /**
   * Makes the phone's notifications match [plan] (the reminders still to come). Only the soonest
   * [maxPendingReminders] stay scheduled; a reminder already set for the same moment is left alone. If the phone
   * refuses one, those set before it are still remembered, so the next plan can cancel them.
   */
  async apply(plan: readonly Reminder[], nowMs: number): Promise<void> {
    const due = this.load();
    try {
      await this.change(due, plan, nowMs);
    } finally {
      await this.save(due);
    }
  }

  /** Cancels and schedules what [plan] asks for, noting each step in [due]. */
  private async change(due: Map<string, number>, plan: readonly Reminder[], nowMs: number): Promise<void> {
    for (const [key, at] of [...due]) if (at < nowMs - keepForMs) due.delete(key);
    const kept = soonest(plan);
    const planned = new Set(kept.map((r) => r.key));

    const pending = [...due].filter(([, at]) => at > nowMs).map(([key]) => key);
    for (const key of pending) {
      if (!planned.has(key)) {
        await this.scheduler.cancel(key);
        due.delete(key);
      }
    }

    for (const r of kept) {
      if (r.inSeconds <= 0) {
        if (due.has(r.key)) continue;
        await this.scheduler.show(r);
        due.set(r.key, nowMs);
      } else {
        const at = dartAddMicros(nowMs, durationMicros(dartRound(r.inSeconds * 1000)));
        const already = due.get(r.key);
        if (already !== undefined && already > nowMs && Math.abs(already - at) < sameMomentMs) continue;
        await this.scheduler.schedule(r, at);
        due.set(r.key, at);
      }
    }
  }

  /** Cancels everything still pending (reminders were switched off). */
  async clear(nowMs: number): Promise<void> {
    const due = this.load();
    this.unsaved = due;
    for (const [key, at] of [...due]) {
      if (at > nowMs) await this.scheduler.cancel(key);
      due.delete(key);
    }
    await this.prefs.remove(prefsKey);
    this.unsaved = null;
  }
}

/**
 * [plan] without the reminders that would not fit under the platform's limit. iOS keeps the soonest 64 pending
 * notifications and drops the rest without a word, so the later ones are left out here.
 */
function soonest(plan: readonly Reminder[]): readonly Reminder[] {
  const pending = dartSort(
    plan.filter((r) => r.inSeconds > 0),
    (a, b) => compareNum(a.inSeconds, b.inSeconds),
  );
  if (pending.length <= maxPendingReminders) return plan;
  const dropped = new Set(pending.slice(maxPendingReminders).map((r) => r.key));
  return plan.filter((r) => !dropped.has(r.key));
}
