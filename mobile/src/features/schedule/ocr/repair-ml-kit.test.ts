import { Platform } from 'react-native';

import readings from '@/test/fixtures/mlkit-repairs.json';

import { DevicePictureReader } from './device-picture-reader';
import { needsReview, reasonsOf } from './parsed-row';
import { RecognizedText } from './recognized-text';
import { repairMlKit } from './repair-ml-kit';
import { parseSchedule } from './schedule-parser';

const rows = (name: keyof typeof readings) => parseSchedule(RecognizedText.fromJson(repairMlKit(readings[name]))).rows;

it.each([
  ['card', 'AM 16', [0, 2, 4]],
  ['table', 'PHYS 12', [2, 4]],
] as const)('restores Friday and asks to check the days on a %s', (name, course, days) => {
  const row = rows(name).find((r) => r.course === course)!;
  expect(row.days).toEqual(days);
  expect(needsReview(row)).toBe(true);
  expect(reasonsOf(row)).toEqual(['The days may be wrong.']);
});

it.each([
  ['monday', 'MUSC 12', [0], '16:00'],
  ['card', 'LIT 140', [4], '14:40'],
  ['afternoon', 'ASTR 5A', [0], '14:40'],
  ['evening', 'MUSC 130', [2], '17:20'],
  ['monday', 'MATH 30L', [2], '16:00'],
  ['history', 'HIS 110A', [0, 2], '09:50'],
] as const)('recovers %s row %s without guessing', (name, course, days, start) => {
  const row = rows(name).find((r) => r.course === course)!;
  expect(row).toMatchObject({ days, start });
  expect(needsReview(row)).toBe(false);
});

it('keeps each word where it was', () => {
  const [course] = repairMlKit(readings.history).lines;
  expect(course!.words.map((word) => word.text)).toEqual(['HIS', '110A']);
  expect(course!.words.map(({ x, y, w, h }) => [x, y, w, h])).toEqual(readings.history.lines[0]!.words.map(({ x, y, w, h }) => [x, y, w, h]));
});

const fix = (text: string) => repairMlKit({ ...readings.card, lines: [{ ...readings.card.lines[0]!, text, words: [] }] }).lines[0]!.text;

it.each([
  ['M 5:20OPM - 6:55OPM', 'M 5:20PM - 6:55PM'],
  ['M 5:20O pm', 'M 5:20 pm'],
  ['MATH 3OL Lecture', 'MATH 30L Lecture'],
  ['HIS 11OA', 'HIS 110A'],
])('repairs %s', (read, repaired) => {
  expect(fix(read)).toBe(repaired);
});

it.each(['MWE 9:20 AM', 'MWE9:20 AM', 'WHO ARE WE?', 'MoWeFr 8:00AM', 'at9:20', 'MW|7:10 PM', 'Media Theater M110', 'HIS 19O', 'HIS 190O', 'M 9:2O AM'])(
  'leaves %s alone',
  (text) => {
    expect(fix(text)).toBe(text);
  },
);

it('gives the words of a line the text of the line', () => {
  for (const line of Object.values(readings).flatMap((reading) => repairMlKit(reading).lines)) {
    expect(line.words.map((word) => word.text).join(' ')).toBe(line.text);
  }
});

it('leaves a correct reading alone', () => {
  expect(repairMlKit(readings.untouched)).toEqual({ ...readings.untouched, readsFAsE: true });
});

it.each(['android', 'ios'] as const)('uses the platform reading on %s', async (os) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    const reader = new DevicePictureReader({ recognize: async () => readings.history });
    const reading = await reader.recognize('/cache/card.png');
    expect([reading.readsFAsE, reading.lines[0]?.text]).toEqual(os === 'android' ? [true, 'HIS 110A'] : [false, 'HIS 11OA']);
  } finally {
    platform.restore();
  }
});
