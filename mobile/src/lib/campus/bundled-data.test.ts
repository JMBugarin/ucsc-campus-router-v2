import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../../..');

describe('bundled campus data', () => {
  it.each(['buildings', 'rooms', 'floors', 'housing', 'search_aliases', 'holidays', 'academic_calendar'])(
    '%s.json in the app is the one in data/ (run scripts/sync_app_data.sh)',
    (name) => {
      expect(readFileSync(join(root, 'mobile/assets/data', `${name}.json`), 'utf8')).toBe(
        readFileSync(join(root, 'data', `${name}.json`), 'utf8'),
      );
    },
  );

  it("parking.json is the web map's (run scripts/sync_app_data.sh)", () => {
    expect(readFileSync(join(root, 'mobile/assets/data/parking.json'), 'utf8')).toBe(readFileSync(join(root, 'web/public/data/parking.json'), 'utf8'));
  });

  it("stops.json has the web map's bus stops (run scripts/sync_app_data.sh)", () => {
    const read = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8')) as unknown;
    const { places } = read('web/public/data/places.json') as {
      places: { id: string; aliases: string[]; lat: number; lon: number; stops?: string[] }[];
    };
    const onTheWeb = places.flatMap((p) => (p.stops ? [{ id: p.id, name: p.aliases[0], lat: p.lat, lon: p.lon, stops: p.stops }] : []));
    expect(onTheWeb.length).toBeGreaterThan(0);
    expect(read('mobile/assets/data/stops.json')).toEqual(onTheWeb);
  });

  it("places.json has the web map's places without the rooms (run scripts/sync_app_data.sh)", () => {
    const read = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8')) as unknown;
    const { places } = read('web/public/data/places.json') as { places: Record<string, unknown>[] };
    const fields = ['id', 'name', 'short', 'kind', 'subtitle', 'lat', 'lon', 'aliases', 'source'];
    const onTheWeb = places
      .filter((p) => p.kind !== 'room')
      .map((p) => Object.fromEntries(Object.entries(p).filter(([field]) => fields.includes(field))));
    expect(onTheWeb.length).toBeGreaterThan(0);
    expect(read('mobile/assets/data/places.json')).toEqual(onTheWeb);
  });

  it('the terms cover the next two years of classes', () => {
    const { terms } = JSON.parse(readFileSync(join(root, 'mobile/assets/data/holidays.json'), 'utf8')) as {
      terms: { end: string }[];
    };
    expect(terms.at(-1)!.end > '2027-06-01').toBe(true);
  });
});
