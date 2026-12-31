import { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';
import { Directions, initialMode } from './planner';

test('manual choice survives restart and temporary exceptions', async () => {
  const prefs = new MapPrefs();
  const to = { label: 'Library', point: new GeoPoint(36.99572, -122.058931) };
  const first = new Directions(prefs);
  first.open(to);
  await first.choose('bus');
  const next = new Directions(prefs);
  next.open(to);
  const walk = { leave: 0, arrive: 300000, steps: [] };
  const bus = { ...walk, arrive: 180000 };
  expect(next.state?.mode).toBe('bus');
  expect(initialMode('bus', { walk, bus })).toBe('bus');
  expect(initialMode('bus', { walk: { ...walk, arrive: 299999 }, bus })).toBe('walk');
  expect(initialMode('bus', { walk })).toBe('walk');
  next.open(to);
  expect(next.state?.mode).toBe('bus');
  await next.choose('walk');
  first.open(to);
  expect(first.state?.mode).toBe('walk');
});
