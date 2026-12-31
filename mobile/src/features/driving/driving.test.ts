import { lots } from '@/features/parking/parking-lots';
import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';

import { canPark, parkingAt } from '../../../../web/src/data/parking';
import type { DriveRoute } from '../../../../web/src/routing/drive-types';
import { Driving } from './driving';
import { drivesWith, finish } from './drives';
import { angleBetween, moveOn, nearest, trackOf } from './progress';

jest.mock('./road-files', () => jest.requireActual<typeof import('@/test/roads')>('@/test/roads').roadFiles());

const noon = Date.parse('2027-01-11T12:00:00-08:00');
const planDrive = drivesWith({ lots: () => lots, parkingAt, canPark }, () => null);
const to = { label: 'Science & Engineering Library', point: new GeoPoint(36.99904, -122.06076) };
let route: DriveRoute;
beforeAll(async () => {
  const plan = await finish(planDrive({ from: { name: '', lat: 36.98146, lon: -122.01155 }, to: { name: '', lat: to.point.lat, lon: to.point.lon }, leave: noon }), () => true);
  if (plan?.kind !== 'ready') throw new Error('no route');
  route = plan.routes[0]!;
});

/** Drives along [on] from [from] to [to] metres of it, a position each second. */
function rig(prefs = {}) {
  const said: string[] = [];
  const hush = jest.fn();
  const plan = jest.fn(planDrive);
  const driving = new Driving(new MapPrefs(prefs), plan, { say: (text) => said.push(text), hush });
  driving.begin(to, route);
  let at = noon;
  const put = (lat: number, lon: number, more = {}) => {
    at += 1000;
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
  return { driving, said, hush, plan, put, go, clock: () => at };
}

/** Each thing to do that the voice says when it comes, in order. */
const turns = (said: string[]) => said.filter((text) => !text.startsWith('In '))
  .flatMap((text) => text.replace(/\.( Tap I parked when you stop\.)?$/, '').split(', then ')).map((text) => text.toLowerCase());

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
  const { driving, said, plan, go } = rig();
  expect(said).toEqual([expect.stringContaining(route.drive[0]!.text)]);
  go(route, 0, Infinity);
  expect(plan).not.toHaveBeenCalled();
  expect(turns(said)).toEqual(route.drive.map((s) => s.text.toLowerCase()));
  expect(said.at(-1)).toBe(route.drive.at(-1)!.text + '. Tap I parked when you stop.');
  expect(said.filter((text) => text.startsWith('In ')).length).toBeGreaterThan(2);
  expect(driving.state).toMatchObject({ near: true, busy: false });
  expect(driving.state!.left).toBeLessThan(40);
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

test('a car that looks for a space near the lot keeps its route', () => {
  const { driving, plan, go, put } = rig();
  go(route, 0, Infinity);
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

test('parking gives the place of the car, and a late route changes nothing', async () => {
  const { driving, go, put } = rig();
  go(route, 0, 300);
  for (let i = 0; i < 6; i++) put(36.9871, -121.9846);
  expect(driving.state!.busy).toBe(true);
  expect(driving.park()).toMatchObject({ lat: 36.9871, lon: -121.9846 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(driving.state).toBeNull();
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
