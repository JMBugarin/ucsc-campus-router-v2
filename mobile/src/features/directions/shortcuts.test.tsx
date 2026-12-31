import { screen } from 'expo-router/testing-library';
import { openApp, tapText } from '@/test/app';
import { meeting } from '@/test/helpers';
import { TestRig } from '@/test/rig';

const next = 'Next: CSE 101';
const rig = (now: string, location?: string) => new TestRig({
  stored: [meeting({ course: 'CSE 101', location })], now: Date.parse(now),
});

test.each(['2026-12-03T23:59:00-08:00', '2026-12-04T00:01:00-08:00'])('opens the next class across midnight at %s', async (now) => {
  const services = await openApp(rig(now), 'map');
  await tapText(next);
  expect(services.directions.state?.to.label).toMatch(/3201/);
});

test('hides the next class after quarter end and offers to set home', async () => {
  await openApp(rig('2026-12-05T00:01:00-08:00'), 'map');
  expect(screen.queryByText(next)).toBeNull();
  await tapText('Set home');
  expect(screen.getByRole('button', { name: 'Housing', selected: true })).toBeOnTheScreen();
});

test('never guesses an unknown room', async () => {
  await openApp(rig('2026-12-03T23:59:00-08:00', 'TBA'), 'map');
  expect(screen.getByText('Next: CSE 101 · Room unknown')).toBeOnTheScreen();
});
