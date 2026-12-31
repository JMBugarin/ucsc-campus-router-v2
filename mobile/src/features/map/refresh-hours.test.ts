import { MapPrefs } from '@/lib/storage/prefs';

import { initialHours } from '../../../../web/src/data/placeHours';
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
