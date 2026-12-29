import type { AppServices } from '@/app-services';
import { isRoom, place, placeFor, placeFromHousing, placeFromStop, type Place } from '@/features/search/place';
import { GeoPoint } from '@/lib/campus/geo';

import type { Category } from '../../../../web/src/design/tokens';

/** A place with a marker on the map (`assets/data/places.json`, from the web map). */
export type CampusPlace = {
  readonly id: string;
  readonly name: string;
  readonly short?: string;
  readonly kind: Category;
  readonly subtitle?: string;
  readonly lat: number;
  readonly lon: number;
  readonly aliases: readonly string[];
  readonly source: string;
};

export const campusPlaces: readonly CampusPlace[] = require('../../../assets/data/places.json');
const byId = new Map(campusPlaces.map((p) => [p.id, p]));

export const kindOf = (p: Place): Category => (isRoom(p) ? 'room' : (byId.get(p.buildingId)?.kind ?? 'academic'));

/** The place behind a marker. A building, a home or a bus stop is the one that search finds. */
export function placeFromMarker(s: Pick<AppServices, 'campus' | 'housing' | 'busStops'>, id: string): Place | null {
  const building = s.campus().buildings.get(id);
  if (building !== undefined) return placeFor(s.campus(), building.name);
  const home = s.housing().byId(id);
  if (home !== null) return placeFromHousing(home);
  const stop = s.busStops?.().byId(id);
  if (stop) return placeFromStop(stop);
  const p = byId.get(id);
  if (p === undefined) return null;
  return place({
    buildingId: p.id,
    buildingName: p.name,
    label: p.name,
    query: p.name,
    point: new GeoPoint(p.lat, p.lon),
    subtitle: p.subtitle ?? null,
  });
}
