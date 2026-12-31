import { dartDateTimeTryParse } from '@/lib/dart/date';
import { isoDate } from '@/lib/time/pacific';
import { TZDateTime } from '@/lib/time/tz-date-time';
import { UTC } from '@/lib/time/zone';

import type { AcademicCalendar } from '@/lib/campus/academic-calendar';

import type { Meeting } from '../schedule/meeting';
import type { Day } from './day-plan';

const dayOf = (iso: string) => {
  const parsed = dartDateTimeTryParse(`${iso}T00:00:00Z`);
  return parsed === null ? null : TZDateTime.from(parsed.ms, UTC);
};

/** The first and last day the schedule covers with the break after it, widened to include [today], as midnight UTC. */
export function scheduleSpan(meetings: readonly Meeting[], today: Day, calendar?: AcademicCalendar): { first: Day; last: Day } {
  let first = today;
  let last = today;
  for (const m of meetings) {
    const s = dayOf(m.startDate);
    const e = dayOf(m.endDate);
    if (s !== null && s.isBefore(first)) first = s;
    if (e !== null && e.isAfter(last)) last = e;
  }
  const end = isoDate(last);
  const soon = isoDate(last.add(14 * 86_400_000));
  const after = calendar?.dates.find((d) => d.kind === 'break' && d.end > end && d.start <= soon);
  return { first, last: after === undefined ? last : dayOf(after.end)! };
}
