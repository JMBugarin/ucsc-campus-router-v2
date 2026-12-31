import type { AppServices } from '@/app-services';
import type { IconName } from '@/components/icon';
import { lotOf } from '@/features/parking/parking-lots';
import { isRoom, place, placeFor, placeFromHousing, placeFromStop, type Place } from '@/features/search/place';
import { GeoPoint } from '@/lib/campus/geo';
import { NameIndex } from '@/lib/campus/housing';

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

type Data = Pick<AppServices, 'campus' | 'housing' | 'busStops'>;

const kindNames: Record<Category, string> = {
  academic: 'Academic building',
  college: 'College',
  library: 'Library',
  dining: 'Dining',
  landmark: 'Landmark',
  transit: 'Transit stop',
  parking: 'Parking',
  room: 'Classroom',
  housing: 'Housing',
};

/** What [p] is, in the words of the web app. */
export function kindLine(p: Place): string {
  if (p.isHousing) return p.subtitle ?? kindNames.housing;
  if (isRoom(p) && p.roomKnown !== true) return 'Room';
  return [kindNames[kindOf(p)], p.subtitle].filter((part) => part !== null).join(' · ');
}

export const kindIcon = (kind: Category): IconName => (kind === 'room' ? 'door' : kind === 'housing' ? 'home' : kind);

/** More about [p] on its page: its other names, and who drew it. A room has neither. */
export const campusPlaceOf = (p: Place): CampusPlace | null => (isRoom(p) ? null : (byId.get(p.buildingId) ?? null));

/** The place behind a marker. A building, a home or a bus stop is the one that search finds. */
export function placeFromMarker(s: Data, id: string): Place | null {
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

const placesOf = (s: Data, ids: readonly string[]) => ids.flatMap((id) => placeFromMarker(s, id) ?? []);

/** The places behind a category chip. */
export const placesIn = (s: Data, category: Category) => placesOf(s, campusPlaces.filter((p) => p.kind === category).map((p) => p.id));

/** The popular places of the web app. */
export const popularPlaces = (s: Data) =>
  placesOf(s, ['mchenry-library', 'quarry-plaza', 'science-hill', 'baskin-engineering', 'science-engineering-library', 'kresge-college']);

const onlyOnTheMap: readonly Category[] = ['college', 'library', 'dining', 'landmark', 'parking'];
/** The search drops a letter with an accent, so a café would answer to "caf" only. Nobody types the apostrophe of Owl’s Nest. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '');
const mapNames = new NameIndex(
  campusPlaces
    .filter((p) => onlyOnTheMap.includes(p.kind))
    .map(({ id, name, aliases, subtitle, kind }) => ({ id, name: plain(name), aliases: [...aliases, subtitle ?? '', kindNames[kind]].map(plain) })),
);

/** The places that the app knows only from the map, such as cafés, best match first. The lots are last: many have a college's name. */
export const searchMapPlaces = (s: Data, query: string) =>
  placesOf(
    s,
    mapNames
      .search(plain(query), 12)
      .map(([p]) => p.id)
      .filter((id) => !s.campus().buildings.has(id))
      .sort((a, b) => Number(lotOf(a) !== null) - Number(lotOf(b) !== null)),
  );
