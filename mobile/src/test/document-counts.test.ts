import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoRoot, testCampus } from './helpers';

const document = (name: string) => readFileSync(join(repoRoot, 'docs', name), 'utf8');

it('the documents count the buildings and the recorded readings that are there', () => {
  const buildings = [...testCampus.buildings.values()];
  const curated = buildings.filter((b) => b.entrances.some((e) => e.kind !== 'approach'));
  const added = buildings.length - curated.length;
  expect(document('status.md')).toContain(`| Data | ${buildings.length} buildings and the 87 general-assignment classrooms. The ${curated.length} curated buildings`);
  expect(document('status.md')).toContain(`The ${added} from the campus map`);
  expect(document('web-app.md')).toContain(`(${curated.length} curated buildings with doors and room points, plus ${added} more`);

  const readings = readdirSync(join(__dirname, 'fixtures/ocr')).filter((name) => name.endsWith('.json'));
  expect(document('web-app.md')).toContain(`the app's ${readings.length} recorded readings`);
  expect(document('photo-import.md')).toContain(`the readings recorded from ${readings.length} pictures`);
});
