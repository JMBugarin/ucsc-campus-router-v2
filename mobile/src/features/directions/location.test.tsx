import * as Location from 'expo-location';
import { act, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { TestRig } from '@/test/rig';

import { foregroundWatch } from './location';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
  Accuracy: { High: 4, Balanced: 3 },
}));

const remove = jest.fn();
const answer = (granted: boolean) => ({ granted }) as Location.LocationPermissionResponse;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(answer(false));
  jest.mocked(Location.watchPositionAsync).mockResolvedValue({ remove });
  AppState.currentState = 'active';
});
afterEach(() => jest.restoreAllMocks());

async function openDirections() {
  const services = await openApp(new TestRig(), 'map');
  await tapText('McHenry Library');
  await tapText('Directions');
  return services;
}
const fix = async (accuracy: number, age = 0) => {
  const [, receive] = jest.mocked(Location.watchPositionAsync).mock.lastCall!;
  await act(() => receive({
    coords: { latitude: 36.990054, longitude: -122.062971, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
    timestamp: Date.now() - age,
  }));
  await settle(1000);
};

test('only asks on demand and keeps the start picker after refusal', async () => {
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue(answer(false));
  await openDirections();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await tapText('My location');
  expect(screen.getByText(/Location unavailable/)).toBeOnTheScreen();
  expect(screen.getByPlaceholderText('Search a room or building')).toBeOnTheScreen();
  expect(Location.watchPositionAsync).not.toHaveBeenCalled();
});

describe('with the permission from before', () => {
  beforeEach(() => jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(answer(true)));

  test('starts from the phone at once, and Change gives the list back', async () => {
    const services = await openDirections();
    await fix(20);
    expect(services.directions.state).toMatchObject({ from: { label: 'My location', rough: false }, live: true });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    await tapLabel('From My location. Change');
    expect(screen.getByText('Start from')).toBeOnTheScreen();
    expect(screen.getByText('My location')).toBeOnTheScreen();
    expect(Location.watchPositionAsync).toHaveBeenCalledTimes(1);
  });

  test('waits for a good position and takes no old one', async () => {
    const services = await openDirections();
    await fix(5, 3_600_000);
    await fix(3000);
    await fix(400);
    expect(services.directions.state?.from).toBeUndefined();
    await fix(100);
    expect(services.directions.state?.from?.rough).toBe(false);
  });

  test('says that the best position after 8 seconds is rough', async () => {
    const services = await openDirections();
    await fix(3000);
    await fix(400);
    expect(services.directions.state?.from).toBeUndefined();
    await settle(8000);
    expect(services.directions.state?.from?.rough).toBe(true);
    expect(screen.getByText('Your location is rough')).toBeOnTheScreen();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  test('takes none that is more than 500 metres off', async () => {
    const services = await openDirections();
    await fix(3000);
    await settle(8000);
    expect(services.directions.state?.from).toBeUndefined();
    expect(screen.getByText('Precise location is off. Choose a start below.')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Search a room or building')).toBeOnTheScreen();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  test('stops looking once the student closes directions', async () => {
    await openDirections();
    await tapLabel('Close');
    expect(remove).toHaveBeenCalledTimes(1);
    await settle(8000);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  test('stops looking on another tab and starts again on the way back', async () => {
    await openDirections();
    await goToTab('Settings');
    expect(remove).toHaveBeenCalledTimes(1);
    await goToTab('Map');
    expect(Location.watchPositionAsync).toHaveBeenCalledTimes(2);
  });
});

test('a precise watch passes on no position from before it began', () => {
  const receive = jest.fn();
  const close = foregroundWatch(true, receive, jest.fn());
  const [, send] = jest.mocked(Location.watchPositionAsync).mock.lastCall!;
  const coords = { latitude: 37, longitude: -122, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null };
  send({ coords, timestamp: Date.now() - 3_600_000 });
  expect(receive).not.toHaveBeenCalled();
  send({ coords, timestamp: Date.now() - 2000 });
  expect(receive).toHaveBeenCalledTimes(1);
  close();
});

test('background, late registration and close remove precise watches', async () => {
  let change!: (state: AppStateStatus) => void;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    change = fn;
    return { remove: jest.fn() };
  });
  const close = foregroundWatch(true, jest.fn(), jest.fn());
  change('background');
  await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(1);
  change('active');
  await Promise.resolve();
  change('background');
  expect(remove).toHaveBeenCalledTimes(2);
  change('active');
  await Promise.resolve();
  close();
  expect(remove).toHaveBeenCalledTimes(3);
});
