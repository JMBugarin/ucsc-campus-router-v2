import { lots } from '@/features/parking/parking-lots';
import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';

import { canPark, parkingAt } from '../../../../web/src/data/parking';
import type { DriveRoute } from '../../../../web/src/routing/drive-types';
import type { Fix } from '../../../../web/src/state/tracking';
import { Driving } from './driving';
import { drivesWith, finish, rulesWith, type PlanDrive, type RuleOf } from './drives';
import { angleBetween, moveOn, nearest, trackOf } from './progress';

jest.mock('./road-files', () => jest.requireActual<typeof import('@/test/roads')>('@/test/roads').roadFiles());

const noon = Date.parse('2027-01-11T12:00:00-08:00');
const parking = { lots: () => lots, parkingAt, canPark };
const planDrive = drivesWith(parking, () => null);
const rules = rulesWith(parking, () => null);
const to = { label: 'Science & Engineering Library', point: new GeoPoint(36.99904, -122.06076) };
let route: DriveRoute;
beforeAll(async () => {
  const plan = await finish(planDrive({ from: { name: '', lat: 36.98146, lon: -122.01155 }, to: { name: '', lat: to.point.lat, lon: to.point.lon }, leave: noon }), () => true);
  if (plan?.kind !== 'ready') throw new Error('no route');
  route = plan.routes[0]!;
});

/** Drives along [on] from [from] to [to] metres of it, a position each second. */
function rig(prefs = {}, { rule = rules, on = route }: { rule?: RuleOf; on?: DriveRoute } = {}) {
  const said: string[] = [];
  const hush = jest.fn();
  const plan = jest.fn(planDrive);
  let at = on.leave;
  const driving = new Driving(new MapPrefs(prefs), plan, { say: (text) => said.push(text), hush }, rule, () => at);
  driving.begin(to, on);
  const put = (lat: number, lon: number, more: Partial<Fix> = {}) => {
    at = Math.max(at + 1000, more.at ?? 0);
    driving.update({ lat, lon, accuracy: 6, heading: null, speed: 12, at, ...more });
  };
  const go = (on: DriveRoute, from: number, until: number, speed = 12, east = 0) => {
    const track = trackOf(on);
    for (let m = from; m < Math.min(until, track.length); m += speed) {
      const i = Math.max(1, track.metres.findIndex((x) => x >= m));
      const [a, b] = [track.points[i - 1]!, track.points[i]!];
      const part = (m - track.metres[i - 1]!) / (track.metres[i]! - track.metres[i - 1]! || 1);
      const lat = a[1] + part * (b[1] - a[1]);
      put(lat, a[0] + part * (b[0] - a[0]) + east / 88_800, { speed, heading: nearest(track, { lat, lon: a[0] + part * (b[0] - a[0]) }, m - 5, m + 5)!.bearing });
    }
  };
  const wait = (ms: number) => {
    at += ms;
    driving.tick(at);
  };
  /** Stands still somewhere, with a position each second as the phone gives them. */
  const stand = (lat: number, lon: number, seconds: number, more: Partial<Fix> = {}) => {
    for (let i = 0; i <= seconds; i++) put(lat, lon, { speed: 0, ...more });
  };
  const parkAt = () => stand(on.lot.lat, on.lot.lng, 3);
  return { driving, said, stand, parkAt, hush, plan, put, go, wait, clock: () => at };
}

/** Each thing to do that the voice says when it comes, in order. */
const turns = (said: string[]) => said.filter((text) => !text.startsWith('In '))
  .flatMap((text) => text.replace(/\.( Pay with AMP Park\.)?$/, '').split(', then ')).map((text) => text.toLowerCase());

test('positions that jump by ten metres change nothing', () => {
  const { driving, said, plan, put } = rig();
  const { points } = trackOf(route);
  let odd = 1;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const parts = Math.max(1, Math.round((Math.abs(a[0] - b[0]) * 88_800 + Math.abs(a[1] - b[1]) * 111_195) / 12));
    for (let k = 0; k < parts; k++) {
      odd = -odd;
      put(a[1] + (k / parts) * (b[1] - a[1]) + (odd * 7) / 111_195, a[0] + (k / parts) * (b[0] - a[0]) + (odd * 7) / 88_800);
    }
  }
  expect(plan).not.toHaveBeenCalled();
  expect(turns(said)).toEqual(route.drive.map((s) => s.text.toLowerCase()));
  expect(driving.state!.near).toBe(true);
});

test('a whole drive tells each turn once, in order, and ends at the lot', () => {
  const { driving, said, plan, go, parkAt } = rig();
  expect(said).toEqual([expect.stringContaining(route.drive[0]!.text)]);
  go(route, 0, Infinity);
  expect(plan).not.toHaveBeenCalled();
  expect(turns(said)).toEqual(route.drive.map((s) => s.text.toLowerCase()));
  expect(said.at(-1)).toBe(route.drive.at(-1)!.text + '. Pay with AMP Park.');
  expect(said.filter((text) => text.startsWith('In ')).length).toBeGreaterThan(2);
  expect(driving.state).toMatchObject({ near: true, busy: false });
  expect(driving.state!.left).toBeLessThan(40);
  expect(driving.state!.arrived).toBeUndefined();
  parkAt();
  expect(driving.state!.arrived).toBeDefined();
});

test('the time of arrival follows the car', () => {
  const { driving, go, clock } = rig();
  const { length } = trackOf(route);
  go(route, 0, length / 2);
  const { left, parked, arrive, next, toNext, car } = driving.state!;
  expect(left).toBeGreaterThan(length / 2 - 20);
  expect(left).toBeLessThan(length / 2 + 40);
  expect(parked - clock()).toBeGreaterThan(0);
  expect(parked - clock()).toBeLessThan(route.parked - route.leave);
  expect(arrive - parked).toBe(route.arrive - route.parked);
  expect(route.drive).toContain(next);
  expect(toNext).toBeGreaterThanOrEqual(0);
  expect(car!.bearing).toBeGreaterThanOrEqual(0);
});

test('a car that leaves the line gets a new route to the same lot', async () => {
  const { driving, said, plan, put, go } = rig();
  go(route, 0, 300);
  // Soquel Avenue, two kilometres from the line.
  for (let i = 0; i < 3; i++) put(36.9871, -121.9846);
  expect(plan).not.toHaveBeenCalled();
  for (let i = 0; i < 3; i++) put(36.9871, -121.9846);
  expect(plan).toHaveBeenCalledTimes(1);
  expect(driving.state).toMatchObject({ busy: true, route });
  await new Promise<void>((resolve) => {
    const stop = driving.subscribe(() => {
      if (driving.state?.busy === false) {
        stop();
        resolve();
      }
    });
  });
  expect(driving.state!.route).not.toBe(route);
  expect(driving.state!.route.lot.id).toBe(route.lot.id);
  expect(said.at(-1)).toMatch(/^New route\. /);
  go(driving.state!.route, 0, 600);
  expect(plan).toHaveBeenCalledTimes(1);
});

test('a wrong way on the right road counts as off the route', () => {
  const { plan, go, put, driving } = rig();
  go(route, 0, 600);
  const { lat, lon, bearing } = driving.state!.car!;
  for (let i = 0; i < 6; i++) put(lat, lon, { heading: (bearing + 180) % 360 });
  expect(plan).toHaveBeenCalledTimes(1);
});

test('one bad position changes nothing, and a rough one says that the place is lost', () => {
  const { driving, plan, go, put } = rig();
  go(route, 0, 300);
  const { left } = driving.state!;
  put(36.9871, -121.9846);
  put(36.9871, -121.9846, { accuracy: 900 });
  expect(driving.state).toMatchObject({ lost: true, left });
  go(route, 312, 330);
  expect(driving.state!.lost).toBe(false);
  expect(driving.state!.left).toBeLessThan(left);
  expect(plan).not.toHaveBeenCalled();
});

test('a car that passes its lot keeps its route', () => {
  const { driving, plan, go, put } = rig();
  go(route, 0, trackOf(route).length - 60);
  const { lat, lon } = driving.state!.car!;
  for (let i = 0; i < 10; i++) put(lat + 0.0012, lon);
  expect(driving.state!.near).toBe(true);
  expect(plan).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) put(lat + 0.006, lon);
  expect(driving.state!.near).toBe(false);
  expect(plan).toHaveBeenCalledTimes(1);
});

test('the voice stays off when it was turned off, and stops at once', async () => {
  const { driving, said, hush, go } = rig();
  await driving.mute(true);
  expect(hush).toHaveBeenCalled();
  go(route, 0, Infinity);
  expect(said).toHaveLength(1);
  const again = rig({ drive_muted: true });
  again.go(route, 0, 500);
  expect(again.said).toEqual([]);
  expect(rig({ drive_muted: 'x' }).driving.muted.state).toBe(false);
});

test('an end leaves nothing for a late route', async () => {
  const { driving, go, put } = rig();
  go(route, 0, 300);
  for (let i = 0; i < 6; i++) put(36.9871, -121.9846);
  expect(driving.state!.busy).toBe(true);
  driving.end();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(driving.state).toBeNull();
});

test('one jump to the end is no arrival, and a second position there is', () => {
  const { driving, put, go } = rig();
  const { points, length } = trackOf(route);
  const [first, last] = [points[0]!, points.at(-1)!];
  put(first[1], first[0], { speed: 10 });
  put(last[1], last[0], { speed: 10 });
  expect(driving.state!.left).toBeGreaterThan(length - 50);
  put(first[1], first[0], { speed: 10 });
  expect(driving.state).toMatchObject({ near: false });
  expect(driving.state!.left).toBeGreaterThan(length - 100);
  expect(driving.state!.arrived).toBeUndefined();
  go(route, 40, 200);
  expect(driving.state!.left).toBeLessThan(length - 150);
  put(last[1], last[0]);
  expect(driving.state!.arrived).toBeUndefined();
  put(last[1], last[0]);
  expect(driving.state).toMatchObject({ near: true });
});

test('an old position after a newer one changes nothing', () => {
  const { driving, go, put, clock } = rig();
  go(route, 0, 300);
  const before = driving.state;
  put(points()[0]![1], points()[0]![0], { at: clock() - 5000 });
  expect(driving.state).toBe(before);
});
const points = () => trackOf(route).points;

test('a long gap finds the car further along the line', () => {
  const { driving, go, wait } = rig();
  const { length } = trackOf(route);
  go(route, 0, 300);
  wait(120_000);
  expect(driving.state!.lost).toBe(true);
  go(route, 3000, 3040);
  expect(driving.state!.lost).toBe(false);
  expect(driving.state!.left).toBeLessThan(length - 2900);
});

test('a phone that goes silent on the move says that it does not know the place', () => {
  const { driving, go, put, wait } = rig();
  go(route, 0, 300);
  wait(6000);
  expect(driving.state!.lost).toBe(false);
  wait(6000);
  expect(driving.state!.lost).toBe(true);
  const { lat, lon } = driving.state!.car!;
  put(lat, lon, { speed: 0 });
  wait(60_000);
  expect(driving.state!.lost).toBe(false);
});

test('away from the app it says nothing, drops its plan, and starts again with a new position', async () => {
  const { driving, said, hush, go, put, plan } = rig();
  go(route, 0, 300);
  for (let i = 0; i < 7; i++) put(36.9871, -121.9846);
  expect(driving.state!.busy).toBe(true);
  const { length } = said;
  driving.pause();
  expect(hush).toHaveBeenCalled();
  expect(driving.state).toMatchObject({ busy: false, lost: true, route });
  put(36.9871, -121.9846);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(said).toHaveLength(length);
  expect(driving.state).toMatchObject({ lost: true, route });
  driving.resume();
  expect(plan).toHaveBeenCalledTimes(1);
  put(36.9871, -121.9846);
  expect(driving.state!.lost).toBe(false);
});

test('a car in its lot has arrived, also off the line, and nothing changes that', () => {
  const { driving, said, go, put, wait } = rig();
  go(route, 0, trackOf(route).length - 60);
  expect(driving.state).toMatchObject({ near: true });
  expect(driving.state!.arrived).toBeUndefined();
  put(route.lot.lat, route.lot.lng, { accuracy: 90 });
  expect(driving.state!.arrived).toBeUndefined();
  for (let i = 0; i < 4; i++) put(route.lot.lat, route.lot.lng, { speed: 3 });
  const { arrived } = driving.state!;
  expect(arrived).toMatchObject({ lat: route.lot.lat, lon: route.lot.lng });
  const { length } = said;
  put(36.9871, -121.9846);
  wait(60_000);
  expect(driving.state!.arrived).toBe(arrived);
  expect(said).toHaveLength(length);
});

test('a car that comes in another way has arrived once it is slow in the lot, or stands beside it for long', () => {
  for (const [north, speed, seconds, arrives] of [
    [0, 3, 1, false], [0, 3, 2, true], [0, 12, 10, false], [-0.0008, 12, 60, false], [-0.0008, 1, 20, false], [-0.0008, 1, 30, true], [-0.003, 1, 60, false],
  ] as const) {
    const { driving, go, stand, wait } = rig();
    go(route, 0, 300);
    wait(9000);
    stand(route.lot.lat + north, route.lot.lng - 0.0001, 0, { speed, at: route.leave + 20 * 60_000 });
    stand(route.lot.lat + north, route.lot.lng, seconds, { speed });
    expect([north, speed, seconds, driving.state!.arrived !== undefined]).toEqual([north, speed, seconds, arrives]);
  }
});

test('a fast car at the end of the line, a rough position and silence are no arrival', () => {
  const { driving, go, put, stand, wait } = rig();
  go(route, 0, trackOf(route).length);
  expect(driving.state!.left).toBeLessThan(25);
  expect(driving.state!.arrived).toBeUndefined();
  stand(route.lot.lat, route.lot.lng, 10, { accuracy: 45 });
  expect(driving.state!.arrived).toBeUndefined();
  put(route.lot.lat, route.lot.lng, { speed: 0 });
  wait(120_000);
  expect(driving.state!.arrived).toBeUndefined();
  put(route.lot.lat, route.lot.lng, { speed: 0 });
  expect(driving.state!.arrived).toBeUndefined();
  stand(route.lot.lat, route.lot.lng, 3);
  expect(driving.state!.arrived).toBeDefined();
});

test.each([15_000, 21_000])('parking evidence across a gap of %i ms', (gap) => {
  const { driving, stand, put, clock } = rig();
  stand(route.lot.lat, route.lot.lng, 1);
  expect(driving.state!.arrived).toBeUndefined();
  put(route.lot.lat, route.lot.lng, { speed: 0, at: clock() + gap });
  expect(!!driving.state!.arrived).toBe(gap <= 20_000);
});

test('a phone that gives no speed is not a phone that stands still', () => {
  const { driving, go, put } = rig();
  go(route, 0, trackOf(route).length - 40);
  const { lat, lon } = driving.state!.car!;
  for (let i = 1; i <= 4; i++) put(lat + (route.lot.lat - lat) * (i / 4), lon + (route.lot.lng - lon) * (i / 4), { speed: -1 });
  expect(driving.state!.arrived).toBeUndefined();
});

test('a light on the way in is no arrival, also in an app opened again there', () => {
  const { driving, go, stand } = rig();
  go(route, 0, trackOf(route).length - 60);
  const { lat, lon } = driving.state!.car!;
  stand(lat, lon, 60);
  expect(driving.state!.arrived).toBeUndefined();
  driving.pause();
  driving.resume();
  stand(lat, lon, 60);
  expect(driving.state!.arrived).toBeUndefined();
  stand(lat, lon, 31);
  expect(driving.state!.arrived).toBeDefined();
});

test('an app opened again beside the parked car soon ends the drive', () => {
  const { driving, go, stand, clock } = rig();
  go(route, 0, trackOf(route).length - 80);
  driving.pause();
  driving.resume();
  stand(route.lot.lat - 0.0008, route.lot.lng, 0, { at: clock() + 300_000 });
  expect(driving.state!.arrived).toBeUndefined();
  stand(route.lot.lat - 0.0008, route.lot.lng, 30);
  expect(driving.state!.arrived).toBeDefined();
});

test('an app opened again on the road is no arrival', () => {
  const { driving, go, put, clock } = rig();
  go(route, 0, 300);
  const { lat, lon } = driving.state!.car!;
  driving.pause();
  driving.resume();
  put(lat, lon, { speed: 0, at: clock() + 60_000 });
  expect(driving.state).toMatchObject({ lost: false });
  expect(driving.state!.arrived).toBeUndefined();
});

test('the end at the lot lets the voice finish', () => {
  const { driving, hush, go } = rig();
  go(route, 0, Infinity);
  driving.finish();
  driving.pause();
  expect(hush).not.toHaveBeenCalled();
  expect(driving.state).toBeNull();
});

const settled = async (driving: Driving) => {
  while (driving.state!.busy) await new Promise((resolve) => setTimeout(resolve, 10));
};

test('the rule follows the arrival: a late car has to pay', async () => {
  const early = Date.parse('2027-01-11T04:20:00-08:00');
  const plan = await finish(planDrive({ from: { name: '', lat: 36.98146, lon: -122.01155 }, to: { name: '', lat: 36.99572, lon: -122.058931 }, leave: early }), () => true);
  if (plan?.kind !== 'ready') throw new Error('no route');
  const on = plan.routes[0]!;
  expect(on.parking.kind).toBe('free');
  const { driving, said, put, go } = rig({}, { on });
  go(on, 0, 300);
  expect(driving.state!.route.parking.kind).toBe('free');
  const last = trackOf(on).points.at(-1)!;
  put(last[1], last[0], { at: early + 45 * 60_000 });
  const { route: now } = driving.state!;
  expect(now.parking).toEqual(rules(now.lot, driving.state!.parked).parking);
  expect(now.parking.kind).toBe('pay');
  expect(said.at(-1)).toContain('Pay with AMP Park');
});

test('a lot that closes on the way gives another one, and nobody is told to park there', async () => {
  let shut = false;
  const rule: RuleOf = (lot, arrive, until) => (shut && lot.id === route.lot.id ? { parking: { kind: 'closed', label: 'No parking at night' }, allowed: false } : rules(lot, arrive, until));
  const { driving, said, plan, go } = rig({}, { rule });
  plan.mockImplementation(drivesWith({ ...parking, lots: () => lots.filter((lot) => lot.id !== route.lot.id) }, () => null));
  go(route, 0, 300);
  shut = true;
  go(route, 312, 330);
  expect(said.at(-1)).toBe(`${route.lot.name}: No parking at night.`);
  expect(driving.state!.next.text).not.toMatch(new RegExp(`^Park at ${route.lot.name}`));
  expect(plan).toHaveBeenLastCalledWith(expect.objectContaining({ lot: undefined }));
  await settled(driving);
  expect(driving.state!.route.lot.id).not.toBe(route.lot.id);
  expect(driving.state!.route.allowed).toBe(true);
  expect(said.at(-1)).toMatch(/^New route/);
});

test('with no other lot it says what is wrong with this one', async () => {
  let shut = false;
  const rule: RuleOf = (lot, arrive, until) => (shut ? { parking: { kind: 'closed', label: 'No parking at night' }, allowed: false } : rules(lot, arrive, until));
  const { driving, said, plan, go } = rig({}, { rule });
  plan.mockImplementation(function* () { return { kind: 'none', near: true }; });
  go(route, 0, 300);
  shut = true;
  go(route, 312, 330);
  await settled(driving);
  go(route, 340, Infinity);
  expect(plan).toHaveBeenCalledTimes(1);
  expect(said.at(-1)).toBe('No other lot fits your permit or stay.');
  expect(said.filter((text) => text.includes('No other lot'))).toHaveLength(1);
  expect(driving.state!.route.allowed).toBe(false);
});

test('a line that crosses itself keeps the car on its own part', () => {
  // A ramp that goes north, turns and comes back over itself to the west.
  const line: [number, number][] = [[0, 0], [0, 0.004], [0.002, 0.004], [0.002, 0.002], [-0.004, 0.002]];
  const track = trackOf({ drive: [{ turn: 'start', text: '', road: '', metres: 0, seconds: 1, line }] });
  const here = { lat: 0.00201, lon: 0.0001 };
  expect(nearest(track, here)!.along).toBeGreaterThan(800);
  expect(moveOn(track, here, 210, 12, null)!.along).toBeCloseTo(223, -1);
  expect(moveOn(track, here, 700, 180, 270)!.along).toBeGreaterThan(800);
});

test('angles go the short way', () => {
  expect([angleBetween(350, 10), angleBetween(10, 350), angleBetween(0, 180), angleBetween(90, 90)]).toEqual([20, 20, 180, 0]);
});

test('a late start and a stationary fix both keep the midnight warning', async () => {
  const leave = Date.parse('2027-01-11T21:59:40-08:00');
  const from = { name: '', lat: 36.9496, lon: -122.065655 };
  const door = { name: '', lat: 36.950137, lon: from.lon };
  const plan = await finish(planDrive({ from, to: door, leave }), () => true);
  if (plan?.kind !== 'ready') throw new Error('no route');
  const on = plan.routes[0]!;
  expect(on.lot.name).toContain('203');
  expect(on.allowed).toBe(true);
  for (const delay of [0, 30_000]) {
    let now = leave + delay;
    const said: string[] = [];
    const stale: PlanDrive = function* () { return { kind: 'ready', routes: [on], noneAllowed: false }; };
    const search = jest.fn(delay ? stale : planDrive);
    const driving = new Driving(new MapPrefs({}), search, { say: (text) => said.push(text), hush: jest.fn() }, rules, () => now);
    driving.begin({ label: '', point: new GeoPoint(door.lat, door.lon) }, on);
    if (delay) expect(said.join()).not.toMatch(/park at/i);
    driving.update({ ...from, at: now, speed: 0, heading: null, accuracy: 5 });
    for (let i = 0; i < 35; i++) {
      now += 2000;
      driving.tick(now);
      await settled(driving);
    }
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0].leave).toBeGreaterThan(leave);
    expect(said.filter((text) => text.includes('No parking at night'))).toHaveLength(1);
    if (delay) {
      expect(said.at(-1)).toBe('No other lot fits your permit or stay.');
      expect(driving.state!.route.allowed).toBe(false);
    } else {
      const chosen = driving.state!.route;
      expect(chosen.lot.id).not.toBe(on.lot.id);
      expect(rules(chosen.lot, driving.state!.parked).allowed).toBe(true);
      expect(said.at(-1)).toContain('New route to ' + chosen.lot.name);
    }
  }
});

test.each(['throws', 'rematch', 'outside'])('a search that %s retries on a later position', async (how) => {
  let shut = false;
  const rule: RuleOf = (lot, arrive, until) => (shut && lot.id === route.lot.id ? { parking: { kind: 'closed', label: 'No parking at night' }, allowed: false } : rules(lot, arrive, until));
  const { driving, said, plan, go, wait } = rig({}, { rule });
  plan.mockImplementationOnce(function* () {
    if (how === 'throws') throw new Error('no network');
    if (how === 'outside') return { kind: 'outside', lot: route.lot, arrivalUnknown: true };
    return { kind: 'rematch' };
  });
  go(route, 0, 300);
  shut = true;
  go(route, 312, 330);
  await settled(driving);
  go(route, 340, 450);
  expect(plan).toHaveBeenCalledTimes(1);
  wait(21000);
  await settled(driving);
  expect(plan).toHaveBeenCalledTimes(1);
  expect(said.join()).not.toContain('No other lot');
  go(route, 460, 900);
  await settled(driving);
  expect(plan).toHaveBeenCalledTimes(2);
  expect(driving.state!.route.lot.id).not.toBe(route.lot.id);
});

test('a new route on the way says that the car drives already', () => {
  const { plan, put, go } = rig();
  go(route, 0, 300);
  for (let i = 0; i < 6; i++) put(36.9871, -121.9846);
  expect(plan).toHaveBeenCalledWith(expect.objectContaining({ enRoute: true }));
});
