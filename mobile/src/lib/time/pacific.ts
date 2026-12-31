import { clock12 } from '../format';
import { TZDateTime } from './tz-date-time';
import { getLocation, Location, UTC } from './zone';

/** UCSC's clock. Classes are on Pacific time wherever the phone happens to be set. */
export function pacific(): Location {
  return getLocation('America/Los_Angeles');
}

/** [moment] in milliseconds since 1970 (or a `Date`), seen on Pacific time. */
export function pacificTime(moment: number | Date): TZDateTime {
  return TZDateTime.from(typeof moment === 'number' ? moment : moment.getTime(), pacific());
}

/** `2:40 PM` on campus. */
export function timeText(ms: number): string {
  const t = pacificTime(ms);
  return clock12(t.hour, t.minute);
}

export type YearMonthDay = { readonly year: number; readonly month: number; readonly day: number };

/** A calendar date as midnight UTC, like Dart's `DateTime.utc(year, month, day)`. Out-of-range fields roll over. */
export function utcDay(year: number, month: number, day: number): TZDateTime {
  return TZDateTime.of(UTC, year, month, day);
}

const two = (n: number) => String(n).padStart(2, '0');

export function isoDate(d: YearMonthDay): string {
  return `${String(d.year).padStart(4, '0')}-${two(d.month)}-${two(d.day)}`;
}

/** `2026-10-12T14:40:00-07:00`: a Pacific time with its offset. */
export function isoWithOffset(t: TZDateTime): string {
  const offset = t.timeZoneOffset;
  const minutes = Math.abs(Math.trunc(offset / 60000));
  const sign = offset < 0 ? '-' : '+';
  return `${isoDate(t)}T${two(t.hour)}:${two(t.minute)}:${two(t.second)}${sign}${two(Math.trunc(minutes / 60))}:${two(minutes % 60)}`;
}
