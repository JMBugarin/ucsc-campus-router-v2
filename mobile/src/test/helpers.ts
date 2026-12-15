import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { campusFromJson } from '@/lib/campus/campus-data';
import { HousingIndex, housingFromJson } from '@/lib/campus/housing';
import { termsFromJson } from '@/lib/campus/terms';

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

export const testTerms = termsFromJson(JSON.parse(data('holidays')));
