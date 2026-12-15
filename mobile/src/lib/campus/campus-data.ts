import { asList, asMap, asMapOrNull, asString, asStringOrNull, jsonDecode, type JsonMap } from '../dart/json';

import { Building, Campus, RoomFloor } from './campus';
import { HousingIndex, housingFromJson } from './housing';
import { Term, termsFromJson } from './terms';

/** JSON text, or what was decoded from it (a `require`d file). */
type Json = string | object;

const parse = (v: Json): unknown => (typeof v === 'string' ? jsonDecode(v) : v);

/** The campus from the bundled files. Throws a TypeError for a mistyped file, as the Dart casts do. */
export function campusFromJson(files: { buildings: Json; rooms?: Json | null; aliases?: Json | null; floors?: Json | null }): Campus {
  const list = asList(asMap(parse(files.buildings), 'buildings').buildings, 'buildings');
  const overrides = files.rooms == null ? {} : (asMapOrNull(asMap(parse(files.rooms), 'rooms').overrides, 'overrides') ?? {});
  const aliases =
    files.aliases == null
      ? new Map<string, string[]>()
      : new Map(
          Object.entries(asMap(parse(files.aliases), 'aliases')).map(([k, v]) => [k, asList(v, k).map((a) => asString(a, k))]),
        );
  return new Campus(
    list.map((b) => Building.fromJson(asMap(b, 'buildings'))),
    overrides,
    files.floors == null ? new Map() : floorsFromJson(files.floors),
    aliases,
  );
}

/** `data/floors.json`: each confirmed floor with the published source it came from. */
export function floorsFromJson(text: Json): Map<string, RoomFloor> {
  const json = asMap(parse(text), 'floors');
  const sources = asMapOrNull(json.sources, 'sources') ?? {};
  const source = (id: unknown): JsonMap | null =>
    asMapOrNull(typeof id === 'string' && Object.hasOwn(sources, id) ? sources[id] : null, 'sources');
  return new Map(
    Object.entries(asMapOrNull(json.rooms, 'rooms') ?? {}).map(([key, v]) => {
      const room = asMap(v, key);
      return [
        key,
        new RoomFloor(
          asString(room.floor, 'floor'),
          asStringOrNull(room.where, 'where'),
          asStringOrNull(source(room.source)?.name, 'name'),
          asStringOrNull(source(room.source)?.url, 'url'),
        ),
      ];
    }),
  );
}

/** The campus data bundled with the app (`assets/data`). Nothing is fetched at run time. */
export function bundledCampus(): Campus {
  return campusFromJson({
    buildings: require('../../../assets/data/buildings.json'),
    rooms: require('../../../assets/data/rooms.json'),
    aliases: require('../../../assets/data/search_aliases.json'),
    floors: require('../../../assets/data/floors.json'),
  });
}

/** Every residence hall and apartment building (`assets/data/housing.json`), for finding and walking home. */
export function bundledHousing(): HousingIndex {
  return new HousingIndex(housingFromJson(require('../../../assets/data/housing.json')));
}

export function bundledTerms(): Term[] {
  return termsFromJson(asMap(require('../../../assets/data/holidays.json'), 'holidays'));
}
