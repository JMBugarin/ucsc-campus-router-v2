import * as Location from 'expo-location';
import { AppState, type AppStateStatus } from 'react-native';
import { screen } from 'expo-router/testing-library';
import { openApp, tapText } from '@/test/app';
import { TestRig } from '@/test/rig';
import { foregroundWatch } from './location';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
  Accuracy: { High: 4, Balanced: 3 },
}));

afterEach(() => jest.restoreAllMocks());

test('only asks on demand and keeps the start picker after refusal', async () => {
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
  await openApp(new TestRig(), 'map');
  await tapText('McHenry Library');
  await tapText('Directions');
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await tapText('My location');
  expect(screen.getByText(/Location unavailable/)).toBeOnTheScreen();
  expect(screen.getByPlaceholderText('Search a room or building')).toBeOnTheScreen();
  expect(Location.watchPositionAsync).not.toHaveBeenCalled();
});

test('background, late registration and close remove precise watches', async () => {
  let change!: (state: AppStateStatus) => void;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    change = fn;
    return { remove: jest.fn() };
  });
  const remove = jest.fn();
  jest.mocked(Location.watchPositionAsync).mockResolvedValue({ remove });
  const close = foregroundWatch(true, jest.fn(), jest.fn());
  if (AppState.currentState !== 'active') change('active');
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
