import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';

import { Directions } from './planner';

const place = (label: string, lat: number, lon: number) => ({ label, point: new GeoPoint(lat, lon) });
const hilltop = place('Hilltop Apartments', 36.963385, -122.058095);
const baskin = place('Baskin Engineering', 37.000427, -122.063184);
const noon = Date.parse('2027-01-11T12:00:00-08:00');
const minute = 60_000;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function trip(mode: string, from = hilltop, to = baskin) {
  const prefs = new MapPrefs({ directions_mode: mode });
  const d = new Directions(prefs);
  d.open(to);
  d.start(from, noon, true);
  jest.runAllTimers();
  return { d, prefs };
}

describe('by bike', () => {
  const fixAt = ([lon, lat]: readonly [number, number], at: number) => ({ lat, lon, at, accuracy: 5, heading: null });

  test('leads to the rack, and then on foot to the door', () => {
    const { d } = trip('bike');
    const { route, options } = d.state!;
    expect(d.state?.mode).toBe('bike');
    expect(options?.bike?.rack).toBeDefined();
    d.follow(true);
    const ride = route!.steps.filter((step) => step.color);
    d.update(fixAt(ride.at(-1)!.line.at(-1)!, noon + 30 * minute));
    expect(d.state).toMatchObject({ following: true, mode: 'bike' });
    expect(d.state?.arrived).toBeUndefined();
    d.update(fixAt(route!.steps.at(-1)!.line.at(-1)!, noon + 35 * minute));
    expect(d.state?.arrived).toBe(true);
  });

  test('off the line it plans another ride', () => {
    const { d } = trip('bike');
    const before = d.state!.route;
    d.follow(true);
    d.update(fixAt([-122.0505, 36.9655], noon + 2 * minute));
    jest.runAllTimers();
    expect(d.state).toMatchObject({ mode: 'bike', following: true });
    expect(d.state?.route).not.toBe(before);
    expect(d.state?.route?.leave).toBe(noon + 2 * minute);
  });

  test('off the line after the rack it plans a walk, because the bike is locked', () => {
    const far = place('A door', 36.9965, -122.056);
    const { d } = trip('bike', hilltop, far);
    d.follow(true);
    const { line } = d.state!.route!.steps.at(-1)!;
    const [lon, lat] = line[Math.floor(line.length / 2)]!;
    d.update(fixAt([lon, lat], noon + 31 * minute));
    expect(d.state!.route!.steps[d.state!.step!]!.color).toBeUndefined();
    d.update(fixAt([lon + 0.0008, lat + 0.0008], noon + 32 * minute));
    jest.runAllTimers();
    expect(d.state).toMatchObject({ mode: 'walk', following: true });
  });

  test('the notice about racks stays off after the student turns it off', async () => {
    const { d, prefs } = trip('bike', baskin, hilltop);
    expect(d.state?.options?.bike?.rack).toBeUndefined();
    expect(d.warnsNoRack).toBe(true);
    await d.stopNoRackWarning();
    expect(new Directions(prefs).warnsNoRack).toBe(false);
  });
});

describe('a plan that stays open', () => {
  test('is made again after five minutes, with the old one on the screen until then', () => {
    const { d } = trip('walk');
    const before = d.state!.route!;
    d.refresh(noon + 4 * minute);
    jest.runAllTimers();
    expect(d.state?.route).toBe(before);
    d.refresh(noon + 5 * minute);
    expect(d.state).toMatchObject({ route: before, busy: false });
    jest.runAllTimers();
    expect(d.state?.route?.leave).toBe(noon + 5 * minute);
    expect(d.state?.mode).toBe('walk');
  });

  test('drops a bus that has left', () => {
    const { d } = trip('bus');
    const { leave } = d.state!.route!;
    expect(d.stale(leave)).toBe(leave - noon >= 5 * minute);
    expect(d.stale(leave + 1000)).toBe(true);
    d.refresh(leave + minute);
    jest.runAllTimers();
    expect(d.state?.mode).toBe('bus');
    expect(d.state!.route!.leave).toBeGreaterThanOrEqual(leave + minute);
  });

  test('GO for a bus that has left looks for the next one', () => {
    const { d } = trip('bus');
    const { leave } = d.state!.route!;
    expect(d.left(leave)).toBe(false);
    d.refresh(leave + minute);
    d.go(leave + minute);
    expect(d.state?.following).toBeFalsy();
    jest.runAllTimers();
    expect(d.state!.route!.leave).toBeGreaterThanOrEqual(leave + minute);
    expect(d.left(leave + minute)).toBe(false);
    d.go(leave + minute);
    expect(d.state?.following).toBe(true);
  });

  test('a switch to a bus that has left finds the next one', () => {
    const { d } = trip('bus');
    const { leave } = d.state!.route!;
    void d.choose('walk');
    expect(d.left(leave + minute)).toBe(false);
    void d.choose('bus');
    expect(d.left(leave + minute)).toBe(true);
  });

  test('does not change a route that the student follows', () => {
    const { d } = trip('walk');
    d.follow(true);
    expect(d.stale(noon + 60 * minute)).toBe(false);
  });

  test('GO during a new plan keeps the route on the screen', () => {
    const { d } = trip('walk');
    const before = d.state!.route;
    d.refresh(noon + 6 * minute);
    d.follow(true);
    jest.runAllTimers();
    expect(d.state).toMatchObject({ following: true });
    expect(d.state?.route).toBe(before);
  });
});
