import * as maplibre from '@maplibre/maplibre-react-native';
import * as KeepAwake from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import { AppState, Dimensions, type AppStateStatus } from 'react-native';

import type { AppServices } from '@/app-services';
import type { Tab } from '@/features/navigation/tabs';
import { lots } from '@/features/parking/parking-lots';
import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { TestRig } from '@/test/rig';

import { trackOf } from './progress';

jest.mock('./road-files', () => jest.requireActual<typeof import('@/test/roads')>('@/test/roads').roadFiles());
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => {}) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => {}), deactivateKeepAwake: jest.fn(async () => {}) }));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { High: 4, Balanced: 3 },
}));

const { cameraCalls } = maplibre as unknown as { cameraCalls: { method: string; options: { bearing?: number; pitch?: number; padding: { top: number } } }[] };
const noon = Date.parse('2027-01-11T12:00:00-08:00');
const morrissey = [36.98146, -122.01155] as const;
const reno = [39.5296, -119.8138] as const;
const remove = jest.fn();
const [window, device] = [Dimensions.get('window'), Dimensions.get('screen')];
const size = (width: number, height: number, fontScale: number) => Dimensions.set({ window: { width, height, scale: 3, fontScale }, screen: device });

beforeEach(() => {
  jest.useFakeTimers({ now: noon });
  jest.clearAllMocks();
  jest.mocked(Location.getCurrentPositionAsync).mockReset().mockRejectedValue(new Error('unavailable'));
  cameraCalls.length = 0;
  size(402, 874, 1);
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.watchPositionAsync).mockResolvedValue({ remove });
  AppState.currentState = 'active';
});
afterEach(() => {
  jest.restoreAllMocks();
  Dimensions.set({ window, screen: device });
});

const fix = async (lat: number, lon: number, heading: number | null = null, speed = 0) => {
  const [, receive] = jest.mocked(Location.watchPositionAsync).mock.lastCall!;
  await act(() => receive({
    coords: { latitude: lat, longitude: lon, accuracy: 8, altitude: null, altitudeAccuracy: null, heading, speed },
    timestamp: Date.now(),
  }));
  await settle(1000);
};

async function planned([lat, lon]: readonly [number, number] = morrissey, tab: Tab = 'map') {
  const services = await openApp(new TestRig({ prefs: { directions_mode: 'drive' } }), tab);
  await tapText('McHenry Library');
  await tapText('Directions');
  await fix(lat, lon);
  await settle(2000);
  return services;
}
const go = (services: AppServices) => tapLabel(`Go to ${services.directions.state!.options!.drive!.lot.name}`);
async function driving() {
  const services = await planned();
  await go(services);
  return services;
}

test('shows the lots with their rules, and a tap chooses another', async () => {
  const services = await planned();
  const { drives, drive } = services.directions.state!.options!;
  if (drives?.kind !== 'ready') throw new Error('no lots');
  expect(screen.getByRole('button', { name: 'Drive', selected: true })).toBeOnTheScreen();
  for (const { lot, parking } of drives.routes) {
    expect(screen.getByText(new RegExp(`^${lot.name} · \\d+ min walk$`))).toBeOnTheScreen();
    expect(screen.getAllByText(new RegExp(parking.label)).length).toBeGreaterThan(0);
  }
  const other = drives.routes[1]!;
  expect(drive).not.toBe(other);
  await tapText(new RegExp(`^${other.lot.name} · `));
  expect(services.directions.state?.route).toBe(other);
  expect(screen.getByRole('button', { name: new RegExp(`${other.lot.name} · `), selected: true })).toBeOnTheScreen();
});

test('offers the maps app from outside the roads', async () => {
  const rig = new TestRig({ prefs: { directions_mode: 'drive' } });
  await openApp(rig, 'map');
  await tapText('McHenry Library');
  await tapText('Directions');
  await fix(...reno);
  await settle(2000);
  expect(screen.getByText(/outside the roads of this app/)).toBeOnTheScreen();
  await tapText('Drive with Apple Maps');
  expect(rig.urls.opened).toEqual([expect.stringMatching(/maps\.apple\.com.*dirflg=d/)]);
});

test('a drive turns the map, speaks, keeps the screen on, and becomes a walk', async () => {
  const services = await driving();
  expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  expect(Speech.speak).toHaveBeenCalledTimes(1);
  const { points } = trackOf(services.driving.state!.route);
  await fix(points[3]![1], points[3]![0], null, 12);
  const { next } = services.driving.state!;
  expect(screen.getByLabelText(new RegExp(`^In .*, ${next.text}$`))).toBeOnTheScreen();
  const { options } = cameraCalls.at(-1)!;
  expect(options).toMatchObject({ pitch: 45, bearing: services.driving.state!.car!.bearing });
  expect(options.padding.top).toBeGreaterThan(100);

  await goToTab('Settings');
  await fix(points[5]![1], points[5]![0], null, 12);
  expect(services.driving.state!.fix).toMatchObject({ lat: points[5]![1] });
  await goToTab('Map');

  cameraCalls.length = 0;
  const [lon, lat] = points.at(-1)!;
  for (let i = 0; i < 5; i++) await fix(lat, lon, null, 3);
  await settle(2000);
  expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(services.driving.state).toBeNull();
  expect(services.directions.state).toMatchObject({ mode: 'walk', following: true, to: { label: 'McHenry Library' } });
  expect(screen.getByLabelText('End route')).toBeOnTheScreen();
  expect(screen.getByText('To McHenry Library')).toBeOnTheScreen();
  expect(cameraCalls.some(({ options }) => options.pitch === 0 && options.bearing === 0)).toBe(true);
  expect(cameraCalls.at(-1)!.options.pitch ?? 0).toBe(0);
});

test('mute is one tap, and End gives the plan back', async () => {
  const services = await driving();
  await tapLabel('Turn the voice off');
  expect(Speech.stop).toHaveBeenCalled();
  jest.mocked(Speech.speak).mockClear();
  const { points } = trackOf(services.driving.state!.route);
  for (const [lon, lat] of points.slice(0, 12)) await fix(lat, lon, null, 12);
  expect(Speech.speak).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Turn the voice on')).toBeOnTheScreen();
  await tapText('End drive');
  expect(services.driving.state).toBeNull();
  expect(services.directions.state).toMatchObject({ to: { label: 'McHenry Library' } });
  expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1);
});

const position = (latitude: number, longitude: number, timestamp = Date.now()) => ({
  coords: { latitude, longitude, accuracy: 8, altitude: null, altitudeAccuracy: null, heading: null, speed: 0 },
  timestamp,
});

test('one jump to the lot and fresh positions there start the walk', async () => {
  const services = await driving();
  const { lat, lng } = services.driving.state!.route.lot;
  const ask = jest.mocked(Location.getCurrentPositionAsync).mockImplementation(async () => position(lat, lng));
  await fix(lat, lng);
  expect(ask).not.toHaveBeenCalled();
  await settle(2500);
  expect(ask).toHaveBeenCalledWith({ accuracy: Location.Accuracy.High });
  expect(services.driving.state?.fix?.lat).toBe(lat);
  await settle(3000);
  expect(services.driving.state).toBeNull();
  await settle(6000);
  expect(ask).toHaveBeenCalledTimes(2);
});

test('failed, repeated and timed out positions cannot park the car or prevent a retry', async () => {
  const services = await driving();
  const { lat, lng } = services.driving.state!.route.lot;
  const old = position(lat, lng);
  await fix(lat, lng);
  const ask = jest.mocked(Location.getCurrentPositionAsync)
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(old)
    .mockImplementationOnce(() => new Promise(() => {}));
  await settle(13_000);
  expect(ask).toHaveBeenCalledTimes(3);
  expect(services.driving.state!.fix).toBeUndefined();
  ask.mockImplementation(async () => position(lat, lng));
  await settle(16_000);
  expect(services.driving.state).toBeNull();
});

test('a late position from a previous drive is ignored', async () => {
  const { driving: car } = await driving();
  const { to, route } = car.state!;
  let answer!: (fix: Location.LocationObject) => void;
  jest.mocked(Location.getCurrentPositionAsync).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  await settle(3200);
  await act(() => { car.end(); car.begin(to, route); });
  await act(async () => answer(position(...morrissey)));
  expect(car.state!.fix).toBeUndefined();
});

test('the location stops in the background and comes back', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener');
  const services = await planned();
  const before = listen.mock.calls.length;
  await go(services);
  const change = (state: AppStateStatus) => act(async () => {
    AppState.currentState = state;
    for (const [name, call] of listen.mock.calls.slice(before)) if (name === 'change') call(state);
  });
  const starts = jest.mocked(Location.watchPositionAsync).mock.calls.length;
  remove.mockClear();
  let answer!: (fix: Location.LocationObject) => void;
  const ask = jest.mocked(Location.getCurrentPositionAsync).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  await settle(3200);
  await change('background');
  await settle(12_000);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalled();
  expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(Speech.stop).toHaveBeenCalled();
  expect(jest.mocked(Location.watchPositionAsync)).toHaveBeenCalledTimes(starts);
  await change('active');
  await act(async () => answer(position(...morrissey)));
  expect(services.driving.state!.fix).toBeUndefined();
  expect(jest.mocked(Location.watchPositionAsync).mock.calls.length).toBe(starts + 1);
  expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(2);
  expect(screen.getAllByLabelText('Looking for your location…')).toHaveLength(1);
});

test('a drive to a lot goes to that lot and ends there', async () => {
  const services = await openApp(new TestRig({ prefs: { directions_mode: 'drive' } }), 'map');
  const lot = lots.find(({ name }) => name.startsWith('Lot 127'))!;
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), lot.name);
  await settle();
  await tapText(lot.name);
  await tapText('Directions');
  await fix(...morrissey);
  await settle(2000);
  const { drives } = services.directions.state!.options!;
  if (drives?.kind !== 'ready') throw new Error('no lots');
  expect(drives.routes.map((route) => [route.lot.id, route.walk.length])).toEqual([[lot.id, 0]]);
  await go(services);
  const [lon, lat] = trackOf(services.driving.state!.route).points.at(-1)!;
  for (let i = 0; i < 5; i++) await fix(lat, lon, null, 3);
  expect(services.driving.state).toBeNull();
  expect(screen.getByText(`You’ve arrived at ${lot.name}`)).toBeOnTheScreen();
  expect(screen.queryByLabelText('End route')).toBeNull();
});

test.each([[320, 568, 1], [320, 568, 3.1], [360, 640, 1], [360, 640, 2], [874, 402, 1]])('at %i x %i with text of size %d the turn and the buttons are there', async (width, height, fontScale) => {
  const services = await driving();
  await act(() => size(width, height, fontScale));
  await settle();
  expect(screen.getAllByLabelText(new RegExp(services.driving.state!.next.text)).length).toBe(1);
  for (const label of ['End drive', 'Turn the voice off']) expect(screen.getByLabelText(label)).toBeOnTheScreen();
});
