import { layersOf, mapCredits, mapStyles, parkingClusters } from './map-style';

/** The hosts of the addresses in the style. The links inside its credits don't count: the map does not open them. */
const hosts = (json: unknown) => [...new Set([...JSON.stringify(json).matchAll(/(?<!\\)"https?:\/\/([^/"]+)/g)].map((m) => m[1]))].sort();

describe('map style', () => {
  it.each(['light', 'dark'] as const)('%s asks only the hosts of the web map, over https and with no key', (theme) => {
    expect(hosts(mapStyles[theme])).toEqual(['s3.amazonaws.com', 'tiles.openfreemap.org']);
    expect(JSON.stringify(mapStyles[theme])).not.toMatch(/http:|key=|token=/);
  });

  it('has a land color, terrain and text for each theme', () => {
    const background = (theme: 'light' | 'dark') => mapStyles[theme].layers.find((l) => l.type === 'background')?.paint?.['background-color'];
    expect([background('light'), background('dark')]).toEqual(['#eef0e8', '#17202a']);
    expect(mapStyles.dark.layers.map((l) => l.type)).toEqual(expect.arrayContaining(['hillshade', 'fill', 'line', 'symbol']));
  });

  it("takes the web map's own layers for places, parking, classes and the chosen place", () => {
    const ids = (source: string) => layersOf('dark', source).map((l) => l.id);
    expect(ids('parking')).toEqual(['parking-cluster', 'parking-cluster-count', 'parking-pin']);
    expect(ids('places')).toEqual(['place-pin', 'place-pin-minor', 'place-pin-housing']);
    expect(ids('classes')).toEqual(['class-pin', 'class-label']);
    expect(ids('selected')).toEqual(['selected-ring', 'selected-pin']);
    expect(parkingClusters).toEqual({ cluster: true, clusterRadius: 44, clusterMaxZoom: 16 });
  });

  it('gives the padding of an icon as a list, because a number closes the app on Android', () => {
    const paddings = ['parking', 'places'].flatMap((source) =>
      layersOf('light', source).flatMap((l) => (l.type === 'symbol' && l.layout?.['icon-padding'] !== undefined ? [l.layout['icon-padding']] : [])),
    );
    expect(paddings).toEqual([[3], [4], [4], [2]]);
  });

  it('credits the tiles, the map data and the terrain', () => {
    expect(mapCredits).toEqual([
      { label: 'OpenFreeMap', url: 'https://openfreemap.org' },
      { label: '© OpenMapTiles', url: 'https://openmaptiles.org/' },
      { label: 'data from OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
      { label: 'Terrain: Mapzen/AWS Terrain Tiles', url: 'https://registry.opendata.aws/terrain-tiles/' },
    ]);
  });
});
