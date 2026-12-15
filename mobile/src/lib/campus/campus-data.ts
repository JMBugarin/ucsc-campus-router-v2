import { Building, BuildingJson, Campus, RoomFloor } from './campus';
import { HousingIndex, housingFromJson } from './housing';
import { Term, termsFromJson } from './terms';

type FloorsJson = {
  sources?: Record<string, { name?: string | null; url?: string | null }> | null;
  rooms?: Record<string, { floor: string; where?: string | null; source?: string | null }> | null;
};

const parse = <T>(v: string | T): T => (typeof v === 'string' ? (JSON.parse(v) as T) : v);

/** The campus from the bundled files, given as JSON text or as the parsed objects. */
export function campusFromJson(files: {
  buildings: string | { buildings: BuildingJson[] };
  rooms?: string | { overrides?: Record<string, unknown> | null } | null;
  aliases?: string | Record<string, string[]> | null;
  floors?: string | FloorsJson | null;
}): Campus {
  const list = parse(files.buildings).buildings;
  const overrides = files.rooms == null ? {} : (parse(files.rooms).overrides ?? {});
  const aliases = files.aliases == null ? {} : parse(files.aliases);
  return new Campus(
    list.map((b) => Building.fromJson(b)),
    overrides,
    files.floors == null ? new Map() : floorsFromJson(files.floors),
    new Map(Object.entries(aliases).map(([k, v]) => [k, [...v]])),
  );
}

/** `data/floors.json`: each confirmed floor with the published source it came from. */
export function floorsFromJson(text: string | FloorsJson): Map<string, RoomFloor> {
  const json = parse(text);
  const sources = json.sources ?? {};
  const source = (id: string | null | undefined) =>
    id != null && Object.hasOwn(sources, id) ? sources[id] : undefined;
  return new Map(
    Object.entries(json.rooms ?? {}).map(([key, v]) => [
      key,
      new RoomFloor(v.floor, v.where ?? null, source(v.source)?.name ?? null, source(v.source)?.url ?? null),
    ]),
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
  return termsFromJson(require('../../../assets/data/holidays.json'));
}
