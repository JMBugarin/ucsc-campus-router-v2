import { packedZones } from './tzdb.gen';

export const maxTime = 8_640_000_000_000_000;
export const minTime = -maxTime;

export type TimeZone = { readonly offset: number; readonly isDst: boolean; readonly abbreviation: string };

const utcZone: TimeZone = { offset: 0, isDst: false, abbreviation: 'UTC' };

const lastYear = 2037;
const afterLastYear = Date.UTC(lastYear + 1, 0, 1);

/**
 * The database lists each clock change until 2037 and has no rule for later ones. They fall on a weekday of a month
 * ("the second Sunday of March"), so a later instant is looked up in the last listed year with that date on that weekday.
 */
function inListedYear(ms: number): number {
  const later = new Date(ms);
  const listed = new Date(ms);
  for (let year = lastYear; ; year--) {
    listed.setTime(ms);
    listed.setUTCFullYear(year);
    if (listed.getUTCDay() === later.getUTCDay()) return listed.getTime();
  }
}

/** A time zone with its transitions, as in package:timezone. Offsets and times are in milliseconds. */
export class Location {
  constructor(
    readonly name: string,
    private readonly transitionAt: readonly number[],
    private readonly transitionZone: readonly number[],
    private readonly zones: readonly TimeZone[],
  ) {}

  timeZone(ms: number): TimeZone {
    if (this.zones.length === 0) return utcZone;
    const at = this.transitionAt;
    if (at.length === 0 || ms < at[0]!) return this.firstZone();
    const unlisted = ms >= afterLastYear && ms >= at[at.length - 1]! && ms <= maxTime;
    const when = unlisted ? inListedYear(ms) : ms;
    let lo = 0;
    let hi = at.length;
    while (hi - lo > 1) {
      const m = lo + Math.trunc((hi - lo) / 2);
      if (when < at[m]!) hi = m;
      else lo = m;
    }
    return this.zones[this.transitionZone[lo]!]!;
  }

  private firstZone(): TimeZone {
    const zones = this.zones;
    if (!this.transitionZone.includes(0)) return zones[0]!;
    const first = this.transitionZone[0];
    if (first !== undefined && zones[first]!.isDst) {
      for (let zi = first - 1; zi >= 0; zi--) {
        if (!zones[zi]!.isDst) return zones[zi]!;
      }
    }
    for (const zi of this.transitionZone) {
      if (!zones[zi]!.isDst) return zones[zi]!;
    }
    return zones[0]!;
  }
}

export class LocationNotFoundError extends Error {
  constructor(name: string) {
    super(`Location with the name "${name}" doesn't exist`);
  }
}

const cache = new Map<string, Location>();

/** A zone from the database the Flutter app used. Throws [LocationNotFoundError] for a name it does not have. */
export function getLocation(name: string): Location {
  const cached = cache.get(name);
  if (cached) return cached;
  if (!Object.hasOwn(packedZones, name)) throw new LocationNotFoundError(name);
  const [deltas, transitionZone, zones] = packedZones[name]!;
  let seconds = 0;
  const transitionAt = deltas.map((d) => {
    seconds += d;
    return seconds * 1000;
  });
  const location = new Location(
    name,
    transitionAt,
    transitionZone,
    zones.map(([offset, isDst, abbreviation]) => ({ offset: offset * 1000, isDst: isDst === 1, abbreviation })),
  );
  cache.set(name, location);
  return location;
}

/** package:timezone's `UTC`: named `Etc/UTC`, offset 0 at every instant. The database has no zone named plain `UTC`. */
export const UTC = new Location('Etc/UTC', [minTime], [0], [utcZone]);
