import * as Location from 'expo-location';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import type { AppServices } from '@/app-services';
import { openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { TestRig } from '@/test/rig';

jest.mock('@/features/driving/road-files', () => jest.requireActual<typeof import('@/test/roads')>('@/test/roads').roadFiles());
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
  Accuracy: { High: 4, Balanced: 3 },
}));

const noon = Date.parse('2027-01-11T12:00:00-08:00');
const minute = 60_000;
const library = [36.99572, -122.058931] as const;

beforeEach(() => {
  jest.useFakeTimers({ now: noon });
  jest.clearAllMocks();
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.watchPositionAsync).mockResolvedValue({ remove: jest.fn() });
  AppState.currentState = 'active';
});
afterEach(() => jest.restoreAllMocks());

const fix = async ([lat, lon]: readonly [number, number]) => {
  const [, receive] = jest.mocked(Location.watchPositionAsync).mock.lastCall!;
  await act(() => receive({
    coords: { latitude: lat, longitude: lon, accuracy: 8, altitude: null, altitudeAccuracy: null, heading: null, speed: 0 },
    timestamp: Date.now(),
  }));
  await settle(3000);
};
const open = (mode: string, more = {}) => openApp(new TestRig({ prefs: { directions_mode: mode, home_place: 'hilltop-apartments', ...more } }), 'map');
async function home(mode: string, more = {}) {
  const services = await open(mode, more);
  await tap(screen.getByRole('button', { name: 'Home' }));
  await fix(library);
  return services;
}
const shown = (pattern: RegExp) => screen.getAllByText(pattern).map((node) => String(node.props.children));
const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
const pass = async (services: AppServices, ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
    services.now.refresh();
    await jest.advanceTimersByTimeAsync(0);
  });
};

test.each(['walk', 'bus', 'bike', 'drive'])('leads home to Hilltop: %s', async (mode) => {
  const services = await home(mode);
  expect(services.directions.state).toMatchObject({ mode, to: { label: 'Hilltop Apartments' } });
  expect(services.directions.state?.route).toBeDefined();
  if (mode === 'drive') expect(screen.getByText(/Resident parking/)).toBeOnTheScreen();
  if (mode === 'bike') await tapText('OK');
  expect(screen.getByText(/ ETA/)).toBeOnTheScreen();
});

test.each(['walk', 'drive'])('the arrival moves on with the clock: %s', async (mode) => {
  const services = await home(mode);
  const { leave, arrive } = services.directions.state!.route!;
  const before = shown(/ ETA/);
  await pass(services, 3 * minute);
  expect(services.directions.state!.route!.arrive).toBe(arrive);
  const after = shown(/ ETA/);
  expect(after).not.toEqual(before);
  expect(after[0]).toContain(`${time(services.now.state + arrive - leave)} ETA`);
});

test('makes a new plan from the new position after five minutes', async () => {
  const services = await home('walk');
  await pass(services, 6 * minute);
  await fix([36.9905, -122.0585]);
  const { route, from } = services.directions.state!;
  expect(from?.point.lat).toBe(36.9905);
  expect(route!.leave).toBeGreaterThanOrEqual(noon + 6 * minute);
});

test('a visitor is not told to park where only residents may', async () => {
  const services = await openApp(new TestRig({ prefs: { directions_mode: 'drive' } }), 'map');
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), 'Hilltop Apartments');
  await settle();
  await tapText('Hilltop Apartments');
  await tapText('Directions');
  await fix(library);
  const { route } = services.directions.state!;
  expect(route!.steps.at(-1)!.text).toMatch(/^Arrive at Hilltop Apartments\. We don’t know/);
  expect(screen.getByText('We don’t know where visitors can park')).toBeOnTheScreen();
  expect(screen.queryByText(/Resident parking|No lot here|The sign at the lot/)).toBeNull();
  await tapLabel('Go to Hilltop Apartments');
  expect(services.driving.state?.route.allowed).toBe(false);
});

test('a bus that has left has no GO, and the next one takes its place', async () => {
  const services = await home('bus');
  const { leave } = services.directions.state!.route!;
  const looked = jest.mocked(Location.watchPositionAsync).mock.calls.length;
  await pass(services, leave - Date.now() - 25_000);
  expect(screen.getByLabelText('Go')).toBeOnTheScreen();
  await settle(30_000);
  expect(screen.queryByLabelText('Go')).toBeNull();
  expect(screen.queryByText(new RegExp(`Leave ${time(leave)}`))).toBeNull();
  expect(jest.mocked(Location.watchPositionAsync).mock.calls.length).toBeGreaterThan(looked);
  await fix(library);
  expect(services.directions.state!.route!.leave).toBeGreaterThan(leave);
  expect(screen.getByLabelText('Go')).toBeOnTheScreen();
});

test('expanded steps disappear when a bus from a fixed start expires', async () => {
  const services = await home('bus');
  const { directions } = services;
  await act(() => directions.start(directions.state!.from!, Date.now()));
  await settle(3000);
  await tapText('All steps');
  expect(screen.getByText('Hide steps')).toBeOnTheScreen();
  await settle(directions.state!.route!.leave - Date.now() + 1);
  expect(screen.queryByText('Hide steps')).toBeNull();
});

test('the steps come with GO, behind a button', async () => {
  await home('walk');
  expect(screen.queryByText('All steps')).toBeNull();
  await tapLabel('Go');
  expect(screen.queryByText('Hide steps')).toBeNull();
  await tapText('All steps');
  expect(screen.getByText('Hide steps')).toBeOnTheScreen();
  await tapLabel('End route');
  expect(screen.getByLabelText('Go')).toBeOnTheScreen();
});

test('says once that no rack is near, and never again if the student wants', async () => {
  const services = await home('bike');
  expect(screen.getAllByText('No bike rack nearby')).toHaveLength(2);
  await tapText('OK');
  expect(screen.queryByText('Don’t show again')).toBeNull();
  await tapLabel('Walk');
  await tapLabel('Bike');
  expect(screen.queryByText('Don’t show again')).toBeNull();
  await tapLabel('Close');
  await tap(screen.getByRole('button', { name: 'Home' }));
  await fix(library);
  await tapText('Don’t show again');
  expect(services.directions.warnsNoRack).toBe(false);
  await tapLabel('Close');
  await tap(screen.getByRole('button', { name: 'Home' }));
  await fix(library);
  expect(services.directions.state?.mode).toBe('bike');
  expect(screen.queryByText('Don’t show again')).toBeNull();
});

test('a ride to campus names its rack and shows the racks on the map', async () => {
  await open('bike');
  await tapText('McHenry Library');
  await tapText('Directions');
  await fix([36.963385, -122.058095]);
  expect(screen.getByText(/^Bike rack \d+ min from the door$/)).toBeOnTheScreen();
  expect(screen.queryByText('Don’t show again')).toBeNull();
  const marks = screen.getByTestId('source-places', { includeHiddenElements: true }).props.data.features as { properties: { kind: string } }[];
  expect(marks.some((mark) => mark.properties.kind === 'bike')).toBe(true);
});
