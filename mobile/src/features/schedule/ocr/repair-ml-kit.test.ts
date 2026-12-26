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

it('keeps each word where it was, and splits the box of a joined one', () => {
  const at = (text: string, x: number, w: number) => ({ text, x, y: 0.5, w, h: 0.02 });
  const line = { ...at('Lec MWE9:20 AM', 0.1, 0.3), confidence: 1, words: [at('Lec', 0.1, 0.06), at('MWE9:20', 0.2, 0.14), at('AM', 0.36, 0.04)] };
  const { words } = repairMlKit({ ...readings.card, lines: [line] }).lines[0]!;
  expect(words.map((word) => [word.text, word.x.toFixed(2), word.w.toFixed(2)])).toEqual([
    ['Lec', '0.10', '0.06'],
    ['MWfr', '0.20', '0.06'],
    ['9:20', '0.26', '0.08'],
    ['AM', '0.36', '0.04'],
  ]);
  expect(words.every((word) => word.y === 0.5 && word.h === 0.02)).toBe(true);
});

const fix = (...texts: string[]) => {
  const lines = texts.map((text) => ({ ...readings.card.lines[0]!, text, words: [] }));
  return repairMlKit({ ...readings.card, lines }).lines[0]!.text;
};

it.each([
  ['MWE', 'MWfr'],
  ['MTWE 9:20 AM', 'MTWfr 9:20 AM'],
  ['TWE 9:20 AM', 'TWfr 9:20 AM'],
  ['MTuWE 9:20 AM', 'MTuWfr 9:20 AM'],
  ['TuE 9:20 AM', 'Tufr 9:20 AM'],
  ['M W E 9:20 AM', 'M W fr 9:20 AM'],
  ['M, E 9:20 AM', 'M, fr 9:20 AM'],
  ['T/Th/E 9:20 AM', 'T/Th/fr 9:20 AM'],
  ['CSE 101 - 01 LEC MWE 9:20AM-10:25AM', 'CSE 101 - 01 LEC MWfr 9:20AM-10:25AM'],
  ['WE', 'Wfr'],
  ['CSE 30 WE', 'CSE 30 Wfr'],
  ['WE 9:20 AM', 'Wfr 9:20 AM'],
  ['WE 1O:4O AM', 'Wfr 1O:4O AM'],
  ['WE at 9 am', 'Wfr at 9 am'],
  ['WE • 9:50 AM', 'Wfr • 9:50 AM'],
  ['9:20 AM - 10:25 AM WE', '9:20 AM - 10:25 AM Wfr'],
  ['MWE9:20 AM', 'MWfr 9:20 AM'],
  ['Lec Tu9:20 AM', 'Lec Tu 9:20 AM'],
  ['MoWeFr1O:40AM', 'MoWeFr 1O:40AM'],
  ['Ml0:4O AM', 'M l0:4O AM'],
  ['M 5:20OPM - 6:55OPM', 'M 5:20PM - 6:55PM'],
  ['M 5:20O pm', 'M 5:20 pm'],
  ['MATH 3OL Lecture', 'MATH 30L Lecture'],
  ['HIS 11OA', 'HIS 110A'],
])('repairs %s', (read, repaired) => {
  expect(fix(read)).toBe(repaired);
});

it.each([
  'HOW WE LEARN', "WE'RE OPEN", 'WE at Kresge', 'Hall WE 120', 'WE 10', 'OWE', 'WED 9:20 AM', 'We 2:40 PM', 'MOWE 9:20 AM',
  'MoWeFr 8:00AM', 'at9:20', 'MW|7:10 PM', 'Tue 9:20 AM', 'TUE 9:20 AM', 'ROOM E', 'MW Earth&Marine B206', 'Media Theater M110', 'HIS 190O', 'M 9:2O AM',
])('leaves %s alone', (text) => {
  expect(fix(text)).toBe(text);
});

it('takes WE for Wednesday next to MO or FR', () => {
  expect(fix('WE 9:20 AM', 'MO 9:20 AM')).toBe('WE 9:20 AM');
  expect(fix('WE 9:20 AM', 'WEFR 9:20 AM')).toBe('WE 9:20 AM');
  expect(fix('WE 9:20 AM', 'TUTH 9:20 AM')).toBe('Wfr 9:20 AM');
});

it('leaves a correct reading alone', () => {
  expect(repairMlKit(readings.untouched)).toEqual(readings.untouched);
});

it.each(['android', 'ios'] as const)('uses the platform reading on %s', async (os) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    const reader = new DevicePictureReader({ recognize: async () => readings.card });
    const reading = await reader.recognize('/cache/card.png');
    expect(reading.lines[1]?.text).toBe(os === 'android' ? 'MWfr 7:10 PM - 8:45 PM' : 'MWE 7:10 PM - 8:45 PM');
  } finally {
    platform.restore();
  }
});
