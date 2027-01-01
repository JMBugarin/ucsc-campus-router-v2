import { screen, within } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';

import { openApp, tap, tapText } from '@/test/app';
import { meeting } from '@/test/helpers';
import { TestRig } from '@/test/rig';

const next = /^Next: CSE 101/;
const rig = (now: string, location?: string) => new TestRig({
  stored: [meeting({ course: 'CSE 101', location })], now: Date.parse(now),
});

test.each(['2026-12-03T23:59:00-08:00', '2026-12-04T00:01:00-08:00'])('opens the next class across midnight at %s', async (now) => {
  const services = await openApp(rig(now), 'map');
  await tapText(next);
  expect(services.directions.state?.to.label).toMatch(/3201/);
});

test('has the final next after the last class', async () => {
  await openApp(rig('2026-12-05T00:01:00-08:00'), 'map');
  expect(screen.getByText(next)).toBeOnTheScreen();
});

test.each([
  ['2026-12-04T00:01:00-08:00', 'Next: CSE 101'],
  ['2026-12-03T23:59:00-08:00', 'Next: CSE 101 · Fri'],
  ['2026-09-10T12:00:00-07:00', 'Next: CSE 101 · Sep 25'],
])('says when the next class is at %s', async (now, label) => {
  await openApp(rig(now), 'map');
  expect(screen.getByText(label)).toBeOnTheScreen();
});

test('leads to the schedule while there is no class to go to', async () => {
  await openApp(new TestRig(), 'map');
  await tapText('Add classes');
  expect(screen.getByRole('tab', { name: 'Schedule', selected: true })).toBeOnTheScreen();
});

test('hides the next class after finals and offers to set home', async () => {
  await openApp(rig('2026-12-12T00:01:00-08:00'), 'map');
  expect(screen.queryByText(next)).toBeNull();
  await tapText('Set home');
  expect(screen.getByRole('button', { name: 'Housing', selected: true })).toBeOnTheScreen();
});

test('does not offer home as the start of the way home', async () => {
  const services = await openApp(new TestRig({ prefs: { home_place: 'college-nine-apartment-building-2' } }), 'map');
  await tap(screen.getByRole('button', { name: 'Home' }));
  expect(services.directions.state?.to.label).toMatch(/College Nine/);
  expect(screen.getByText('My location')).toBeOnTheScreen();
  expect(screen.queryByText('Home')).toBeNull();
});

test('never guesses an unknown room', async () => {
  await openApp(rig('2026-12-03T23:59:00-08:00', 'TBA'), 'map');
  expect(screen.getByText('Next: CSE 101 · Fri · Room unknown')).toBeOnTheScreen();
});

test('goes to a room of a building without a room list', async () => {
  const services = await openApp(rig('2026-12-03T23:59:00-08:00', 'Media Theater M110'), 'map');
  await tapText(next);
  expect(services.directions.state?.to.label).toMatch(/M110/);
});

describe.each([320, 360])('at %i points', (width) => {
  const [window, device] = [Dimensions.get('window'), Dimensions.get('screen')];
  afterEach(() => Dimensions.set({ window, screen: device }));
  const inPanel = () => within(screen.getByTestId('panel')).queryByText(next);

  test.each([[1, false], [3.57, true]])('text of size %d puts them in the panel: %s', async (fontScale, panel) => {
    Dimensions.set({ window: { width, height: 680, scale: 3, fontScale }, screen: device });
    const services = await openApp(rig('2026-12-03T23:59:00-08:00'), 'map');
    expect(screen.getAllByText(next).length).toBeGreaterThan(0);
    expect(inPanel() !== null).toBe(panel);
    await tapText(next);
    expect(services.directions.state?.to.label).toMatch(/3201/);
    expect(screen.queryByText(next)).toBeNull();
  });
});
