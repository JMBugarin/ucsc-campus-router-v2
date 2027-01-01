import * as maplibre from '@maplibre/maplibre-react-native';
import * as KeepAwake from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { act, screen } from 'expo-router/testing-library';
import { AppState, Dimensions, type AppStateStatus } from 'react-native';

import type { AppServices } from '@/app-services';
import type { Tab } from '@/features/navigation/tabs';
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

  const [lon, lat] = points.at(-1)!;
  await fix(lat, lon, null, 3);
  await fix(lat, lon, null, 3);
  expect(screen.getByText('Park here')).toBeOnTheScreen();
  cameraCalls.length = 0;
  await tapText('I parked');
  await settle(2000);
  expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(services.driving.state).toBeNull();
  expect(services.directions.state).toMatchObject({ mode: 'walk', following: true, to: { label: 'McHenry Library' } });
  expect(screen.getByLabelText('End route')).toBeOnTheScreen();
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
  await change('background');
  expect(remove).toHaveBeenCalled();
  expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(Speech.stop).toHaveBeenCalled();
  expect(jest.mocked(Location.watchPositionAsync)).toHaveBeenCalledTimes(starts);
  await change('active');
  expect(jest.mocked(Location.watchPositionAsync).mock.calls.length).toBe(starts + 1);
  expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(2);
  expect(screen.getAllByLabelText('Looking for your location…')).toHaveLength(1);
});

test('I parked asks where the car is when it is not at the lot', async () => {
  const services = await driving();
  const { lot } = services.driving.state!.route;
  await tapText('I parked');
  expect(services.driving.state).not.toBeNull();
  await fix(...morrissey);
  expect(screen.getByText(new RegExp(`^You are .* mi from ${lot.name}\\. Where is your car\\?$`))).toBeOnTheScreen();
  await tapText('Keep driving');
  expect(services.driving.state).not.toBeNull();
  await tapText('I parked');
  await fix(...morrissey);
  await tapText('Here');
  expect(services.driving.state).toBeNull();
  expect(services.directions.state).toMatchObject({ mode: 'walk', from: { label: 'Your car' }, position: { lat: morrissey[0] } });
});

test('I parked without a location starts at the lot, as a place and not as a position', async () => {
  const services = await driving();
  const { lot } = services.driving.state!.route;
  await tapText('I parked');
  await settle(9000);
  expect(screen.getByText('Your location is not known. Where is your car?')).toBeOnTheScreen();
  await tapText('At ' + lot.name);
  await settle(2000);
  expect(services.driving.state).toBeNull();
  expect(services.directions.state).toMatchObject({ mode: 'walk', live: false, from: { label: lot.name } });
  expect(services.directions.state!.position).toBeUndefined();
});

test.each([[320, 568, 1], [320, 568, 3.1], [360, 640, 1], [360, 640, 2], [874, 402, 1]])('at %i x %i with text of size %d the turn and the buttons are there', async (width, height, fontScale) => {
  const services = await driving();
  await act(() => size(width, height, fontScale));
  await settle();
  expect(screen.getAllByLabelText(new RegExp(services.driving.state!.next.text)).length).toBe(1);
  for (const label of ['I parked', 'End drive', 'Turn the voice off']) expect(screen.getByLabelText(label)).toBeOnTheScreen();
});

test('the second search for a parked car waits for a recent, precise location', async () => {
  const services = await driving();
  const { lot } = services.driving.state!.route;
  await tapText('I parked');
  const [, receive] = jest.mocked(Location.watchPositionAsync).mock.lastCall!;
  for (const [age, accuracy] of [[55000, 80], [11000, 5], [0, 51]] as const) {
    await act(() => receive({
      coords: { latitude: lot.lat, longitude: lot.lng, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: 0 },
      timestamp: Date.now() - age,
    }));
    expect(services.driving.state).not.toBeNull();
  }
  await fix(lot.lat, lot.lng);
  expect(services.driving.state).toBeNull();
  expect(services.directions.state?.position).toMatchObject({ lat: lot.lat, lon: lot.lng });
});
