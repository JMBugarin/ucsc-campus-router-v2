import { ArgumentError, FormatException } from './errors';
import { exactInt, wrap64 } from './num';

const parseFormat =
  /^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$/;

/** The latest instant Dart allows, in milliseconds either side of 1970. */
export const maxMs = 8_640_000_000_000_000;
const maxMicros = BigInt(maxMs) * BigInt(1000);

const floorDiv = (a: number, b: number) => Math.floor(a / b);
const mod = (a: number, b: number) => a - b * Math.floor(a / b);
const isLeapYear = (y: number) => mod(y, 4) === 0 && (mod(y, 100) !== 0 || mod(y, 400) === 0);
const daysUntilMonth = [
  [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334],
  [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335],
] as const;

/** Days from 1970-01-01 to the date, with months and days past their range carried over as Dart does. */
function daysSinceEpoch(year: number, month: number, day: number): number {
  let m = month - 1;
  let y = year;
  if (m >= 12 || m < 0) {
    y += floorDiv(m, 12);
    m = mod(m, 12);
  }
  const dayFromYear = 365 * (y - 1970) + floorDiv(y - 1969, 4) - floorDiv(y - 1901, 100) + floorDiv(y - 1601, 400);
  return day - 1 + daysUntilMonth[isLeapYear(y) ? 1 : 0][m]! + dayFromYear;
}

/**
 * Milliseconds of `DateTime.utc(year, month, ...)`. Fields past their range carry over as in Dart, and an instant
 * outside Dart's range throws an ArgumentError, as the Dart constructor does.
 */
export function dartUtcMs(year: number, month = 1, day = 1, hour = 0, minute = 0, second = 0, millisecond = 0): number {
  const ms = daysSinceEpoch(year, month, day) * 86_400_000 + hour * 3_600_000 + minute * 60_000 + second * 1000 + millisecond;
  if (!(Math.abs(ms) <= maxMs)) {
    throw new ArgumentError(`(${year}, ${month}, ${day}, ${hour}, ${minute}, ${second}, ${millisecond}, 0)`);
  }
  return ms === 0 ? 0 : ms;
}

const thousand = BigInt(1000);

/** `Duration(milliseconds: ms).inMicroseconds`: the product wraps at 64 bits, as Dart's ints do. */
export const durationMicros = (ms: number): bigint => wrap64(exactInt(ms) * thousand);

/**
 * `DateTime.add` on an instant in whole milliseconds: the sum in microseconds wraps at 64 bits, then the range is
 * checked as Dart checks it. Returns the new instant floored to milliseconds.
 */
export function dartAddMicros(ms: number, micros: bigint): number {
  const value = wrap64(BigInt(ms) * thousand + micros);
  let whole = value / thousand;
  if (value % thousand < BigInt(0)) whole -= BigInt(1);
  const msOut = Number(whole);
  if (!(Math.abs(msOut) <= maxMs)) {
    throw new RangeError(`millisecondsSinceEpoch: Not in inclusive range -${maxMs}..${maxMs}: ${whole}`);
  }
  if (msOut === maxMs && value !== whole * thousand) {
    throw new ArgumentError(`microsecond: Time including microseconds is outside valid range`);
  }
  return msOut === 0 ? 0 : msOut;
}

export type DartDateTime = { readonly ms: number; readonly isUtc: boolean };

/**
 * Dart's `DateTime.tryParse`. Out-of-range fields roll over, the range is checked on the final instant to the
 * microsecond, and `ms` is that instant floored to whole milliseconds, as Dart's `millisecondsSinceEpoch` is.
 * A time with no zone is local time, which comes from JavaScript's local time zone.
 */
export function dartDateTimeTryParse(text: string): DartDateTime | null {
  const m = parseFormat.exec(text);
  if (m === null) return null;
  const int = (s: string | undefined) => (s === undefined ? 0 : Number(s));
  const fraction = m[7] === undefined ? 0 : Number(m[7].padEnd(6, '0').slice(0, 6));
  let minute = int(m[5]);
  const isUtc = m[8] !== undefined;
  if (m[9] !== undefined) minute -= (m[9] === '-' ? -1 : 1) * (int(m[11]) + 60 * int(m[10]));
  const [year, month, day, hour, second] = [Number(m[1]), Number(m[2]), Number(m[3]), int(m[4]), int(m[6])];
  const millisecond = Math.trunc(fraction / 1000);
  const microsecond = fraction % 1000;
  if (isUtc) {
    const ms = daysSinceEpoch(year, month, day) * 86_400_000 + hour * 3_600_000 + minute * 60_000 + second * 1000 + millisecond;
    const micros = BigInt(ms) * BigInt(1000) + BigInt(microsecond);
    if (micros > maxMicros || micros < -maxMicros) return null;
    return { ms: ms === 0 ? 0 : ms, isUtc };
  }
  const date = new Date(2000, 0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hour, minute, second, millisecond);
  const ms = date.getTime();
  if (Number.isNaN(ms) || Math.abs(ms) > maxMs || (ms === maxMs && microsecond > 0)) return null;
  return { ms, isUtc };
}

/** Dart's `DateTime.parse`. */
export function dartDateTimeParse(text: string): DartDateTime {
  const parsed = dartDateTimeTryParse(text);
  if (parsed === null) throw new FormatException(`Invalid date format\n${text}`);
  return parsed;
}
