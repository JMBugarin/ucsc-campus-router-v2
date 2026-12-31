import { MapPrefs } from '@/lib/storage/prefs';
import { GeoPoint } from '@/lib/campus/geo';
import { Directions, loadPlanner } from './planner';

const oakes = { name: 'Oakes College', lat: 36.990054, lon: -122.062971 };
const crown = { name: 'Crown College', lat: 37.000273, lon: -122.054696 };
const noon = Date.parse('2027-01-11T12:00:00-08:00');

test('plans Oakes to Crown on the bundled network', () => {
  const plan = loadPlanner();
  for (const run of ['cold', 'warm']) {
    const start = performance.now();
    const work = plan(oakes, crown, noon);
    let longest = 0;
    while (true) {
      const before = performance.now();
      const answer = work.next();
      longest = Math.max(longest, performance.now() - before);
      if (answer.done) {
        const { walk, bus } = answer.value;
        console.info(run, performance.now() - start, longest, walk?.arrive, bus?.arrive);
        expect(walk?.steps.length).toBeGreaterThan(0);
        expect(bus?.steps.some(step => step.color)).toBe(true);
        break;
      }
    }
  }
});

test.each(['2027-01-11T03:00:00-08:00', '2027-01-12T04:00:00-08:00'])('shows the next useful bus overnight at %s', (iso) => {
  const at = Date.parse(iso);
  const work = loadPlanner()(oakes, crown, at);
  let result = work.next();
  while (!result.done) result = work.next();
  expect(result.value.walk).toBeDefined();
  expect(result.value.bus).toBeUndefined();
  expect(result.value.nextBus).toBeGreaterThan(at);
});

test('follows the line, replans off it and ends at the door', () => {
  jest.useFakeTimers();
  try {
    const d = new Directions(new MapPrefs());
    const to = { label: crown.name, point: new GeoPoint(crown.lat, crown.lon) };
    d.open(to);
    d.start({ label: 'My location', point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    jest.runAllTimers();
    d.follow(true);
    const fix = { ...oakes, at: noon, accuracy: 5, heading: null };
    d.update(fix);
    expect(d.state?.step).toBe(0);
    const second = d.state!.route!.steps[1]!;
    const [lon, lat] = second.line[Math.floor(second.line.length / 2)]!;
    d.update({ ...fix, lat, lon, at: noon + 1000 });
    expect(d.state?.step).toBeGreaterThan(0);
    d.update({ ...fix, lat: 37.000381, lon: -122.063202, at: noon + 2000 });
    expect(d.state?.busy).toBe(true);
    jest.runAllTimers();
    expect(d.state?.route?.leave).toBe(noon + 2000);
    d.update({ ...fix, ...crown, at: noon + 3000 });
    expect(d.state?.arrived).toBe(true);
    expect(d.state?.following).toBeFalsy();
    expect(d.state?.route).toBeUndefined();
  } finally {
    jest.useRealTimers();
  }
});

describe('following a bus trip', () => {
  const place = ({ name, lat, lon }: typeof oakes) => ({ label: name, point: new GeoPoint(lat, lon) });
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function ride() {
    const d = new Directions(new MapPrefs({ directions_mode: 'bus' }));
    d.open(place(crown));
    d.start(place(oakes), noon, true);
    jest.runAllTimers();
    d.follow(true);
    const { steps } = d.state!.route!;
    const at = steps.findIndex((step) => step.color);
    const { line, departs } = steps[at]!;
    const go = ([lon, lat]: readonly [number, number], seconds: number, north = 0, accuracy = 5) =>
      d.update({ lat: lat + north / 111_195, lon, accuracy, heading: null, at: departs! + seconds * 1000 });
    return { d, at, line, go };
  }
  /** The point of the line that is the furthest west, with nothing of the trip beyond it. */
  const west = (line: readonly [number, number][]) => line.reduce((a, b) => (a[0] < b[0] ? a : b));
  const beyond = ([lon, lat]: readonly [number, number], metres: number): [number, number] =>
    [lon - metres / (111_195 * Math.cos((lat * Math.PI) / 180)), lat];

  test('does not call the walk to the stop a ride before the bus comes', () => {
    const { d, at, line, go } = ride();
    go(line[Math.floor(line.length / 2)]!, -300);
    expect(d.state?.step ?? 0).toBeLessThan(at);
  });

  test('keeps the ride until the bus is 150 m off for 20 seconds', () => {
    const { d, at, line, go } = ride();
    go(line[Math.floor(line.length / 2)]!, 60);
    expect(d.state?.step).toBe(at);
    const { route } = d.state!;
    go(beyond(west(line), 100), 90);
    go(beyond(west(line), 100), 190);
    expect(d.state).toMatchObject({ route, step: at });
    expect(d.state?.busy).toBeFalsy();
    go(beyond(west(line), 200), 200);
    go(beyond(west(line), 200), 219);
    go(beyond(west(line), 100), 220);
    go(beyond(west(line), 200), 221);
    go(beyond(west(line), 200), 240);
    expect(d.state?.busy).toBeFalsy();
    expect(d.state?.route).toBe(route);
    go(beyond(west(line), 200), 241);
    expect(d.state?.busy).toBe(true);
  });

  test.each([250, 370])('replans after leaving the ride near a later walk at +%i seconds', (seconds) => {
    const { d, at, go } = ride();
    go([-122.06358, 36.99671], 60);
    go([-122.056116, 37.000545], seconds);
    expect(d.state?.step).toBe(at);
    expect(d.state?.busy).toBeFalsy();
    go([-122.055856, 37.000501], seconds + 21);
    expect(d.state?.busy).toBe(true);
  });

  test('keeps a late bus on its line and replans if the rider stays on past the stop', () => {
    const { d, at, line, go } = ride();
    go([-122.06358, 36.99671], 400);
    expect(d.state?.step).toBe(at);
    go(line.at(-1)!, 500);
    expect(d.state?.atStop).toBe(true);
    go([-122.056116, 37.000545], 530);
    go([-122.055856, 37.000501], 551);
    expect(d.state?.busy).toBe(true);
  });

  test('replans after getting off at Science Hill one stop early and walking north', () => {
    const { d, at, go } = ride();
    go([-122.062172, 36.999855], 260);
    expect(d.state?.step).toBe(at);
    go([-122.062172, 37.0016], 390);
    expect(d.state?.busy).toBeFalsy();
    go([-122.062172, 37.0019], 411);
    expect(d.state?.busy).toBe(true);
  });

  test('one position near the walk after the ride does not end the ride', () => {
    for (const [lat, lon] of [[37.001356, -122.058311], [37.000256, -122.058311]] as const) {
      const { d, at, go } = ride();
      go([-122.06358, 36.99671], 60);
      expect(d.state?.step).toBe(at);
      const { route } = d.state!;
      go([lon, lat], 100);
      expect(d.state).toMatchObject({ route, step: at });
      expect(d.state?.busy).toBeFalsy();
    }
  });

  test('the walk after the ride begins at its stop, or for a phone that slept there once the bus is due', () => {
    const { d, at, line, go } = ride();
    go(line[Math.floor(line.length / 2)]!, 60);
    const { steps } = d.state!.route!;
    const walk = steps[at + 1]!.line;
    const [lon, lat] = walk[Math.floor(walk.length / 2)]!;
    go([lon, lat], 90);
    expect(d.state?.step).toBe(at);
    go([lon, lat], (steps[at]!.arrives! - steps[at]!.departs!) / 1000 + 5);
    expect(d.state?.step).toBeGreaterThan(at);
    expect(d.state?.busy).toBeFalsy();

    const second = ride();
    second.go(line.at(-1)!, 80);
    second.go([lon, lat], 82);
    expect(second.d.state?.step).toBeGreaterThan(at);
  });

  test('does not end while the bus passes the door', () => {
    const { d, line, go } = ride();
    const middle = line[Math.floor(line.length / 2)]!;
    go(middle, 60);
    const before = d.state!;
    Object.assign(before.to, { point: new GeoPoint(middle[1], middle[0]) });
    go(middle, 62);
    expect(d.state?.arrived).toBeFalsy();
    Object.assign(before.to, { point: new GeoPoint(line.at(-1)![1], line.at(-1)![0]) });
    go(line.at(-1)!, 300);
    expect(d.state?.arrived).toBe(true);
  });

  test('a rough position changes nothing but says so', () => {
    const { d, line, go } = ride();
    go(line[0]!, 60);
    const { route, position } = d.state!;
    go(beyond(west(line), 900), 62, 0, 900);
    expect(d.state).toMatchObject({ route, position, rough: true });
    expect(d.state?.busy).toBeFalsy();
    go(line[0]!, 64);
    expect(d.state?.rough).toBe(false);
  });
});

test('a tap during a new plan keeps the old route, and Stop always ends the following', async () => {
  jest.useFakeTimers();
  try {
    const d = new Directions(new MapPrefs());
    d.open({ label: crown.name, point: new GeoPoint(crown.lat, crown.lon) });
    d.start({ label: oakes.name, point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    jest.runAllTimers();
    d.follow(true);
    const old = d.state!.route;
    d.update({ lat: 37.000381, lon: -122.063202, accuracy: 5, heading: null, at: noon + 1000 });
    expect(d.state?.busy).toBe(true);
    await d.choose('bus');
    expect(d.state).toMatchObject({ route: old, mode: 'bus', following: true });
    d.follow(false);
    expect(d.state?.following).toBe(false);
    jest.runAllTimers();
    expect(d.state).toMatchObject({ following: false, mode: 'bus', route: d.state?.options?.bus });

    d.start({ label: oakes.name, point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    d.follow(true);
    expect(d.state?.following).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

test('a position from before the last one changes nothing', () => {
  jest.useFakeTimers();
  try {
    const d = new Directions(new MapPrefs());
    d.open({ label: crown.name, point: new GeoPoint(crown.lat, crown.lon) });
    d.start({ label: oakes.name, point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    jest.runAllTimers();
    d.follow(true);
    d.update({ ...oakes, accuracy: 5, heading: null, at: noon + 5000 });
    const before = d.state;
    d.update({ ...crown, accuracy: 5, heading: null, at: noon + 4000 });
    expect(d.state).toBe(before);
  } finally {
    jest.useRealTimers();
  }
});

test('a new plan begins at its first step, whatever step came in while it was made', () => {
  jest.useFakeTimers();
  try {
    const d = new Directions(new MapPrefs());
    d.open({ label: crown.name, point: new GeoPoint(crown.lat, crown.lon) });
    d.start({ label: oakes.name, point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    jest.runAllTimers();
    d.follow(true);
    const old = d.state!.route!;
    d.update({ lat: 37.000381, lon: -122.063202, accuracy: 5, heading: null, at: noon + 1000 });
    expect(d.state?.busy).toBe(true);
    const [lon, lat] = old.steps.at(-1)!.line.at(-2)!;
    d.update({ lat: lat - 0.0004, lon, accuracy: 5, heading: null, at: noon + 2000 });
    expect(d.state?.step).toBeGreaterThan(0);
    jest.runAllTimers();
    expect(d.state?.route).not.toBe(old);
    expect(d.state?.step).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test.each(['rough', 'rough first', 'stationary'])('rejects delayed arrival after a %s fix', (kind) => {
  jest.useFakeTimers();
  try {
    const d = new Directions(new MapPrefs({ directions_mode: 'walk' }));
    d.open({ label: crown.name, point: new GeoPoint(crown.lat, crown.lon) });
    d.start({ label: oakes.name, point: new GeoPoint(oakes.lat, oakes.lon) }, noon, true);
    jest.runAllTimers();
    d.follow(true);
    const near = { lat: 36.99998, lon: crown.lon, accuracy: 5, heading: null };
    const stationary = kind === 'stationary';
    if (kind !== 'rough first') d.update({ ...near, at: noon + (stationary ? 11_200 : 1000) });
    d.update({ ...near, at: noon + 12_000, accuracy: stationary ? 5 : 120 });
    const before = d.state;
    const door = { ...near, lat: 37.0001 };
    d.update({ ...door, at: noon + (stationary ? 11_500 : 9000) });
    expect(d.state).toBe(before);
    expect(d.state?.rough).toBe(!stationary);
    d.update({ ...door, at: noon + 12_000 });
    expect(d.state?.arrived).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
