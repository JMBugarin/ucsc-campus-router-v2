import { MapPrefs } from '@/lib/storage/prefs';

import { hoursAt } from '../../../../web/src/data/hours';
import { initialHours, placeHours } from '../../../../web/src/data/placeHours';
import { campusHours } from './refresh-hours';

it('requests only the public file, once per day even after failure', async () => {
  const prefs = new MapPrefs({ 'hours.snapshot': '{' });
  const request = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({}) })
    .mockResolvedValueOnce({ ok: true, json: async () => initialHours });
  await campusHours.refresh(prefs, 0, request);
  await campusHours.refresh(prefs, 86399999, request);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('https://jmbugarin.github.io/ucsc-campus-router-v2/data/hours.json', { credentials: 'omit', referrerPolicy: 'no-referrer' });
  expect(prefs.getString('hours.snapshot')).toBe('{');
  await campusHours.refresh(prefs, 86400000, request);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(prefs.getString('hours.snapshot')!)).toEqual(initialHours);
});

it('keeps its own hours of a place that a newer file leaves out', async () => {
  const [kept, closed, ...rest] = Object.keys(initialHours.places) as [string, string, ...string[]];
  const places = Object.fromEntries([closed, ...rest].map((id) => [id, { ...initialHours.places[id]!, closed: true }]));
  const file = { read: '2099-01-01', through: '2099-01-14', places };
  await campusHours.refresh(new MapPrefs({}), 0, jest.fn().mockResolvedValue({ ok: true, json: async () => file }));
  const now = new Date(initialHours.read + 'T20:00Z');
  expect(placeHours(kept, now)).toEqual(hoursAt(initialHours, kept, now));
  expect(placeHours(closed, new Date('2099-01-01T20:00Z'))?.text).toBe('Temporarily closed');
});

it('asks again after the clock of the phone went back', async () => {
  const request = jest.fn().mockResolvedValue({ ok: false });
  await campusHours.refresh(new MapPrefs({ 'hours.attempt': 86400000 * 400 }), 86400000 * 30, request);
  expect(request).toHaveBeenCalledTimes(1);
});
