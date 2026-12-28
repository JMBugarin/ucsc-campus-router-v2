import { OcrPage } from '@/test/ocr-pages';

import { tokensOf, typicalHeight, visualLines } from './layout';
import { withSeparators } from './separators';

function linesOf(...rows: string[]) {
  const page = new OcrPage();
  rows.forEach((text, i) => page.line(60, 100 + 60 * i, text));
  const tokens = tokensOf(page.build());
  return withSeparators(visualLines(tokens, typicalHeight(tokens)));
}
const textOf = (...rows: string[]) => linesOf(...rows).map((l) => l.text);

describe('days, times and rooms the phone joined', () => {
  it.each([
    ['F7:10 PM - 8:45 PM', 'F 7:10 PM - 8:45 PM'],
    ['Lec Tu9:20 AM - 10:25 AM', 'Lec Tu 9:20 AM - 10:25 AM'],
    ['MWE9:20 AM - 10:25 AM', 'MWE 9:20 AM - 10:25 AM'],
    ['MoWeFr1O:40AM - 11:45AM', 'MoWeFr 1O:40AM - 11:45AM'],
    ['Ml0:4O AM - 11:45 AM', 'M l0:4O AM - 11:45 AM'],
    ['FRI9:20 AM - 10:25 AM', 'FRI 9:20 AM - 10:25 AM'],
    ['MWF-2:40 PM - 3:45 PM', 'MWF - 2:40 PM - 3:45 PM'],
    ['TuTh 9:50 AM - 11:25 AMPorter Acad 144', 'TuTh 9:50 AM - 11:25 AM Porter Acad 144'],
    ['W 1 0:40 AM - 11:45 AM', 'W 10:40 AM - 11:45 AM'],
  ])('%s', (read, words) => {
    expect(textOf(read)).toEqual([words]);
  });
});

describe('a bar beside the days or the time', () => {
  it.each([
    ['MWF|9:20 AM - 10:25 AM', 'MWF | 9:20 AM - 10:25 AM'],
    ['MW |2:40 PM - 3:45 PM', 'MW | 2:40 PM - 3:45 PM'],
    ['MWI9:20 AM - 10:25 AM', 'MW | 9:20 AM - 10:25 AM'],
    ['MWF 1 9:20 AM - 10:25 AM', 'MWF | 9:20 AM - 10:25 AM'],
    ['MWF]12:00 PM - 1:05 PM', 'MWF | 12:00 PM - 1:05 PM'],
    ['FR|9:20 AM - 10:25 AM', 'FR | 9:20 AM - 10:25 AM'],
    ['W17:10 PM - 8:45 PM', 'W | 7:10 PM - 8:45 PM'],
    ['M|W|F|9:20 AM - 10:25 AM', 'M | W | F | 9:20 AM - 10:25 AM'],
    ['MIWIFI9:20 AM - 10:25 AM', 'M | W | F | 9:20 AM - 10:25 AM'],
    ['MWJF 9:20 AM - 10:25 AM', 'MW | F 9:20 AM - 10:25 AM'],
    ['M•Fe 2:40 PM - 3:45 PM', 'M | F • 2:40 PM - 3:45 PM'],
    ['MW 9:20 AM - 10:25 AMI Baskin Engr 152', 'MW 9:20 AM - 10:25 AM | Baskin Engr 152'],
    ['MW 9:20 AM - 10:25 AM1 Kresge Acad 3201', 'MW 9:20 AM - 10:25 AM | Kresge Acad 3201'],
    ['MW | 9:20 AM - 10:25 AM I Kresge Acad 3201', 'MW | 9:20 AM - 10:25 AM | Kresge Acad 3201'],
    ['WF[12:00 PM - 1:05 PM', 'WF | 12:00 PM - 1:05 PM'],
    ['Thi4:00 PM - 5:05 PM', 'Th | 4:00 PM - 5:05 PM'],
    ['M|W]|11:40 AM - 1:15 PM', 'M | W || 11:40 AM - 1:15 PM'],
    ['T|IR[1:20 PM - 2:25 PM', 'T || R | 1:20 PM - 2:25 PM'],
    ['MWF|l1:40 AM - 1:15 PM', 'MWF | l1:40 AM - 1:15 PM'],
    ['M/WI/F 7:10 PM - 8:45 PM', 'M/W || F 7:10 PM - 8:45 PM'],
    ['M+W+1:20 PM - 2:25 PM', 'M | W + 1:20 PM - 2:25 PM'],
  ])('%s', (read, words) => {
    expect(textOf(read)).toEqual([words]);
  });

  it.each([
    'W 12:00 PM - 1:05 PM',
    'W 11:40 AM - 1:15 PM',
    'TuTh 1l:40AM - l:15PM',
    'Th 5:20PM - | 6:25PM',
    'FRI: 9:20 AM - 10:25 AM',
    'M-F 9:20 AM - 10:25 AM',
    'WHO ARE WE?',
    'Media Theater M110',
    'SWIM 9:20 AM - 10:25 AM',
    'at9:20',
    'Lab T-1 9:20 AM - 10:25 AM',
    'MWF 9:20 AM - 10:25 AM 1 Main St Room 201',
    'MWF 9:20 AM - 10:25 AM I Street Hall 5',
  ])('is not seen in %s', (text) => {
    expect(textOf(text)).toEqual([text]);
  });

  it.each([
    ['W12:00 PM - 1:05 PM', 'W 12:00 PM - 1:05 PM'],
    ['W11:40 AM - 1:15 PM', 'W 11:40 AM - 1:15 PM'],
    ['W17:10 - 18:45', 'W 17:10 - 18:45'],
  ])('is not made from the 1 of a time: %s', (read, words) => {
    expect(linesOf(read, 'MWF | 9:20 AM - 10:25 AM')[0]).toMatchObject({ text: words });
    expect(linesOf(read)[0]!.tokens.every((t) => t.confidence === 1)).toBe(true);
  });

  it.each([
    ['Tul 9:50 AM - 11:25 AM', 'Tu | 9:50 AM - 11:25 AM'],
    ['MRI 9:20 AM - 10:25 AM', 'MR | 9:20 AM - 10:25 AM'],
    ['F1 10:40 AM - 11:45 AM', 'F | 10:40 AM - 11:45 AM'],
  ])('is only seen in the short word of %s on a page with bars before the time', (read, words) => {
    expect(textOf(read, 'MWF 1:20 PM - 2:25 PM')[0]).toBe(read);
    expect(textOf(read, 'MWFI 1:20 PM - 2:25 PM')[0]).toBe(words);
  });

  it.each([
    ['MIT 9:20 AM - 10:25 AM', 'M | T 9:20 AM - 10:25 AM'],
    ['MI W 9:20 AM - 10:25 AM', 'M | W 9:20 AM - 10:25 AM'],
    ['M | WIF 9:20 AM - 10:25 AM', 'M | W | F 9:20 AM - 10:25 AM'],
  ])('is only seen in the short word of %s on a page with bars between the days', (read, words) => {
    expect(textOf(read, 'MWF 1:20 PM - 2:25 PM')[0]).toBe(read);
    expect(textOf(read, 'MIWIF 1:20 PM - 2:25 PM')[0]).toBe(words);
  });

  it('is seen in two short words, as no page has two such names', () => {
    expect(textOf('MIW 9:20 AM - 10:25 AM', 'TIR 1:20 PM - 2:25 PM')).toEqual(['M | W 9:20 AM - 10:25 AM', 'T | R 1:20 PM - 2:25 PM']);
  });

  it.each(['TuTh | 9:50 AM - 11:25 AM', 'TuTh 9:50 AM - 11:25 AM | Thimann Lecture 003'])('is a 1 before the room beside %s, and is marked', (other) => {
    const [line] = linesOf('MW 9:20 AM - 10:25 AM 1 Kresge Acad 3201', other);
    expect(line!.text).toBe('MW 9:20 AM - 10:25 AM | Kresge Acad 3201');
    expect(line!.tokens.every((t) => t.confidence === 0)).toBe(true);
  });

  it('a 1 that fits both ways is the time on a page without bars if the days are apart from it', () => {
    const [line] = linesOf('MWF 12:40 PM - 3:45 PM');
    expect(line!.text).toBe('MWF 12:40 PM - 3:45 PM');
    expect(line!.tokens.every((t) => t.confidence === 1)).toBe(true);
  });

  it('a 1 that fits both ways is a bar on a page with bars, and is marked otherwise', () => {
    const read = 'MWF12:40 PM - 3:45 PM';
    const alone = linesOf(read)[0]!;
    const [besideBar] = linesOf(read, 'TuTh |9:50 AM - 11:25 AM');
    const [besideOne] = linesOf(read, 'Tu18:00 AM - 9:05 AM');
    expect([alone, besideBar, besideOne].map((l) => l!.text)).toEqual([
      'MWF 12:40 PM - 3:45 PM',
      'MWF | 2:40 PM - 3:45 PM',
      'MWF | 2:40 PM - 3:45 PM',
    ]);
    expect([alone, besideBar, besideOne].flatMap((l) => l!.tokens.map((t) => t.confidence))).toEqual(new Array(20).fill(0));
  });
});

describe('the words of a changed line', () => {
  const boxes = (text: string) => linesOf(text)[0]!.tokens.map((t) => [t.text, t.left, t.right]);

  it('lie over the characters they were read from', () => {
    expect(boxes('Lec MWI9:20 AM - 10:25 AM')).toEqual([
      ['Lec', 60, 96],
      ['MW', 108, 132],
      ['|', 132, 144],
      ['9:20', 144, 192],
      ['AM', 204, 228],
      ['-', 240, 252],
      ['10:25', 264, 324],
      ['AM', 336, 360],
    ]);
  });

  it('do not move when a mark was read as two', () => {
    expect(boxes('M|W]|11:40 AM')).toEqual([
      ['M', 60, 72],
      ['|', 72, 84],
      ['W', 84, 96],
      ['||', 96, 120],
      ['11:40', 120, 180],
      ['AM', 192, 216],
    ]);
  });

  it.each(['SU, T.', 'Lee, J. M.', 'M. Lee', 'T. Su', 'FR. Smith', 'R Carson'])('keep the name %s as one', (name) => {
    expect(boxes(`${name} MWF`)[0]).toEqual([name, 60, 60 + 12 * name.length]);
  });

  it.each(['M, W, F', 'Mon, Wed and Fri', 'M | W | F', 'Mon - Fri', 'M, W, E'])('keep the list %s as one', (list) => {
    expect(boxes(`Lec ${list} Staff`)).toEqual([
      ['Lec', 60, 96],
      [list, 108, 108 + 12 * list.length],
      ['Staff', 120 + 12 * list.length, 180 + 12 * list.length],
    ]);
  });

  it('make no list with a second reading of the same letter', () => {
    const page = new OcrPage().cells(100, { 56: 'TI', 60: 'F', 220: '9:20 AM - 10:25 AM' });
    expect(withSeparators(visualLines(tokensOf(page.build()), 24))[0]!.text).toBe('TI F 9:20 AM - 10:25 AM');
  });

  it('make no name and no list across two columns', () => {
    const page = new OcrPage().cells(100, { 60: 'W', 140: 'F.', 220: 'Smith' });
    const tokens = tokensOf(page.build());
    expect(withSeparators(visualLines(tokens, 24))[0]!.tokens.map((t) => t.text)).toEqual(['W', 'F.', 'Smith']);
  });
});
