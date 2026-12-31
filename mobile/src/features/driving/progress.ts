import type { DriveRoute, DriveStep } from '../../../../web/src/routing/drive-types';

const earth = 111_195;
const rad = Math.PI / 180;

/** The line of a drive with the metres to each of its points, and where each step starts on it. */
export type Track = { points: [lon: number, lat: number][]; metres: number[]; starts: number[]; steps: readonly DriveStep[]; length: number };

export function trackOf({ drive }: Pick<DriveRoute, 'drive'>): Track {
  const points: Track['points'] = [];
  const metres: number[] = [];
  const starts: number[] = [];
  for (const { line } of drive) {
    starts.push(metres.at(-1) ?? 0);
    for (const [lon, lat] of line) {
      const before = points.at(-1);
      metres.push(before ? metres.at(-1)! + Math.hypot((lon - before[0]) * Math.cos(lat * rad), lat - before[1]) * earth : 0);
      points.push([lon, lat]);
    }
  }
  return { points, metres, starts, steps: drive, length: metres.at(-1) ?? 0 };
}

export type Spot = {
  /** Metres from the start along the line. */
  along: number;
  /** Metres beside the line. */
  off: number;
  lat: number;
  lon: number;
  /** The direction of the line there, in degrees from north. */
  bearing: number;
};

/** The nearest point of the line between [from] and [to] metres along it, on a part that goes about the way of [heading] and near [expected]. */
export function nearest(t: Track, at: { lat: number; lon: number }, from = 0, to = Infinity, heading: number | null = null, expected?: number): Spot | null {
  const kx = Math.cos(at.lat * rad) * earth;
  let best: Spot | null = null;
  let least = Infinity;
  for (let i = 1; i < t.points.length; i++) {
    if (t.metres[i]! < from) continue;
    if (t.metres[i - 1]! > to) break;
    const [aLon, aLat] = t.points[i - 1]!;
    const [bLon, bLat] = t.points[i]!;
    const [ax, ay] = [(aLon - at.lon) * kx, (aLat - at.lat) * earth];
    const [dx, dy] = [(bLon - aLon) * kx, (bLat - aLat) * earth];
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) continue;
    const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
    const off = Math.hypot(ax + u * dx, ay + u * dy);
    const along = t.metres[i - 1]! + u * (t.metres[i]! - t.metres[i - 1]!);
    // A line can cross itself at a ramp, or go back on the same road.
    const cost = off + (expected === undefined ? 0 : Math.abs(along - expected) * 0.05);
    if (cost >= least) continue;
    const bearing = (Math.atan2(dx, dy) / rad + 360) % 360;
    if (heading !== null && angleBetween(heading, bearing) > 80) continue;
    least = cost;
    best = {
      off,
      along,
      lat: aLat + u * (bLat - aLat),
      lon: aLon + u * (bLon - aLon),
      bearing,
    };
  }
  return best;
}

/**
 * Where the car is, about [moved] metres after where it was. The part just ahead comes first, because a drive can pass one
 * place twice. The rest of the line counts only when the car can be anywhere ([wide]).
 */
export function moveOn(t: Track, at: { lat: number; lon: number }, last: number, moved: number, heading: number | null, wide = true): Spot | null {
  const reach = 300 + 2 * moved;
  const same = nearest(t, at, last - 50, last + reach, heading, last + moved);
  if (same !== null && same.off <= 40) return same;
  const ahead = nearest(t, at, last - 50, last + reach, null, last + moved);
  if ((ahead !== null && ahead.off <= 40) || !wide) return ahead;
  const later = nearest(t, at, last + reach);
  return later !== null && (ahead === null || later.off < Math.min(30, ahead.off)) ? later : ahead;
}

/** The step to do next: the first that starts after the car. */
export function nextStep(t: Track, along: number): number {
  const next = t.starts.findIndex((start, i) => i > 0 && start > along + 1);
  return next < 0 ? t.steps.length - 1 : next;
}

/** Seconds that are left of the drive. */
export function secondsLeft(t: Track, along: number): number {
  return t.steps.reduce((sum, step, i) => {
    const start = t.starts[i]!;
    const end = t.starts[i + 1] ?? t.length;
    if (end <= start) return sum;
    return sum + step.seconds * Math.min(1, Math.max(0, (end - along) / (end - start)));
  }, 0);
}

export const angleBetween = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** How far before a turn the voice tells of it: early, and once more when it comes. */
export function callsAt(speed: number): { early: number; now: number } {
  const v = Math.max(speed, 8);
  return { early: Math.min(1600, Math.max(200, v * 30)), now: Math.min(250, Math.max(45, v * 6)) };
}
