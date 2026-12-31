import { asBoolOrNull, asMapOrNull, asNum, asString, asStringOrNull, type JsonMap } from '@/lib/dart/json';
import { Campus, SearchHit } from '@/lib/campus/campus';
import { GeoPoint } from '@/lib/campus/geo';
import { Housing, housingSubtitle } from '@/lib/campus/housing';
import type { BusStop } from '@/lib/transit/bus-stops';

/** One search answer: a building, or a room inside one. */
export type Place = {
  readonly buildingId: string;
  readonly buildingName: string;
  /** Building name plus room, for showing. */
  readonly label: string;
  /** A schedule-style location that resolves back to this place, such as `Kresge College Academic Building 3201`. */
  readonly query: string;
  readonly room: string | null;
  /** False when the building lists its rooms and this one is not among them. */
  readonly roomKnown: boolean | null;
  readonly floor: string | null;
  readonly point: GeoPoint | null;
  /** A residence hall or apartment building: walked to as a whole, never resolved as a class location. */
  readonly isHousing: boolean;
  /** Shown under the name in search results and on the page of the place. */
  readonly subtitle: string | null;
  /** METRO's ids for a bus stop, which shows its next buses. Like a dorm, it is walked to as a whole. */
  readonly stops?: readonly string[];
  /** When the class ends that this room was opened from, for how long a car stays. */
  readonly until?: number;
};

export function place(p: Pick<Place, 'buildingId' | 'buildingName' | 'label' | 'query'> & Partial<Place>): Place {
  return {
    room: null,
    roomKnown: null,
    floor: null,
    point: null,
    isHousing: false,
    subtitle: null,
    ...p,
  };
}

export const isRoom = (p: Place) => p.room !== null;

export function placeFromHousing(h: Housing): Place {
  return place({
    buildingId: h.id,
    buildingName: h.area,
    label: h.name,
    query: h.name,
    point: h.point,
    isHousing: true,
    subtitle: housingSubtitle(h),
  });
}

export function placeFromStop(s: BusStop): Place {
  return place({
    buildingId: s.id,
    buildingName: s.name,
    label: `${s.name} stop`,
    query: s.name,
    point: s.point,
    subtitle: 'Santa Cruz METRO',
    stops: s.stops,
  });
}

export function placeFromHit(hit: SearchHit): Place {
  return place({
    buildingId: hit.buildingId,
    buildingName: hit.buildingName,
    label: hit.label,
    query: hit.query,
    room: hit.room,
    roomKnown: hit.roomKnown,
    floor: hit.floor,
    point: hit.point,
  });
}

/** Throws a TypeError for a missing or mistyped field, as the Dart casts do. */
export function placeFromJson(json: JsonMap): Place {
  const point = asMapOrNull(json.point, 'point');
  return place({
    buildingId: asString(json.building_id, 'building_id'),
    buildingName: asString(json.building_name, 'building_name'),
    label: asString(json.label, 'label'),
    query: asString(json.query, 'query'),
    room: asStringOrNull(json.room, 'room'),
    roomKnown: asBoolOrNull(json.room_known, 'room_known'),
    floor: asStringOrNull(json.floor, 'floor'),
    point: point === null ? null : new GeoPoint(asNum(point.lat, 'lat'), asNum(point.lon, 'lon')),
  });
}

/**
 * The place a schedule-style [location] (such as `Kresge Acad 3201`) names, or null when it is online, to be
 * announced, unknown or has no position yet.
 */
export function placeFor(campus: Campus, location: string): Place | null {
  const r = campus.resolve(location);
  if (r.kind !== 'building') return null;
  const building = campus.buildings.get(r.buildingId!)!;
  const spot = r.roomPoint?.point ?? building.centroid;
  return place({
    buildingId: building.id,
    buildingName: building.name,
    label: r.room === null ? building.name : `${building.name} ${r.room}`,
    query: location,
    room: r.room,
    roomKnown: r.roomKnown,
    floor: r.floor,
    point: spot,
  });
}
