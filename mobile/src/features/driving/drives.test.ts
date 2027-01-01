import { Directions } from '@/features/directions/planner';
import { lots } from '@/features/parking/parking-lots';
import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';

import traffic from '../../../../web/public/data/traffic.json';
import { canPark, parkingAt } from '../../../../web/src/data/parking';
import { drivesWith, finish } from './drives';
import { LiveTraffic } from './live-traffic';
import { roadFile } from './road-files';

jest.mock('./road-files', () => jest.requireActual<typeof import('@/test/roads')>('@/test/roads').roadFiles());

const at = (label: string, lat: number, lon: number) => ({ label, point: new GeoPoint(lat, lon) });
const science = at('Science & Engineering Library', 36.99904, -122.06076);
const crown = at('Crown College', 37.000273, -122.054696);
const crownDoor = at('Crown', 36.999008, -122.055176);
const bookstore = at('Bookstore', 36.99708, -122.055236);
const eastside = at('Morrissey', 36.98146, -122.01155);
const sanJose = at('San Jose', 37.33519, -121.88107);
const reno = at('Reno', 39.5296, -119.8138);
const noon = Date.parse('2027-01-11T12:00:00-08:00');

let permit: string | null = null;
const planDrive = drivesWith({ lots: () => lots, parkingAt, canPark }, () => permit);
beforeEach(() => {
  permit = null;
  jest.useFakeTimers();
  jest.mocked(roadFile).mockClear();
});
afterEach(() => jest.useRealTimers());

const directions = (saved?: string) => {
  const prefs = new MapPrefs(saved ? { directions_mode: saved } : {});
  return { prefs, d: new Directions(prefs, planDrive) };
};
const done = () => jest.runAllTimersAsync();

test('the roads do not load for somebody who walks', async () => {
  const { d } = directions();
  d.open(science);
  d.start(eastside, noon);
  await done();
  expect(d.state).toMatchObject({ mode: 'walk', busy: false });
  expect(d.state?.options?.drives).toBeUndefined();
  expect(roadFile).not.toHaveBeenCalled();
});

test('a tap on Drive plans the drive, the time to park and the walk, and is remembered', async () => {
  const { d, prefs } = directions();
  d.open(science);
  d.start(eastside, noon, true);
  await done();
  const { walk } = d.state!.options!;
  await d.choose('drive', noon + 60_000);
  expect(d.state).toMatchObject({ mode: 'drive', busy: true, route: undefined });
  await done();
  const { route, options, live, busy } = d.state!;
  expect([route, live, busy, options!.walk]).toEqual([options!.drive, true, false, walk]);
  const { leave, parked, arrive, walkSeconds, steps, drive } = options!.drive!;
  expect(leave).toBe(noon + 60_000);
  expect(parked - leave).toBeGreaterThan(5 * 60_000);
  expect(arrive).toBe(parked + 4 * 60_000 + Math.round(walkSeconds * 1000));
  expect(steps.slice(0, drive.length).every((s) => s.color)).toBe(true);
  expect(steps.slice(drive.length).some((s) => s.color)).toBe(false);
  expect(steps.length).toBeGreaterThan(drive.length);
  expect(prefs.getString('directions_mode')).toBe('drive');
});

test('a saved Drive comes first, but not for a place next door', async () => {
  const { d } = directions('drive');
  d.open(science);
  d.start(eastside, noon);
  await done();
  expect(d.state).toMatchObject({ mode: 'drive', busy: false });
  jest.mocked(roadFile).mockClear();
  d.open(bookstore);
  d.start(crownDoor, noon);
  await done();
  expect(d.state).toMatchObject({ mode: 'walk', busy: false });
  expect(d.state?.options?.drives).toBeUndefined();
});

test('a start over the hill has only a drive', async () => {
  const { d } = directions();
  d.open(science);
  d.start(sanJose, noon);
  await done();
  expect(d.state?.options?.walk).toBeUndefined();
  expect(d.state?.mode).toBe('drive');
  const { drive } = d.state!.options!;
  expect(drive!.metres).toBeGreaterThan(45_000);
  expect(drive!.drive.some((s) => s.road.includes('Highway 17'))).toBe(true);
});

test('a start outside the roads names a lot', async () => {
  const { d } = directions('drive');
  d.open(science);
  d.start(reno, noon);
  await done();
  expect(d.state?.options?.drives).toMatchObject({ kind: 'outside', lot: { name: expect.any(String) } });
  expect(d.state?.route).toBeUndefined();
});

test('the class end and the permit decide what a lot costs', async () => {
  const { d } = directions('drive');
  d.open({ ...science, until: noon + 90 * 60_000 });
  d.start(eastside, noon);
  await done();
  const plan = d.state!.options!.drives!;
  if (plan.kind !== 'ready') throw new Error(plan.kind);
  expect(plan.routes[0]!.parking.kind).toBe('pay');
  permit = 'A';
  d.start(eastside, noon);
  await done();
  const mine = d.state!.options!.drives!;
  if (mine.kind !== 'ready') throw new Error(mine.kind);
  expect(mine.routes.some((r) => r.parking.label === 'Your permit works here')).toBe(true);
  const other = mine.routes[1]!;
  d.chooseLot(other);
  expect(d.state).toMatchObject({ route: other, options: { drive: other } });
});

test('roads that do not load leave Walk, and a tap on Drive tries again', async () => {
  const fresh = drivesWith({ lots: () => lots, parkingAt, canPark }, () => null);
  const d = new Directions(new MapPrefs({ directions_mode: 'drive' }), fresh);
  jest.mocked(roadFile).mockRejectedValueOnce(new Error('no space'));
  d.open(science);
  d.start(eastside, noon);
  await done();
  expect(d.state).toMatchObject({ mode: 'walk', busy: false, driveFailed: true });
  await d.choose('drive', noon);
  await done();
  expect(d.state).toMatchObject({ mode: 'drive', busy: false, driveFailed: false });
  expect(d.state?.route).toBeDefined();
});

test('closing while the roads load ends the plan', async () => {
  const fresh = drivesWith({ lots: () => lots, parkingAt, canPark }, () => null);
  const d = new Directions(new MapPrefs({ directions_mode: 'drive' }), fresh);
  let load = (_: ArrayBuffer) => {};
  jest.mocked(roadFile).mockReturnValueOnce(new Promise((resolve) => (load = resolve)));
  d.open(science);
  d.start(eastside, noon);
  await done();
  expect(d.state?.busy).toBe(true);
  d.open(crown);
  load(new ArrayBuffer(8));
  await done();
  expect(d.state).toEqual({ to: crown, mode: 'drive' });
});

test('a new plan ends the one before', async () => {
  const request = { from: { name: '', lat: eastside.point.lat, lon: eastside.point.lon }, to: { name: '', lat: science.point.lat, lon: science.point.lon }, leave: noon };
  jest.useRealTimers();
  const first = finish(planDrive(request), () => true);
  const second = finish(planDrive(request), () => true);
  await expect(first).rejects.toThrow('A new plan began');
  await expect(second).resolves.toMatchObject({ kind: 'ready' });
});

test('the walk from the car keeps the saved Drive', async () => {
  const { d, prefs } = directions('drive');
  d.open(science);
  const car = { lat: 36.9995, lon: -122.0645, accuracy: 5, heading: null, at: noon };
  d.walkOn(science, car);
  await done();
  expect(d.state).toMatchObject({ mode: 'walk', following: true, live: true, busy: false, from: { label: 'My location' } });
  expect(d.state?.route).toBe(d.state?.options?.walk);
  expect(prefs.getString('directions_mode')).toBe('drive');
});

test('Highway 1 from Watsonville takes longer in the morning rush', async () => {
  const minutes = async (leave: string) => {
    const { d } = directions('drive');
    d.open(science);
    d.start(at('Watsonville', 36.9102, -121.7569), Date.parse(leave));
    await done();
    const { leave: from, parked } = d.state!.options!.drive!;
    return (parked - from) / 60_000;
  };
  expect(await minutes('2027-01-14T08:00:00-08:00')).toBeGreaterThan((await minutes('2027-01-14T12:00:00-08:00')) + 4);
});

describe('Drive on the way on foot', () => {
  const walking = async () => {
    const { d } = directions();
    d.open(science);
    d.start(eastside, noon, true);
    await done();
    await d.choose('drive', noon);
    await done();
    await d.choose('walk', noon);
    d.follow(true);
    return d;
  };
  const near = ({ route }: NonNullable<Directions['state']>, index: number) => {
    const [lon, lat] = route!.steps[0]!.line[index]!;
    return { lat, lon, accuracy: 5, heading: null };
  };

  test('ends the following, and plans from the last position', async () => {
    const d = await walking();
    const old = d.state!.options!.drive;
    const fix = { ...near(d.state!, 2), at: noon + 60_000 };
    d.update(fix);
    expect(d.state).toMatchObject({ following: true, mode: 'walk' });
    await d.choose('drive', noon + 61_000);
    expect(d.state).toMatchObject({ following: false, busy: true, from: { label: 'My location', point: { lat: fix.lat, lon: fix.lon } } });
    await done();
    expect(d.state).toMatchObject({ following: false, busy: false, mode: 'drive', live: true });
    expect(d.state!.route).not.toBe(old);
    expect(d.state!.options!.drive!.leave).toBe(noon + 61_000);
    await d.choose('walk', noon + 61_000);
    expect(d.state!.route!.leave).toBe(noon + 61_000);
  });

  test('without a position it shows the drive that is there', async () => {
    const d = await walking();
    await d.choose('drive', noon);
    expect(d.state).toMatchObject({ following: false, busy: false, route: d.state!.options!.drive });
  });

  describe.each(['one position', 'two positions', 'after Stop'])('while replanning with %s', (scenario) => {
    test.each([{ speed: 5, heading: 90 }, { speed: 4, heading: null }])('uses the start at $speed m/s', async ({ speed, heading }) => {
      const plan = jest.fn(planDrive);
      const d = new Directions(new MapPrefs({}), plan);
      d.open(science);
      d.start(eastside, noon, true);
      await done();
      d.follow(true);
      const first = { lat: 36.9871, lon: -122.0246, accuracy: 7, heading: 90, speed, at: noon + 1000 };
      d.update(first);
      expect(d.state).toMatchObject({ busy: true, following: true });
      const second = { ...first, lat: 36.9872, accuracy: 6, at: noon + 1900 };
      if (scenario !== 'one position') {
        d.update(second);
        expect(d.state?.position).toEqual(second);
      }
      if (scenario === 'after Stop') {
        d.follow(false);
        expect(d.state?.position).toBeUndefined();
      }
      await d.choose('drive', noon + 2000);
      await done();
      const { lat, accuracy } = scenario === 'two positions' ? second : first;
      expect(plan).toHaveBeenCalledTimes(1);
      expect(plan.mock.calls[0]![0]).toMatchObject({ from: { lat }, accuracy, heading });
      expect(d.state).toMatchObject({ following: false, busy: false, mode: 'drive', from: { point: { lat }, speed } });
      expect(d.state!.route).toBe(d.state!.options!.drive);
      expect(d.state!.route).toBeDefined();
    });
  });
});

test('a measured jam on Highway 1 makes the drive longer, and an old one does not', async () => {
  const leave = Date.parse('2027-01-14T12:00:00-08:00');
  const minutes = async (age: number | null) => {
    const time = new Date(leave - (age ?? 0) * 60_000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour12: false });
    const rows = traffic.stations.map((s) => `${s.id},100,.1,8,50,0,8,,0,100,100`);
    const request = jest.fn(() => Promise.resolve({ ok: age !== null, text: () => Promise.resolve([`01/14/2027 ${time}`, ...rows].join('\n')) } as Response));
    const d = new Directions(new MapPrefs({ directions_mode: 'drive' }), drivesWith({ lots: () => lots, parkingAt, canPark }, () => null, new LiveTraffic(request, () => leave)));
    d.open(science);
    d.start(at('Watsonville', 36.9102, -121.7569), leave);
    await done();
    const { leave: from, parked } = d.state!.options!.drive!;
    return (parked - from) / 60_000;
  };
  const usual = await minutes(null);
  expect(await minutes(15)).toBeGreaterThan(usual + 10);
  expect(await minutes(50)).toBe(usual);
});

test('a new route on the way does not wait for a slow speed service', async () => {
  const request = { from: { name: '', lat: eastside.point.lat, lon: eastside.point.lon }, to: { name: '', lat: science.point.lat, lon: science.point.lon }, leave: noon };
  const hang = jest.fn(() => new Promise<Response>(() => {}));
  const slow = drivesWith({ lots: () => lots, parkingAt, canPark }, () => null, new LiveTraffic(hang, () => noon));
  const waits = (enRoute: boolean) => {
    const work = slow({ ...request, heading: 90, enRoute });
    const first = work.next().value;
    return first === undefined ? false : Promise.race([(first as Promise<unknown>).then(() => 'later'), Promise.resolve('waits')]);
  };
  expect(waits(true)).toBe(false);
  expect(hang).toHaveBeenCalledTimes(1);
  expect(await waits(false)).toBe('waits');
});

test('the first drive uses the direction and accuracy of the location', async () => {
  const plan = jest.fn(planDrive);
  const d = new Directions(new MapPrefs({ directions_mode: 'drive' }), plan);
  d.open(science);
  d.start({ ...eastside, accuracy: 5, heading: 90, speed: 5 }, noon, true);
  await done();
  expect(plan).toHaveBeenCalledWith(expect.objectContaining({ heading: 90, accuracy: 5 }));
});

test.each([undefined, null, 0, 1.5, 4])('a speed of %s gives the same drive as no heading', async (speed) => {
  const plan = jest.fn(planDrive);
  const d = new Directions(new MapPrefs({ directions_mode: 'drive' }), plan);
  d.open(science);
  d.start({ ...eastside, accuracy: 12, heading: speed ? 217 : 0, speed }, noon, true);
  await done();
  expect(plan).toHaveBeenLastCalledWith(expect.objectContaining({ heading: null, accuracy: 12 }));
  expect(d.state?.options?.drive).toBeDefined();
});

test.each([1, 5])('switching from a followed walk uses the current speed of %i', async (speed) => {
  const plan = jest.fn(planDrive);
  const d = new Directions(new MapPrefs({}), plan);
  d.open(science);
  d.walkOn(science, { lat: eastside.point.lat, lon: eastside.point.lon, accuracy: 7, at: noon, heading: 90, speed });
  await done();
  await d.choose('drive', noon);
  await done();
  expect(plan).toHaveBeenLastCalledWith(expect.objectContaining({ heading: speed > 4 ? 90 : null, accuracy: 7 }));
});
