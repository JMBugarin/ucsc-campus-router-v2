import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Meeting } from '@/features/schedule/meeting';
import { campusFromJson } from '@/lib/campus/campus-data';
import { asMap } from '@/lib/dart/json';
import { HousingIndex, housingFromJson } from '@/lib/campus/housing';
import { termsFromJson } from '@/lib/campus/terms';
import { utcMs } from '@/lib/time/tz-date-time';

export const repoRoot = join(__dirname, '../../..');

const data = (name: string) => readFileSync(join(repoRoot, 'mobile/assets/data', `${name}.json`), 'utf8');

/** A fixture copied from the Flutter tests (`app/test/fixtures`). */
export function fixture<T = Record<string, unknown>>(name: string): T {
  return JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as T;
}

/** The campus data and terms the app ships, read from the files. */
export const testCampus = campusFromJson({
  buildings: data('buildings'),
  rooms: data('rooms'),
  aliases: data('search_aliases'),
  floors: data('floors'),
});

export const testHousing = new HousingIndex(housingFromJson(data('housing')));

export const testTerms = termsFromJson(asMap(JSON.parse(data('holidays')), 'holidays'));

/** A class in the fall 2026 term, with defaults like the Flutter tests' `meeting()`. */
export const meeting = ({
  course = 'XYZ 10',
  component = 'Lecture',
  days = [0, 2, 4] as readonly number[],
  start = '14:40',
  end = '15:45',
  location = 'Kresge Acad 3201',
} = {}) => new Meeting({ course, component, days, start, end, location, startDate: '2026-09-24', endDate: '2026-12-04' });

/** Monday 2026-10-12, noon Pacific. */
export const mondayNoon = utcMs(2026, 10, 12, 19);
