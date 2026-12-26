import { durationText } from '@/lib/format';
import type { Departures, Freshness } from '@/lib/transit/transit-client';

/** One bus at a stop. A prediction METRO has not renewed lately is `old`. */
export type Bus = {
  readonly key: string;
  readonly route: string | null;
  readonly sign: string | null;
  /** Seconds since 1970. */
  readonly time: number;
  readonly state: 'live' | 'old' | 'scheduled';
};

export type Board = {
  readonly buses: readonly Bus[];
  readonly freshness: Freshness;
  /** The service listed buses and all of them have left since. It has not said that no more come. */
  readonly allLeft: boolean;
};

const busesShown = 8;
/** The service calls a prediction stale at the same age, in seconds. */
const liveFor = 90;
const order: Record<Freshness, number> = { fresh: 0, stale: 1, unavailable: 2 };

/**
 * METRO predicts a bus from about 90 minutes before its trip starts. A platform with predictions lists nothing later,
 * so while one platform has them, the other's schedule is cut there too. Its later buses would look like the only ones.
 */
const predictedFor = 90 * 60;

/** What the service says about each platform of a stop, as one list at [now] (seconds since 1970). */
export function boardOf(platforms: readonly Departures[], now: number): Board {
  const listed = platforms.flatMap((p) => p.departures.map((d) => ({ ...d, updated: d.event_time ?? p.status.source_time })));
  const ahead = listed.filter((d) => d.time >= now);
  const predicted = ahead.some((d) => d.kind !== 'scheduled');
  return {
    buses: ahead
      .filter((d) => !predicted || d.kind !== 'scheduled' || d.time < now + predictedFor)
      .sort((a, b) => a.time - b.time)
      .slice(0, busesShown)
      .map((d) => ({
        key: `${d.trip}|${d.stop}|${d.time}`,
        route: d.route,
        sign: d.headsign,
        time: d.time,
        state: d.kind === 'scheduled' ? 'scheduled' : d.kind === 'fresh' && d.updated !== null && now - d.updated <= liveFor ? 'live' : 'old',
      })),
    freshness: platforms.map((p) => p.status.freshness).reduce((a, b) => (order[b] > order[a] ? b : a), 'fresh'),
    allLeft: listed.length > 0 && ahead.length === 0,
  };
}

/** `Now`, `5 min` or `1 h 35 min`. A part of a minute is dropped, so nobody comes too late. */
export function awayText(time: number, now: number): string {
  const minutes = Math.floor((time - now) / 60);
  return minutes < 1 ? 'Now' : durationText(minutes);
}
