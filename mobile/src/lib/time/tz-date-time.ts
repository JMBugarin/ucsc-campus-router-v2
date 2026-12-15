import { dartUtcMs, maxMs } from '../dart/date';

import { Location, TimeZone } from './zone';

/** Milliseconds of `DateTime.utc(year, month, day, ...)`, which carries overflowing fields over as Dart does. */
export const utcMs = dartUtcMs;

/** The instant that a wall time in [location] names, as package:timezone finds it (Joda's method). */
function utcFromLocal(localMs: number, location: Location): number {
  const localOffset = location.lookupTimeZone(localMs).timeZone.offset;
  const adjustedInstant = localMs - localOffset;
  const adjustedOffset = location.lookupTimeZone(adjustedInstant).timeZone.offset;
  let ms = localMs - adjustedOffset;
  if (localOffset !== adjustedOffset) {
    if (
      localOffset - adjustedOffset < 0 &&
      adjustedOffset !== location.lookupTimeZone(localMs - adjustedOffset).timeZone.offset
    ) {
      ms = adjustedInstant;
    }
  }
  return ms;
}

/** An instant seen in a time zone: package:timezone's `TZDateTime`. Durations are milliseconds. */
export class TZDateTime {
  readonly timeZone: TimeZone;
  private readonly local: Date;

  private constructor(
    readonly millisecondsSinceEpoch: number,
    readonly location: Location,
  ) {
    if (!(Math.abs(millisecondsSinceEpoch) <= maxMs)) {
      throw new RangeError(`millisecondsSinceEpoch: Not in inclusive range -${maxMs}..${maxMs}: ${millisecondsSinceEpoch}`);
    }
    this.timeZone = location.timeZone(millisecondsSinceEpoch);
    const local = millisecondsSinceEpoch + this.timeZone.offset;
    if (!(Math.abs(local) <= maxMs)) {
      throw new RangeError(`millisecondsSinceEpoch: Not in inclusive range -${maxMs}..${maxMs}: ${local}`);
    }
    this.local = new Date(local);
  }

  /** `TZDateTime.from` / `fromMillisecondsSinceEpoch`. */
  static from(ms: number, location: Location): TZDateTime {
    return new TZDateTime(ms, location);
  }

  /** `TZDateTime(location, year, month, day, ...)`. */
  static of(
    location: Location,
    year: number,
    month = 1,
    day = 1,
    hour = 0,
    minute = 0,
    second = 0,
    millisecond = 0,
  ): TZDateTime {
    return new TZDateTime(utcFromLocal(utcMs(year, month, day, hour, minute, second, millisecond), location), location);
  }

  get year(): number {
    return this.local.getUTCFullYear();
  }
  get month(): number {
    return this.local.getUTCMonth() + 1;
  }
  get day(): number {
    return this.local.getUTCDate();
  }
  get hour(): number {
    return this.local.getUTCHours();
  }
  get minute(): number {
    return this.local.getUTCMinutes();
  }
  get second(): number {
    return this.local.getUTCSeconds();
  }
  get millisecond(): number {
    return this.local.getUTCMilliseconds();
  }
  /** 1 is Monday, 7 is Sunday. */
  get weekday(): number {
    return ((this.local.getUTCDay() + 6) % 7) + 1;
  }
  get timeZoneOffset(): number {
    return this.timeZone.offset;
  }

  add(ms: number): TZDateTime {
    return new TZDateTime(this.millisecondsSinceEpoch + ms, this.location);
  }
  subtract(ms: number): TZDateTime {
    return new TZDateTime(this.millisecondsSinceEpoch - ms, this.location);
  }
  /** `this - other` in milliseconds. */
  difference(other: { millisecondsSinceEpoch: number }): number {
    return this.millisecondsSinceEpoch - other.millisecondsSinceEpoch;
  }
  isBefore(other: { millisecondsSinceEpoch: number }): boolean {
    return this.millisecondsSinceEpoch < other.millisecondsSinceEpoch;
  }
  isAfter(other: { millisecondsSinceEpoch: number }): boolean {
    return this.millisecondsSinceEpoch > other.millisecondsSinceEpoch;
  }
  isAtSameMomentAs(other: { millisecondsSinceEpoch: number }): boolean {
    return this.millisecondsSinceEpoch === other.millisecondsSinceEpoch;
  }
  compareTo(other: { millisecondsSinceEpoch: number }): number {
    const d = this.millisecondsSinceEpoch - other.millisecondsSinceEpoch;
    return d < 0 ? -1 : d > 0 ? 1 : 0;
  }
  equals(other: TZDateTime): boolean {
    return this.millisecondsSinceEpoch === other.millisecondsSinceEpoch && this.location.name === other.location.name;
  }
}
