import { Campus, Entrance } from '@/lib/campus/campus';
import { GeoPoint } from '@/lib/campus/geo';
import { dartHttpsUri, doubleToString } from '@/lib/dart/num';

/** Where to send someone who wants to walk to a room: the point on the map and what to call it. */
export type WalkTarget = {
  readonly label: string;
  readonly point: GeoPoint;
  /** When the class there ends, for how long a car stays. */
  readonly until?: number;
  /** A home off campus: whether this person lives there and can use its parking. */
  readonly ownParking?: boolean;
  /** The parking lot that this place is. */
  readonly lot?: string;
};

export const endpoint = ({ label, point, ownParking, lot }: WalkTarget) => ({ name: label, lat: point.lat, lon: point.lon, ownParking, lot });

/** A home in town has parking of its own for who [lives] there. On campus the rules of the lots count. */
export const homeTarget = (label: string, point: GeoPoint, area: string, lives = true): WalkTarget => ({ label, point, ...(area === 'Off campus' && { ownParking: lives }) });

/**
 * The door to walk to for [location] (a schedule-style place such as `Kresge Acad 3201`), or null when it is online,
 * to be announced, unknown, or has no position yet. A door checked for the room comes first, then the door nearest
 * the room, then the building's main entrance, then any entrance, then the room itself, then the building's middle.
 */
export function walkTarget(campus: Campus, location: string): WalkTarget | null {
  const r = campus.resolve(location);
  if (r.kind !== 'building') return null;
  const building = campus.buildings.get(r.buildingId!)!;
  let door: Entrance | null = r.entrances.find((e) => e.kind === 'override') ?? null;
  const room = r.roomPoint?.point ?? null;
  if (door === null && room !== null) door = nearestDoor(r.entrances, room);
  door ??= r.entrances.find((e) => e.kind === 'main') ?? null;
  door ??= r.entrances[0] ?? null;
  const point = door?.point ?? r.roomPoint?.point ?? building.centroid;
  if (point === null) return null;
  return { label: r.room === null ? building.name : `${building.name} ${r.room}`, point };
}

/** The mapped door closest to [room], ignoring outline-centre approach points. */
export function nearestDoor(entrances: readonly Entrance[], room: GeoPoint): Entrance | null {
  let best: Entrance | null = null;
  for (const e of entrances) {
    if (e.kind === 'approach') continue;
    if (best === null || e.point.metresTo(room) < best.point.metresTo(room)) best = e;
  }
  return best;
}

const destination = (target: WalkTarget) => `${doubleToString(target.point.lat)},${doubleToString(target.point.lon)}`;

/**
 * A link that opens walking directions to [target] in the phone's maps app, starting from where the phone is.
 * Apple Maps on iPhones, Google Maps elsewhere. The link omits the starting point.
 */
export function walkingDirectionsUri(target: WalkTarget, android: boolean): string {
  return android
    ? dartHttpsUri('www.google.com', '/maps/dir/', { api: '1', destination: destination(target), travelmode: 'walking' })
    : dartHttpsUri('maps.apple.com', '/', { daddr: destination(target), dirflg: 'w' });
}

/**
 * A link that opens bus and transit directions to [target] in the phone's maps app: its own times and the walking
 * alternative side by side, for anyone who would rather ride even when walking is quicker.
 */
export function transitDirectionsUri(target: WalkTarget, android: boolean): string {
  return android
    ? dartHttpsUri('www.google.com', '/maps/dir/', { api: '1', destination: destination(target), travelmode: 'transit' })
    : dartHttpsUri('maps.apple.com', '/', { daddr: destination(target), dirflg: 'r' });
}

/** A link that opens driving directions to [target] in the phone's maps app. */
export function drivingDirectionsUri(target: WalkTarget, android: boolean): string {
  return android
    ? dartHttpsUri('www.google.com', '/maps/dir/', { api: '1', destination: destination(target), travelmode: 'driving' })
    : dartHttpsUri('maps.apple.com', '/', { daddr: destination(target), dirflg: 'd' });
}

/** A link that opens bike directions to [target] in the phone's maps app. */
export function bikeDirectionsUri(target: WalkTarget, android: boolean): string {
  return android
    ? dartHttpsUri('www.google.com', '/maps/dir/', { api: '1', destination: destination(target), travelmode: 'bicycling' })
    : dartHttpsUri('maps.apple.com', '/directions', { destination: destination(target), mode: 'cycling' });
}
