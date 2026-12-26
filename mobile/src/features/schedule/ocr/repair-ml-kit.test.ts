import { Platform } from 'react-native';

import readings from '@/test/fixtures/mlkit-repairs.json';

import { DevicePictureReader } from './device-picture-reader';
import { needsReview } from './parsed-row';
import { RecognizedText } from './recognized-text';
import { repairMlKit } from './repair-ml-kit';
import { parseSchedule } from './schedule-parser';

const rows = (name: keyof typeof readings) => parseSchedule(RecognizedText.fromJson(repairMlKit(readings[name]))).rows;

it.each([
  ['card', 'AM 16', [0, 2, 4]],
  ['table', 'PHYS 12', [2, 4]],
] as const)('restores Friday and requests review on a %s', (name, course, days) => {
  const row = rows(name).find((r) => r.course === course)!;
  expect(row.days).toEqual(days);
  expect(row.issues.has('unsureText')).toBe(true);
  expect(needsReview(row)).toBe(true);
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

it('partitions the joined word and keeps later word positions', () => {
  const [original, ...rest] = readings.monday.lines[1]!.words;
  const [day, time, ...tail] = repairMlKit(readings.monday).lines[1]!.words;
  expect(day).toEqual({ ...original, text: 'M', w: original!.w / 5 });
  expect(time).toEqual({ ...original, text: '4:00', x: day!.x + day!.w, w: original!.w - day!.w });
  expect(tail).toEqual(rest);
});

it('leaves WE alone without a time to the right on the same row', () => {
  const day = readings.table.lines[3]!;
  const time = readings.table.lines[5]!;
  const reply = { ...readings.table, lines: [day, { ...time, y: 0 }, { ...time, x: 0 }] };
  expect(repairMlKit(reply)).toEqual(reply);
});

it('leaves valid days, rooms and course suffixes alone', () => {
  expect(repairMlKit(readings.untouched)).toEqual(readings.untouched);
  const lines = ['MoWeFr 8:00AM', 'MO WE FR 8:00 AM', 'Hall WE 120', 'WE 102', 'HIS 190O', 'We 2:40 PM'].map(
    (text) => ({ ...readings.card.lines[0]!, text, words: [] }),
  );
  const reply = { ...readings.card, lines };
  expect(repairMlKit(reply)).toEqual(reply);
});

it.each(['android', 'ios'] as const)('uses the platform reading on %s', async (os) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    const reader = new DevicePictureReader({ recognize: async () => readings.card });
    const reading = await reader.recognize('/cache/card.png');
    expect(reading.lines[1]?.text).toBe(os === 'android' ? 'MWF 7:10 PM - 8:45 PM' : 'MWE 7:10 PM - 8:45 PM');
  } finally {
    platform.restore();
  }
});
