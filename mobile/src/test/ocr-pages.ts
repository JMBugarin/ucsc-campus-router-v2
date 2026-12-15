import { readdirSync } from 'node:fs';

import { Box, RecognizedText, type RecognizedLine, type RecognizedWord } from '@/features/schedule/ocr/recognized-text';
import { compareNum, dartSort } from '@/lib/dart/sort';

import { fixture } from './helpers';

/** Builds a reading the way the phone returns it, a word at a time, with every character the same width. */
export class OcrPage {
  readonly width: number;
  readonly height: number;
  readonly charWidth: number;
  readonly textHeight: number;
  readonly lines: RecognizedLine[] = [];

  constructor({ width = 1200, height = 1600, charWidth = 12, textHeight = 24 } = {}) {
    this.width = width;
    this.height = height;
    this.charWidth = charWidth;
    this.textHeight = textHeight;
  }

  line(x: number, y: number, text: string, { confidence = 1 } = {}): this {
    return this.cells(y, new Map([[x, text]]), { confidence });
  }

  /** One line with text starting at each x. A Map keeps the order the cells were given in, as Dart's does. */
  cells(y: number, byX: ReadonlyMap<number, string> | Record<number, string>, { confidence = 1 } = {}): this {
    const entries: (readonly [number, string])[] =
      byX instanceof Map ? [...(byX as ReadonlyMap<number, string>)] : Object.entries(byX).map(([x, text]) => [Number(x), text] as const);
    const words: RecognizedWord[] = [];
    for (const [start, text] of entries) {
      let x = start;
      for (const w of text.split(' ').filter((w) => w !== '')) {
        words.push({ text: w, box: new Box(x, y, x + w.length * this.charWidth, y + this.textHeight) });
        x += (w.length + 1) * this.charWidth;
      }
    }
    if (words.length === 0) return this;
    this.lines.push({
      text: words.map((w) => w.text).join(' '),
      box: new Box(words[0]!.box.left, y, words[words.length - 1]!.box.right, y + this.textHeight),
      confidence,
      words,
    });
    return this;
  }

  build(): RecognizedText {
    return new RecognizedText(this.width, this.height, this.lines);
  }
}

export type ClassRow = {
  readonly nbr: string;
  readonly section: string;
  readonly component: string;
  readonly days: string;
  readonly t1: string;
  readonly t2: string;
  readonly room: string;
  readonly instructor: string;
  readonly d1: string;
  readonly d2: string;
};

export const classRow = (
  nbr: string,
  section: string,
  component: string,
  days: string,
  t1: string,
  t2: string,
  room: string,
  instructor: string,
  { d1 = '09/24/2026', d2 = '12/04/2026' } = {},
): ClassRow => ({ nbr, section, component, days, t1, t2, room, instructor, d1, d2 });

export type Course = { readonly code: string; readonly title: string; readonly rows: readonly ClassRow[]; readonly status: string };

export const course = (code: string, title: string, rows: readonly ClassRow[], { status = 'Enrolled' } = {}): Course => ({
  code,
  title,
  rows,
  status,
});

/** Invented courses, laid out as on the real page. */
export const sampleCourses: readonly Course[] = [
  course('XYZ 10', 'Sample Calculus', [
    classRow('20001', '01A', 'Discussion', 'Mo', '8:00AM', '9:05AM', 'Cowell Acad 113', 'To be Announced'),
    classRow('20002', '01', 'Lecture', 'MoWeFr', '2:40PM', '3:45PM', 'Kresge Acad 3201', 'Alex Example'),
  ]),
  course('ABC 20', 'Sample Systems', [
    classRow('20003', '01A', 'Discussion', 'Th', '8:30AM', '9:35AM', 'J Baskin Engr 156', 'To be Announced'),
    classRow('20004', '01', 'Lecture', 'TuTh', '9:50AM', '11:25AM', 'Earth&Marine B206', 'Pat Example'),
  ]),
];

const col = { nbr: 323.0, section: 373.0, component: 411.0, days: 486.0, room: 596.0, instructor: 689.0, dates: 796.0 };

type Piece = readonly [x: number, y: number, text: string];

/**
 * The MyUCSC class schedule page as the phone reads it: a menu down the left, then one table per course. `noise`
 * replaces what was read for a field of a class (keyed `field|nbr`), `headings` what was read for a heading word of
 * a table (keyed `table|word`; empty means not read), and `merge` reads neighbouring cells as one line.
 */
export function myUcscPage(
  courses: readonly Course[],
  {
    scale = 1,
    noise = {} as Record<string, string>,
    headings = {} as Record<string, string>,
    merge = false,
  } = {},
): OcrPage {
  const pieces: Piece[] = [];
  const put = (x: number, y: number, text: string) => pieces.push([x * scale, y * scale, text]);
  const n = (field: keyof ClassRow, r: ClassRow, text: string) => noise[`${field}|${r.nbr}`] ?? text;

  for (let i = 0; i < 4; i++) {
    const label = ['Enrollment', 'Class Search', 'Enrollment: Add Classes', 'Edit a Class'][i]!;
    const parts = label.split(' ');
    for (let j = 0; j < parts.length; j++) put(35 + 45.0 * j, 260 + 50.0 * i, parts[j]!);
  }
  let y = 441.0;
  courses.forEach((c, ci) => {
    const title = `${c.code} ${c.title}`.split(' ');
    for (let k = 0; k < title.length; k++) put(317 + 38.0 * k, y, title[k]!);
    for (const [text, x] of [
      ['Status', 317.0],
      ['Units', 499.0],
      ['Grading', 530.0],
      ['Grade', 679.0],
      ['Deadlines', 774.0],
    ] as const) {
      put(x, y + 29, text);
    }
    put(316, y + 50, c.status);
    put(454, y + 50, '5.00');
    put(530, y + 50, 'Graded');
    const hy = y + 82;
    for (const [text, x, dy] of [
      ['Class', 321.0, -7.0],
      ['Nbr', 327.0, 6.0],
      ['Section', 364.0, 0.0],
      ['Component', 410.0, 0.0],
      ['Days', 485.0, 0.0],
      ['&', 514.0, 0.0],
      ['Times', 524.0, 0.0],
      ['Room', 595.0, 0.0],
      ['Instructor', 688.0, 0.0],
      ['Start/End', 796.0, 0.0],
      ['Date', 846.0, 0.0],
    ] as const) {
      const read = headings[`${ci}|${text}`] ?? text;
      if (read !== '') put(x, hy + dy, read);
    }
    c.rows.forEach((r, k) => {
      const top = y + 107 + k * 34;
      put(col.nbr, top + 7, n('nbr', r, r.nbr));
      put(col.section, top + 7, n('section', r, r.section));
      put(col.component, top + 7, n('component', r, r.component));
      put(col.days, top, n('days', r, r.days));
      put(col.days + 46, top, n('t1', r, r.t1));
      put(col.days + 100, top + 5, '-');
      put(col.days, top + 14, n('t2', r, r.t2));
      const room = n('room', r, r.room).split(' ');
      let x = col.room;
      for (const part of room.slice(0, room.length - 1)) {
        put(x, top, part);
        x += 6.0 * part.length + 4;
      }
      put(col.room, top + 14, room[room.length - 1]!);
      const instructor = r.instructor.split(' ');
      put(col.instructor, top, instructor.length > 1 ? instructor.slice(0, instructor.length - 1).join(' ') : instructor[0]!);
      if (instructor.length > 1) put(col.instructor, top + 14, instructor[instructor.length - 1]!);
      put(col.dates - 1, top, n('d1', r, r.d1));
      put(col.dates + 62, top + 5, '-');
      put(col.dates, top + 14, n('d2', r, r.d2));
    });
    y += 107 + c.rows.length * 34 + 20;
  });
  for (let k = 0; k < 3; k++) put(810 + 45.0 * k, y + 20, ['Printer', 'Friendly', 'Page'][k]!);

  const page = new OcrPage({
    width: Math.round(1000 * scale),
    height: Math.round(y * scale + 100),
    charWidth: 6.2 * scale,
    textHeight: 9 * scale,
  });
  if (!merge) {
    for (const [x, py, text] of pieces) page.line(x, py, text);
    return page;
  }
  const sorted = dartSort([...pieces], (a, b) => compareNum(a[1], b[1]));
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    const byX = new Map<number, string>();
    while (j < sorted.length && sorted[j]![1] - sorted[i]![1] <= 8 * scale) {
      byX.set(sorted[j]![0], sorted[j]![2]);
      j++;
    }
    page.cells(sorted[i]![1], byX);
    i = j;
  }
  return page;
}

export type OcrFixture = {
  readonly name: string;
  readonly about: string;
  readonly reading: RecognizedText;
  readonly expected: {
    readonly problem: string | null;
    readonly notes: string[];
    readonly rows: Record<string, unknown>[];
  };
};

/** The readings recorded from real phones, in fixtures/ocr, in file name order. */
export function ocrFixtures(): OcrFixture[] {
  const files = readdirSync(`${__dirname}/fixtures/ocr`)
    .filter((f) => f.endsWith('.json'))
    .sort();
  return files.map((file) => {
    const name = file.replaceAll('.json', '');
    const json = fixture<{ about: string; reading: unknown; expected: OcrFixture['expected'] }>(`ocr/${name}`);
    return { name, about: json.about, reading: RecognizedText.fromJson(json.reading), expected: json.expected };
  });
}
