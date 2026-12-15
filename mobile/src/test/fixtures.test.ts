import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoRoot } from './helpers';

const flutterFixtures = join(repoRoot, 'app/test/fixtures');
const files = ['golden_port.json', 'schedule_cases.json', ...readdirSync(join(__dirname, 'fixtures/ocr')).map((f) => `ocr/${f}`)];

describe.each(existsSync(flutterFixtures) ? files : [])('fixture %s', (file) => {
  it('is the one the Flutter tests use', () => {
    expect(readFileSync(join(__dirname, 'fixtures', file), 'utf8')).toBe(readFileSync(join(flutterFixtures, file), 'utf8'));
  });
});

it('has every Flutter fixture', () => {
  if (!existsSync(flutterFixtures)) return;
  expect(readdirSync(join(flutterFixtures, 'ocr')).sort()).toEqual(readdirSync(join(__dirname, 'fixtures/ocr')).sort());
});
