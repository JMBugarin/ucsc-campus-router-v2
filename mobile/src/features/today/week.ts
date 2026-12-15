import { clock12 } from '@/lib/format';
import { dartDateTimeTryParse } from '@/lib/dart/date';
import { utcDay } from '@/lib/time/pacific';
import { TZDateTime } from '@/lib/time/tz-date-time';
import { UTC } from '@/lib/time/zone';

import type { Meeting } from '../schedule/meeting';
import {
  classCountText,
  noClassesOnOtherDayText,
  occurrences,
  whyNoClasses,
  type Day,
  type NoClassesReason,
  type Occurrence,
} from './day-plan';

/** One day of the week view: its classes in time order, or why there are none. */
export type WeekDay = {
  readonly day: Day;
  readonly classes: readonly Occurrence[];
  readonly reason: NoClassesReason | null;
};

/** [days] days from [start] with their classes, worked out on the phone from the saved schedule. */
export function weekFrom({
  meetings,
  start,
  holidays,
  days = 7,
}: {
  meetings: readonly Meeting[];
  start: Day;
  holidays: ReadonlySet<string>;
  days?: number;
}): WeekDay[] {
  const week: WeekDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = utcDay(start.year, start.month, start.day + i);
    const classes = occurrences(meetings, day, holidays);
    week.push({ day, classes, reason: classes.length === 0 ? whyNoClasses(meetings, day, holidays) : null });
  }
  return week;
}

const dayOf = (iso: string) => {
  const parsed = dartDateTimeTryParse(`${iso}T00:00:00Z`);
  return parsed === null ? null : TZDateTime.from(parsed.ms, UTC);
};

/** The first and last day the schedule covers, widened to include [today], as midnight UTC. */
export function scheduleSpan(meetings: readonly Meeting[], today: Day): { first: Day; last: Day } {
  let first = today;
  let last = today;
  for (const m of meetings) {
    const s = dayOf(m.startDate);
    const e = dayOf(m.endDate);
    if (s !== null && s.isBefore(first)) first = s;
    if (e !== null && e.isAfter(last)) last = e;
  }
  return { first, last };
}

/** `3 classes, 9:00 AM to 3:45 PM.`, or why there are none. */
export function weekDayText(d: WeekDay): string {
  if (d.classes.length === 0) return noClassesOnOtherDayText(d.reason);
  const first = d.classes[0]!.start;
  const last = d.classes[d.classes.length - 1]!.end;
  return classCountText(d.classes.length, clock12(first.hour, first.minute), clock12(last.hour, last.minute));
}
