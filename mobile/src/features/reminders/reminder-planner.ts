import { compareNum, dartSort } from '@/lib/dart/sort';
import { clock12 } from '@/lib/format';
import { isoWithOffset, pacificTime, utcDay } from '@/lib/time/pacific';

import type { Meeting } from '../schedule/meeting';
import { occurrences } from '../today/day-plan';
import type { Reminder } from './reminder';

/** How many days ahead reminders are planned, counting today. */
export const planAheadDays = 7;

const dayMs = 86_400_000;

/**
 * A reminder [leadMinutes] before each class over the next [days] days. A lead of 0 reminds at the start. Keys in
 * [sent] are skipped, and a class whose reminder time has already passed gets none. The key holds what the reminder
 * says, so classes at the same time each have one, and a class that moves to another room gets a new one.
 */
export function planReminders({
  meetings,
  now,
  holidays,
  leadMinutes,
  sent = new Set(),
  days = planAheadDays,
}: {
  meetings: readonly Meeting[];
  now: number;
  holidays: ReadonlySet<string>;
  leadMinutes: number;
  sent?: ReadonlySet<string>;
  days?: number;
}): Reminder[] {
  const here = pacificTime(now);
  const today = utcDay(here.year, here.month, here.day);
  const plan: Reminder[] = [];
  for (let offset = 0; offset < days; offset++) {
    for (const c of occurrences(meetings, today.add(offset * dayMs), holidays)) {
      if (!c.start.isAfter(here)) continue;
      const key = `${isoWithOffset(c.start)}|class|${c.label}|${c.meeting.location}`;
      const remindAt = c.start.subtract(leadMinutes * 60_000);
      const seconds = remindAt.difference(here) / 1000;
      if (seconds < 0 || sent.has(key)) continue;
      const when = clock12(c.start.hour, c.start.minute);
      plan.push({
        stage: 'class',
        key,
        inSeconds: seconds,
        title: leadMinutes > 0 ? `${c.label} in ${leadMinutes} min` : `${c.label} is starting`,
        body: c.meeting.location === '' ? `Starts at ${when}.` : `${c.meeting.location} at ${when}.`,
      });
    }
  }
  return dartSort(plan, (a, b) => compareNum(a.inSeconds, b.inSeconds));
}
