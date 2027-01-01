import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse, ratio } from '@/test/contrast';
import { bikeCategories, categoryColors, type Category } from '@/theme/colors';

import { CATEGORY_COLOR } from '../../../web/src/design/tokens';

const { PNG } = jest.requireActual<{ PNG: { sync: { read: (png: Buffer) => { data: Buffer } } } }>('pngjs');

/** The colors of the opaque points of a picture, the most frequent first. */
function colorsOf(file: string): string[] {
  const { data } = PNG.sync.read(readFileSync(join(__dirname, '../../assets/images/map', file)));
  const count = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) continue;
    const color = `#${data.toString('hex', i, i + 3).toUpperCase()}`;
    count.set(color, (count.get(color) ?? 0) + 1);
  }
  return [...count].sort(([, a], [, b]) => b - a).map(([color]) => color);
}

const categories = Object.keys(categoryColors) as Category[];

it.each(categories.flatMap((c) => ['', '@2x', '@3x'].map((size) => [c, size] as const)))('the white icon of the marker pin-%s%s is at least 3:1', (category, size) => {
  const colors = colorsOf(`pin-${category}${size}.png`);
  expect(colors.slice(0, 2).sort()).toEqual([categoryColors[category], '#FFFFFF'].sort());
  expect(ratio('#FFFFFF', parse(categoryColors[category]).rgb)).toBeGreaterThanOrEqual(3);
});

it('only the landmark has another color than on the web, which has no bikes', () => {
  const web: Partial<Record<Category, string>> = CATEGORY_COLOR;
  expect(categories.filter((c) => categoryColors[c] !== web[c]?.toUpperCase())).toEqual(['landmark', ...bikeCategories]);
});
