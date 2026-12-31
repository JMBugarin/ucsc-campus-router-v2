import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';
import { Directions, initialMode } from './planner';

test('manual choice survives restart and temporary exceptions', async () => {
  const prefs = new MapPrefs();
  const to = { label: 'Library', point: new GeoPoint(36.99572, -122.058931) };
  const first = new Directions(prefs);
  first.open(to);
  await first.choose('bus');
  const next = new Directions(prefs);
  next.open(to);
  const walk = { leave: 0, arrive: 300000, steps: [] };
  const bus = { ...walk, arrive: 180000 };
  expect(next.state?.mode).toBe('bus');
  expect(initialMode('bus', { walk, bus })).toBe('bus');
  expect(initialMode('bus', { walk: { ...walk, arrive: 299999 }, bus })).toBe('walk');
  expect(initialMode('bus', { walk })).toBe('walk');
  next.open(to);
  expect(next.state?.mode).toBe('bus');
  await next.choose('walk');
  first.open(to);
  expect(first.state?.mode).toBe('walk');
});

describe('a tap', () => {
  const kresge = { label: 'Kresge', point: new GeoPoint(36.9995, -122.0645) };
  const oakes = { label: 'Oakes', point: new GeoPoint(36.990054, -122.062971) };
  const porter = { label: 'Porter', point: new GeoPoint(36.9942, -122.0653) };
  const noon = Date.parse('2027-01-11T12:00:00-08:00');
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const planned = (mode: 'walk' | 'bus', to = kresge) => {
    const d = new Directions(new MapPrefs({ directions_mode: mode }));
    d.open(to);
    d.start(oakes, noon);
    return d;
  };

  test('during planning keeps its way', async () => {
    const d = planned('walk');
    await d.choose('bus');
    jest.runAllTimers();
    expect([d.state?.mode, d.state?.route]).toEqual(['bus', d.state?.options?.bus]);
    expect(d.state?.route).toBeDefined();
  });

  test('stays for another start, and until directions close', async () => {
    const d = planned('walk');
    jest.runAllTimers();
    await d.choose('bus');
    d.changeStart();
    expect(d.state).toMatchObject({ mode: 'bus', choosing: true });
    d.start(porter, noon);
    jest.runAllTimers();
    expect(d.state?.mode).toBe(d.state?.options?.bus ? 'bus' : 'walk');
    d.open(kresge);
    expect(d.state?.picked).toBeUndefined();
  });

  const crown = { label: 'Crown', point: new GeoPoint(36.999008, -122.055176) };
  const bookstore = { label: 'Bookstore', point: new GeoPoint(36.99708, -122.055236) };

  test('on Bus stays for a walk under 5 minutes, also with a new plan on the way', async () => {
    const d = new Directions(new MapPrefs({ directions_mode: 'bus' }));
    d.open(bookstore);
    d.start(crown, noon, true);
    jest.runAllTimers();
    expect(d.state?.mode).toBe('walk');
    await d.choose('bus');
    for (const reroute of [undefined, { lat: crown.point.lat, lon: crown.point.lon, accuracy: 5, heading: null, at: noon }]) {
      d.start(crown, noon, true, reroute);
      jest.runAllTimers();
      expect(d.state).toMatchObject({ mode: 'bus', route: d.state?.options?.bus });
      expect(d.state?.route).toBeDefined();
    }
  });

  test('is not needed to keep the way of a route that is followed', () => {
    const d = planned('bus', bookstore);
    jest.runAllTimers();
    expect(d.state?.mode).toBe('bus');
    d.start(crown, noon, true, { lat: crown.point.lat, lon: crown.point.lon, accuracy: 5, heading: null, at: noon });
    jest.runAllTimers();
    expect(d.state?.mode).toBe('bus');
  });

  test('that is not possible shows Walk and stays saved', async () => {
    const prefs = new MapPrefs();
    const d = new Directions(prefs);
    d.open(kresge);
    d.start(oakes, Date.parse('2027-01-11T03:00:00-08:00'));
    await d.choose('bus');
    jest.runAllTimers();
    expect(d.state).toMatchObject({ mode: 'walk', route: d.state?.options?.walk });
    expect(prefs.getString('directions_mode')).toBe('bus');
  });
});
