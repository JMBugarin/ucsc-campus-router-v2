import { MapPrefs } from '@/lib/storage/prefs';

import { hoursAt } from '../../../../web/src/data/hours';
import { initialHours, placeHours } from '../../../../web/src/data/placeHours';
import { campusHours } from './refresh-hours';

const day = (iso: string) => Date.parse(iso + 'T20:00Z');
const start = day(initialHours.read);
const answer = (file: unknown) => jest.fn().mockResolvedValue({ ok: true, json: async () => file });

it('requests only the public file, once per day even after failure', async () => {
  const prefs = new MapPrefs({ 'hours.snapshot': '{' });
  const request = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({}) })
    .mockResolvedValueOnce({ ok: true, json: async () => initialHours });
  await campusHours.refresh(prefs, start, request);
  await campusHours.refresh(prefs, start + 86399999, request);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('https://jmbugarin.github.io/ucsc-campus-router-v2/data/hours.json', { credentials: 'omit', referrerPolicy: 'no-referrer' });
  expect(prefs.getString('hours.snapshot')).toBe('{');
  await campusHours.refresh(prefs, start + 86400000, request);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(prefs.getString('hours.snapshot')!)).toEqual(campusHours.state);
});

it('refuses a file from the future', async () => {
  const prefs = new MapPrefs({});
  await campusHours.refresh(prefs, start, answer({ ...initialHours, read: '2099-01-01', through: '2099-01-14' }));
  expect(prefs.getString('hours.snapshot')).toBeNull();
  expect(campusHours.state.read).toBe(initialHours.read);
});

it('remembers a closure after a restart, though the next file leaves the place out', async () => {
  const [gone, ...rest] = Object.keys(initialHours.places) as [string, ...string[]];
  const prefs = new MapPrefs({});
  const phone = () => {
    let app: { campusHours: typeof campusHours; placeHours: typeof placeHours };
    jest.isolateModules(() => {
      app = { ...jest.requireActual('./refresh-hours'), ...jest.requireActual('../../../../web/src/data/placeHours') };
    });
    return app!;
  };
  const first = phone();
  const fresh = Object.fromEntries(rest.map((id) => [id, { ...initialHours.places[id]!, through: undefined }]));
  const closed = { ...initialHours.places[gone]!, through: undefined, closed: true };
  await first.campusHours.refresh(prefs, day('2098-01-04'), answer({ read: '2098-01-04', through: '2098-01-17', places: { ...fresh, [gone]: closed } }));
  await first.campusHours.refresh(prefs, day('2098-01-06'), answer({ read: '2098-01-06', through: '2098-01-19', places: fresh }));
  const later = day('2098-01-06') + 3_600_000;
  expect(first.placeHours(gone, new Date(later))?.text).toBe('Temporarily closed');
  const second = phone();
  const request = jest.fn();
  await second.campusHours.refresh(prefs, later, request);
  expect(request).not.toHaveBeenCalled();
  expect(second.placeHours(gone, new Date(later))?.text).toBe('Temporarily closed');
});

it('keeps its own hours of a place that a newer file leaves out', async () => {
  const [kept, closed, ...rest] = Object.keys(initialHours.places) as [string, string, ...string[]];
  const places = Object.fromEntries([closed, ...rest].map((id) => [id, { ...initialHours.places[id]!, through: undefined, closed: true }]));
  const file = { read: '2099-01-01', through: '2099-01-14', places };
  await campusHours.refresh(new MapPrefs({}), day('2099-01-01'), answer(file));
  const now = new Date(initialHours.read + 'T20:00Z');
  expect(placeHours(kept, now)).toEqual(hoursAt(initialHours, kept, now));
  expect(placeHours(closed, new Date('2099-01-01T20:00Z'))?.text).toBe('Temporarily closed');
});

it('asks again after the clock of the phone went back', async () => {
  const request = jest.fn().mockResolvedValue({ ok: false });
  await campusHours.refresh(new MapPrefs({ 'hours.attempt': 86400000 * 400 }), 86400000 * 30, request);
  expect(request).toHaveBeenCalledTimes(1);
});
