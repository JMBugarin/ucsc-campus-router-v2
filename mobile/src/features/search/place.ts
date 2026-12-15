import { Campus, SearchHit } from '@/lib/campus/campus';
import { GeoPoint } from '@/lib/campus/geo';
import { Housing, housingSubtitle } from '@/lib/campus/housing';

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
  /** Shown under the name in search results and on the place card. */
  readonly subtitle: string | null;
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

export type PlaceJson = {
  building_id: string;
  building_name: string;
  label: string;
  query: string;
  room?: string | null;
  room_known?: boolean | null;
  floor?: string | null;
  point?: { lat: number; lon: number } | null;
};

export function placeFromJson(json: PlaceJson): Place {
  const point = json.point ?? null;
  return place({
    buildingId: json.building_id,
    buildingName: json.building_name,
    label: json.label,
    query: json.query,
    room: json.room ?? null,
    roomKnown: json.room_known ?? null,
    floor: json.floor ?? null,
    point: point === null ? null : new GeoPoint(point.lat, point.lon),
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
