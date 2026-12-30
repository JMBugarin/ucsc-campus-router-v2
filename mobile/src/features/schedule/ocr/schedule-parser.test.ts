import { DartRandom } from '@/lib/dart/random';
import { classRow, course, myUcscPage, OcrPage, ocrFixtures, sampleCourses } from '@/test/ocr-pages';

import { courseStatus } from './fields';
import { straighten, tokensOf, Token, typicalHeight, visualLines } from './layout';
import { needsReview, reasonsOf, type ParsedRow, type ParsedSchedule, type RowIssue } from './parsed-row';
import { Box, RecognizedText, type RecognizedLine } from './recognized-text';
import { parseSchedule } from './schedule-parser';

const parse = (page: OcrPage) => parseSchedule(page.build());
const str = (v: string | null) => (v === null ? 'null' : v);
const brief = (r: ParsedRow) =>
  `${r.course} | ${r.component} | [${r.days.join(', ')}] | ${str(r.start)}-${str(r.end)} | ${r.location}`;
const briefs = (s: ParsedSchedule) => s.rows.map(brief);
const reviewed = (s: ParsedSchedule) => s.rows.filter(needsReview);

/** What a row needs the student to know, leaving out what is only information (that no dates were shown). */
const issuesOf = (r: ParsedRow) => new Set([...r.issues].filter((i) => i !== 'noDates'));

/** A header-less table row: course, days, times, room, each in its own cell. */
const oneRow = (days: string, times: string, { room = 'BE 152', course = 'ART 20' } = {}) =>
  new OcrPage().cells(100, { 40: course, 250: days, 520: times, 900: room });

/** The text of a line that starts at each x. */
type Cells = Record<number, string>;

/** A table: its headings, then its rows. */
const table = (...rows: Cells[]) => parse(rows.reduce((page, cells, i) => page.cells(60 + 48 * i, cells), new OcrPage()));

const recognizedLine = (text: string, box: Box, rest: Partial<RecognizedLine> = {}): RecognizedLine => ({
  text,
  box,
  confidence: 1,
  words: [],
  ...rest,
});

describe('leveling a schedule photo', () => {
  function draw(slope: (y: number) => number, wide = 9, high = 22) {
    const lines: RecognizedLine[] = [];
    function cell(x: number, y: number, text: string) {
      const words = text.split(' ').map((word) => {
        const right = x + word.length * wide;
        const top = y + slope(y) * ((x + right) / 2);
        const box = new Box(x, top, right, top + high);
        x = right + wide;
        return { text: word, box };
      });
      const boxes = words.map((w) => w.box);
      const box = new Box(boxes[0]!.left, Math.min(...boxes.map((b) => b.top)), boxes.at(-1)!.right, Math.max(...boxes.map((b) => b.bottom)));
      lines.push({ text, box, confidence: 1, words });
    }
    const rowAt = (columns: number[]) => (y: number, ...cells: string[]) => cells.forEach((text, i) => cell(columns[i]!, y, text));
    return { lines, cell, rowAt, row: rowAt([40, 148, 247, 373, 625, 814]) };
  }
  const turned = (angle: number) => draw(() => Math.tan((angle * Math.PI) / 180));

  /** Each class of a page. One that the student must check ends with the reasons. */
  const read = (lines: readonly RecognizedLine[]) =>
    parseSchedule(new RecognizedText(1400, 3000, lines)).rows.map((r) =>
      [r.course, r.days.join(''), `${r.start}-${r.end}`, r.location, r.startDate, ...(needsReview(r) ? issuesOf(r) : [])]
        .filter((v) => v !== null)
        .join(' '),
    );

  function table(angle: number, teacher: string) {
    const { lines, cell, row } = turned(angle);
    cell(60, 100, 'HIS 115A - Sample Title');
    row(135.2, 'Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor');
    row(170.4, '32692', '01', 'Lecture', 'MoWeFr 9:20AM - 10:25AM', 'Kresge Acad 3201', teacher);
    row(195.7, '44075', '01', 'Lecture', 'Fr 5:20PM - 6:55PM', 'J Baskin Engr 156', 'Alex Example');
    return new RecognizedText(1400, 3000, lines);
  }

  for (const teacher of ['Pat Day', 'Pat Doe']) {
    it.each([1.06, -1.06])(`keeps both rooms with ${teacher} at %s degrees`, (angle) => {
      const page = table(angle, teacher);
      expect(parseSchedule(page).rows.map((r) => [r.start, r.location])).toEqual([
        ['09:20', 'Kresge Acad 3201'],
        ['17:20', 'J Baskin Engr 156'],
      ]);
    });
  }

  it.each([1, -1])('levels a page seen from the side, whose rows have different slopes (%s)', (side) => {
    const { lines, cell, row } = draw((y) => side * (0.06 - y / 10000));
    const courses = ['HIS 115A', 'CSE 30', 'MATH 19A', 'ECON 113', 'BME 160'];
    courses.forEach((course, i) => {
      const y = 100 + 130 * i;
      cell(60, y, `${course} - Sample Title`);
      row(y + 35, 'Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor');
      row(y + 70, '32692', '01', 'Lecture', 'MoWeFr 9:20AM - 10:25AM', 'Kresge Acad 3201', 'Pat Doe');
      row(y + 95, '44075', '02', 'Lecture', 'Fr 5:20PM - 6:55PM', 'J Baskin Engr 156', 'Alex Example');
    });
    expect(parseSchedule(new RecognizedText(1400, 3000, lines)).rows.map((r) => [r.course, r.start, r.location])).toEqual(
      courses.flatMap((course) => [
        [course, '09:20', 'Kresge Acad 3201'],
        [course, '17:20', 'J Baskin Engr 156'],
      ]),
    );
  });

  /** The page as an OCR gives it whose words follow only this part of the slope inside a line. */
  const withWordSlope = (part: number, lines: readonly RecognizedLine[]) =>
    lines.map((line) => ({
      ...line,
      words: line.words.map(({ text, box }) => {
        const top = line.box.centerY + part * (box.centerY - line.box.centerY) - 11;
        return { text, box: new Box(box.left, top, box.right, top + 22) };
      }),
    }));

  it('levels rows even when the words within each cell follow little of the slope', () => {
    const page = table(1.5, 'Pat Doe');
    const words = tokensOf(new RecognizedText(page.width, page.height, withWordSlope(0.1, page.lines)));
    const header = straighten(words)!.words.filter((t) => ['Section', 'Instructor'].includes(t.text));
    expect(Math.abs(header[0]!.centerY - header[1]!.centerY)).toBeLessThan(4);
  });

  function expectAlone(lines: readonly RecognizedLine[]) {
    const words = tokensOf(new RecognizedText(1400, 3000, lines));
    expect(words.map((t) => t.box)).toEqual(lines.flatMap((l) => (l.words.length > 0 ? l.words : [l]).map((w) => w.box)));
    expect(straighten(words)).toBeNull();
  }

  it('leaves a straight table alone', () => expectAlone(table(0, 'Pat Doe').lines));

  it('leaves a page alone if the words within its lines are level', () => expectAlone(withWordSlope(0, table(1.5, 'Pat Doe').lines)));

  it('leaves two lists side by side alone', () => {
    const { lines, cell } = draw(() => 0);
    for (let y = 100; y < 400; y += 30) {
      cell(40, y, 'CSE 30 TuTh 9:50AM - 11:25AM');
      cell(400, y + 12, 'Kresge Acad 3201 Alex Example');
    }
    expectAlone(lines);
  });

  it('leaves a few words alone', () => expectAlone(table(1.06, 'Pat Doe').lines.slice(1, 7)));

  it('leaves a long page alone if leveling would resize a word outside the sample', () => {
    const lines: RecognizedLine[] = [];
    const put = (y: (x: number) => number, ...at: number[]) => {
      const words = at.map((x, i) => ({ text: `T${lines.length}${i}`, box: new Box(x - 5, y(x) - 5, x + 5, y(x) + 5) }));
      lines.push(recognizedLine(words.map((w) => w.text).join(' '), words[0]!.box, { words }));
    };
    for (let r = 0; r < 32; r++) {
      const y = 80 + 19 * r;
      for (let x = 100; x <= 820; x += 48) put((at) => y + (0.06 - (0.12 * r) / 31) * (at - 460), x, x + 14);
      if (r % 4 === 3) put(() => y, 5000);
    }
    expectAlone(lines);
    const near = lines.filter((l) => l.box.right < 1000);
    expect(straighten(tokensOf(new RecognizedText(1400, 3000, near)))).not.toBeNull();
  });

  it('keeps every class of a week whose classes start later each day', () => {
    const { lines, cell } = draw(() => 0, 8, 20);
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const x = (day: number) => 32 + 380 * day;
    names.forEach((name, day) => cell(x(day), 30, name));
    cell(x(0), 96, 'CSE 30 Mo 8:00AM - 9:00AM Oakes 222');
    cell(x(1), 111, 'HIS 10 Tu 8:15AM - 9:15AM Thimann 101');
    cell(x(2), 126, 'ECON 113 We 8:30AM - 9:30AM Kresge Acad 3201');
    cell(x(3), 141, 'MATH 19A Th 8:45AM - 9:45AM Merrill Acad 102');
    cell(x(4), 156, 'BME 160 Fr 9:00AM - 10:00AM Cowell Acad 113');
    expectAlone(lines);
    expect(read(lines)).toEqual([
      'CSE 30 0 08:00-09:00 Oakes 222',
      'HIS 10 1 08:15-09:15 Thimann 101',
      'ECON 113 2 08:30-09:30 Kresge Acad 3201',
      'MATH 19A 3 08:45-09:45 Merrill Acad 102',
      'BME 160 4 09:00-10:00 Cowell Acad 113',
    ]);
  });

  it('uses the words as they are if leveling finds fewer classes', () => {
    const { lines, cell } = turned(-1.5);
    cell(40, 100, 'MATH 19A 8:00AM - 9:05AM Oakes 222');
    cell(510, 89, 'BME 160 TuTh 9:50AM - 11:25AM Cowell Acad 113');
    expect(read(lines)).toEqual(['BME 160 13 09:50-11:25 Cowell Acad 113', 'MATH 19A  08:00-09:05 Oakes 222 noDays']);
  });

  it('levels a page whose words split a class into two rows', () => {
    const { lines, cell, rowAt } = draw(() => Math.tan((4 * Math.PI) / 180), 8, 18);
    const row = rowAt([40, 187, 307, 472, 822, 1051]);
    cell(48, 100, 'HIS 115A - Sample Title');
    row(135, 'Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor');
    row(170, '32692', '01', 'Lecture', 'MoWeFr 9:20AM - 10:25AM', 'Kresge Acad 3201', 'Pat Doe');
    row(198, '44075', '01A', 'Discussion', 'Tu 5:20PM - 6:55PM', 'Oakes 222', 'Alex Example');
    expect(read(lines)).toEqual(['HIS 115A 024 09:20-10:25 Kresge Acad 3201', 'HIS 115A 1 17:20-18:55 Oakes 222']);
  });

  it('uses the words as they are if leveling loses a time', () => {
    const { lines, cell } = turned(0.8);
    const x = { Course: 40, Days: 160, Time: 230, Room: 380 };
    Object.entries(x).forEach(([name, left]) => cell(left, 100, name));
    const row = (y: number, course: string, days: string, start: string, end: string, room: string) => {
      cell(x.Course, y, course);
      cell(x.Days, y, days);
      cell(x.Time, y - 11, start);
      cell(x.Time, y + 11, end);
      cell(x.Room, y, room);
    };
    row(148, 'CSE 30', 'Fr', '9:20 AM -', '10:25 AM', 'Oakes 222');
    row(196, 'HIS 10', 'TuTh', '1:20 PM -', '2:55 PM', 'Thimann 101');
    expect(read(lines)).toEqual(['CSE 30 4 09:20-10:25 Oakes 222', 'HIS 10 13 13:20-14:55 Thimann 101']);
  });

  it.each([
    [1.06, 'Pat Doe', '', ''],
    [3.5, 'Pat Doe', ' unsureText', ''],
    [1.5, 'Pat Day', '', ''],
  ])('asks only about the rooms that leveling changes (%s degrees)', (angle, teacher, first, second) => {
    expect(read(table(angle, teacher).lines)).toEqual([
      `HIS 115A 024 09:20-10:25 Kresge Acad 3201${first}`,
      `HIS 115A 4 17:20-18:55 J Baskin Engr 156${second}`,
    ]);
  });

  it('keeps a class that leveling loses, to be checked', () => {
    const { lines, cell } = turned(1.5);
    cell(40, 100, 'CHEM 1B TuTh 9:50AM - 11:25AM Cowell Acad 113');
    cell(40, 126, 'CSE 30 MoWeFr 2:40PM - 3:45PM Merrill Acad 102');
    cell(510, 115, 'HIS 10 We 5:20PM - 6:55PM Merrill Acad 102');
    cell(510, 141, 'ECON 113 TuTh 9:50AM - 11:25AM Cowell Acad 113');
    expect(read(lines)).toEqual([
      'CHEM 1B 13 09:50-11:25 Cowell Acad 113',
      'HIS 10 2 17:20-18:55 Merrill Acad 102',
      'CSE 30 024 14:40-15:45 Merrill Acad 102 unsureText',
      'ECON 113 13 09:50-11:25 Cowell Acad 113 unsureText',
    ]);
  });

  it('keeps a class with a mark that leveling loses', () => {
    const { lines, cell } = draw(() => 0.003, 8, 20);
    const card = (x: number, y: number, ...text: string[]) => text.forEach((line, i) => cell(x, y + 30 * i, line));
    card(40, 155, 'CSE 30', 'Mo 9:50AM - 11:25AM', 'Merrill Acad 102');
    card(310, 165, 'CHEM 1B', 'Tu 8:00AM - 9:05AM', 'Kresge Acad 3201');
    card(580, 115, 'BME 160', 'We 8:00AM - 9:05AM', 'Kresge Acad 3201');
    card(850, 150, 'MATH 19A', 'Tu 1:20PM - 2:55PM', 'Kresge Acad 3201');
    expect(read(lines)).toContain('CHEM 1B 1 08:00-09:05 Merrill Acad 102 Kresge Acad 3201 guessedCourse');
  });

  it('keeps a class without a time that leveling loses', () => {
    const { lines, cell } = draw((y) => (y === 537 ? -0.0175 : y === 330 || y === 440 ? -0.025 : 0), 8, 25);
    const headings = 'Class Nbr Section Component Days & Times';
    cell(50, 110, 'My Class Schedule');
    cell(340, 330, headings);
    cell(640, 365, 'Tu 11:40AM - 1:15PM');
    cell(345, 440, 'MATH 19A - Sample Title');
    cell(50, 443, 'Drop Classes');
    cell(340, 537, headings);
    cell(345, 560, '15244');
    expect(read(lines)).toEqual([' 1 11:40-13:15  noCourse noRoom', 'MATH 19A  null-null  noTime noDays noRoom']);
  });

  it('shows a class without a time once', () => {
    const { lines, cell, row } = turned(1.5);
    const headings = ['Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor'];
    cell(60, 100, 'HIS 115A - Sample Title');
    row(135, ...headings);
    row(170, '32692', '01', 'Lecture', 'MoWeFr 9:20AM - 10:25AM', 'Kresge Acad 3201', 'Pat Doe');
    cell(60, 240, 'MATH 19A - Sample Title');
    row(275, ...headings);
    row(310, '15244', '02', 'Lecture', 'TBA', 'TBA', 'Staff');
    expect(read(lines)).toEqual(['HIS 115A 024 09:20-10:25 Kresge Acad 3201', 'MATH 19A  null-null TBA noTime noDays']);
  });

  it('keeps the correct leveled class once', () => {
    const { lines, cell } = draw(() => -0.015);
    cell(40, 106, 'CHEM 1B MoWeFr 9:20AM - 10:25AM Merrill Acad 102');
    cell(510, 123, 'CHEM 1B We 2:40PM - 3:45PM Merrill Acad 102');
    cell(510, 150, 'CHEM 1B Fr 5:20PM - 6:55PM Oakes 222');
    expect(read(lines)).toEqual([
      'CHEM 1B 024 09:20-10:25 Merrill Acad 102',
      'CHEM 1B 2 14:40-15:45 Merrill Acad 102',
      'CHEM 1B 4 17:20-18:55 Oakes 222',
    ]);
  });

  it('keeps the correct dates after leveling', () => {
    const { lines, rowAt } = turned(-1.5);
    const row = rowAt([40, 170, 400, 590]);
    row(100, 'Course', 'Days & Times', 'Room', 'Start/End Date');
    row(135, 'CSE 30', 'MoWeFr 9:20AM - 10:25AM', 'Oakes 222', '09/24/2026 - 10/30/2026');
    row(163, 'HIS 10', 'TuTh 1:20PM - 2:55PM', 'Thimann 101', '11/02/2026 - 12/04/2026');
    row(191, 'ECON 113', 'Fr 5:20PM - 6:55PM', 'Oakes 105', '09/24/2026 - 12/04/2026');
    for (const page of [lines, withWordSlope(0.1, lines)]) {
      const warning = page === lines ? '' : ' unsureText';
      expect(read(page)).toEqual([
        `CSE 30 024 09:20-10:25 Oakes 222 2026-09-24${warning}`,
        `HIS 10 13 13:20-14:55 Thimann 101 2026-11-02${warning}`,
        'ECON 113 4 17:20-18:55 Oakes 105 2026-09-24',
      ]);
    }
  });

  it('asks about a class that only leveling finds, unless the words inside its lines follow much of the slope', () => {
    const { lines, cell, rowAt } = turned(-1.5);
    const row = rowAt([40, 139, 220, 319, 544, 706]);
    cell(60, 100, 'HIS 115A - Sample Title');
    row(128, 'Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor');
    row(156, '32692', '01', 'Lecture', 'MoWeFr 9:20AM - 10:25AM', 'Kresge Acad 3201', 'Pat Doe');
    expect(read(withWordSlope(0.3, lines))).toEqual(['HIS 115A 024 09:20-10:25 Kresge Acad 3201']);

    const little = withWordSlope(0.1, lines);
    const [section, component] = [little[8]!, little[9]!];
    const joined = { ...section, text: '01 Lecture', words: [...section.words, ...component.words] };
    const oneLine = withWordSlope(0, lines).map((line, i) => (i === 10 ? lines[i]! : line));
    for (const page of [little, [...little.slice(0, 8), joined, ...little.slice(10)], oneLine]) {
      expect(read(page)).toEqual(['HIS 115A 024 09:20-10:25 Kresge Acad 3201 unsureText']);
    }
  });
});

describe('recorded OCR readings', () => {
  const keys = ['course', 'title', 'section', 'component', 'days', 'start', 'end', 'location', 'startDate', 'endDate'] as const;
  it.each(ocrFixtures().map((f) => [`${f.name}: ${f.about}`, f] as const))('%s', (_, f) => {
    const result = parseSchedule(f.reading);
    const want = f.expected;
    expect(result.problem).toBe(want.problem);
    expect(result.notes).toEqual(want.notes);
    expect(result.rows).toHaveLength(want.rows.length);
    want.rows.forEach((w, i) => {
      const got = result.rows[i]!;
      expect([`row ${i}`, Object.fromEntries(keys.map((k) => [k, got[k]]))]).toEqual([
        `row ${i}`,
        Object.fromEntries(keys.map((k) => [k, w[k]])),
      ]);
      expect([`issues of row ${i}`, [...got.issues].sort()]).toEqual([`issues of row ${i}`, w.issues]);
      expect([`review of row ${i}`, needsReview(got)]).toEqual([`review of row ${i}`, w.needsReview]);
      expect(got.confidence).toBeGreaterThanOrEqual(0);
      expect(got.confidence).toBeLessThanOrEqual(1);
    });
  });
});

describe('a MyUCSC page laid out like the real one', () => {
  const clean = [
    'MATH 10 | Discussion | [0] | 08:00-09:05 | Cowell Acad 113',
    'MATH 10 | Lecture | [0, 2, 4] | 14:40-15:45 | Kresge Acad 3201',
    'CSE 20 | Discussion | [3] | 08:30-09:35 | J Baskin Engr 156',
    'CSE 20 | Lecture | [1, 3] | 09:50-11:25 | Earth&Marine B206',
  ];

  it('is rebuilt row by row, with titles, sections and dates', () => {
    const result = parse(myUcscPage(sampleCourses));
    expect(result.notes).toEqual([]);
    expect(briefs(result)).toEqual(clean);
    expect(result.rows.map((r) => r.section)).toEqual(['01A', '01', '01A', '01']);
    expect(result.rows.map((r) => r.title)).toEqual(['Sample Calculus', 'Sample Calculus', 'Sample Systems', 'Sample Systems']);
    expect(new Set(result.rows.map((r) => `${str(r.startDate)}|${str(r.endDate)}`))).toEqual(new Set(['2026-09-24|2026-12-04']));
    expect(reviewed(result)).toEqual([]);
  });

  it('is read the same when the phone read neighbouring cells as one line', () => {
    const result = parse(myUcscPage(sampleCourses, { merge: true }));
    expect(briefs(result)).toEqual(clean);
    expect(reviewed(result)).toEqual([]);
  });

  it.each([0.6, 1.0, 1.7, 2.5])('is read the same at any size: scale %s', (scale) => {
    expect(briefs(parse(myUcscPage(sampleCourses, { scale })))).toEqual(clean);
  });

  it('a menu down the side and a footer are ignored', () => {
    const result = parse(myUcscPage(sampleCourses));
    expect(result.rows).toHaveLength(4);
    expect(result.notes).toEqual([]);
  });

  it('letters read for digits and a misspelt component are repaired without asking the student', () => {
    const result = parse(
      myUcscPage(sampleCourses, {
        noise: {
          'section|20003': 'O01A',
          'days|20002': 'M0WeFr',
          't1|20001': '8:OOAM',
          'd1|20004': 'O9/24/2O26',
          'component|20004': 'Lectre',
          'nbr|20001': '2000l',
        },
      }),
    );
    expect(briefs(result)).toEqual(clean);
    expect(result.rows[2]!.section).toBe('01A');
    expect(result.rows[3]!.startDate).toBe('2026-09-24');
    expect(reviewed(result)).toEqual([]);
  });

  it('a time with no hour is reported, not guessed, and the row is flagged', () => {
    const result = parse(myUcscPage(sampleCourses, { noise: { 't2|20002': ':45PM' } }));
    expect(result.rows).toHaveLength(4);
    const lecture = result.rows[1]!;
    expect(lecture.start).toBe('14:40');
    expect(lecture.end).toBeNull();
    expect(lecture.issues.has('noTime')).toBe(true);
    expect(needsReview(lecture)).toBe(true);
    expect(reasonsOf(lecture)[0]).toBe('No time was found.');
    expect(reviewed(result)).toEqual([lecture]);
  });

  it('a class number and section read as one word are split, and the row says so', () => {
    const result = parse(myUcscPage(sampleCourses, { noise: { 'nbr|20004': '2000401', 'section|20004': '' } }));
    expect(result.rows[3]!.section).toBe('01');
    expect(result.rows[3]!.issues.has('splitText')).toBe(true);
    expect(brief(result.rows[3]!)).toBe(clean[3]);
  });

  it('a dropped course is left out and said so', () => {
    const dropped = course(
      'DEF 30',
      'Sample Dropped',
      [classRow('20009', '01', 'Lecture', 'Tu', '9:00AM', '9:55AM', 'Soc Sci 2 075', 'Pat Example')],
      { status: 'Dropped' },
    );
    const result = parse(myUcscPage([sampleCourses[0]!, dropped]));
    expect(new Set(result.rows.map((r) => r.course))).toEqual(new Set(['MATH 10']));
    expect(result.notes).toEqual(['Skipped DEF 30 (dropped).']);
  });

  it('a table whose own title was not read does not take the title above', () => {
    const head = { 40: 'Section', 220: 'Days & Times', 700: 'Room' };
    const page = new OcrPage()
      .line(40, 100, 'CSE 30 - Sample Systems')
      .cells(160, head)
      .cells(220, { 40: '01', 220: 'MoWe 9:20 AM - 10:25 AM', 700: 'Kresge Acad 3201' })
      .line(40, 280, 'PHYS GA - Sample Physics')
      .cells(340, head)
      .cells(400, { 40: '01', 220: 'TuTh 1:20 PM - 2:55 PM', 700: 'Oakes 222' });
    expect(parse(page).rows.map((r) => [brief(r), needsReview(r)])).toEqual([
      ['CSE 30 |  | [0, 2] | 09:20-10:25 | Kresge Acad 3201', false],
      [' |  | [1, 3] | 13:20-14:55 | Oakes 222', true],
    ]);
  });

  it('one table, and three', () => {
    expect(parse(myUcscPage(sampleCourses.slice(0, 1))).rows).toHaveLength(2);
    const third = course('GHI 30', 'Sample Third', [
      classRow('20005', '01', 'Lecture', 'MoWeFr', '4:00PM', '5:05PM', 'Thim Lecture 003', 'Pat Example'),
    ]);
    const result = parse(myUcscPage([...sampleCourses, third]));
    expect(result.rows).toHaveLength(5);
    expect(brief(result.rows[result.rows.length - 1]!)).toBe('GHI 30 | Lecture | [0, 2, 4] | 16:00-17:05 | Thim Lecture 003');
  });

  it('a room number that fell into the instructor column goes back to its room', () => {
    const page = myUcscPage(sampleCourses);
    expect(briefs(parse(page))[0]).toContain('Cowell Acad 113');
    expect(parse(page).rows.every((r) => /\d/.test(r.location))).toBe(true);
  });

  describe('with a heading the phone did not read', () => {
    it('an Instructor heading that is missing is taken from the other tables, so names stay out of the rooms', () => {
      const result = parse(myUcscPage(sampleCourses, { headings: { '1|Instructor': '' } }));
      expect(briefs(result)).toEqual(clean);
      expect(reviewed(result)).toEqual([]);
    });

    it.each(['Koom', 'Rcom', ''])('a Room heading read as "%s" is taken from the other tables', (read) => {
      const result = parse(myUcscPage(sampleCourses, { headings: { '0|Room': read } }));
      expect(briefs(result)).toEqual(clean);
      expect(reviewed(result)).toEqual([]);
    });

    it('a Room heading read as another word is found between the times and the instructor, with one table', () => {
      const one = sampleCourses.slice(0, 1);
      const result = parse(myUcscPage(one, { headings: { '0|Room': 'Koom' } }));
      expect(briefs(result)).toEqual(briefs(parse(myUcscPage(one))));
      expect(result.rows.map((r) => r.location)).toEqual(['Cowell Acad 113', 'Kresge Acad 3201']);
    });

    it('Days & Times read with the ampersand stuck to Days is still the days and times column', () => {
      const result = parse(myUcscPage(sampleCourses, { headings: { '0|Days': 'Days&', '0|&': '' } }));
      expect(briefs(result)).toEqual(clean);
      expect(reviewed(result)).toEqual([]);
    });

    it('a menu word beside the first row is not taken for part of the heading', () => {
      const page = myUcscPage(sampleCourses).line(35, 551, 'Class');
      const result = parse(page);
      expect(briefs(result)).toEqual(clean);
      expect(reviewed(result)).toEqual([]);
    });

    it('a tilted heading that ends on the line of the first meeting still heads the next one', () => {
      const xs = [40, 180, 300, 460, 720, 900, 1150];
      const page = new OcrPage({ width: 1500, charWidth: 10 }).line(40, 100, 'CSE 30 - Sample Systems');
      const row = (y: number, ...cells: string[]) => cells.forEach((text, i) => page.line(xs[i]!, y + 0.0175 * xs[i]!, text));
      row(140, 'Class Nbr', 'Section', 'Component', 'Days & Times', 'Room', 'Instructor', 'Start/End Date');
      row(170, '20001', '01', 'Lecture', 'MoWeFr 8:00AM - 9:05AM', 'Thimann 101', 'Pat Kim', '09/24/2026 - 12/04/2026');
      row(210, '20002', '01A', 'Discussion', 'Tu 2:40PM - 3:45PM', 'Oakes 222', 'Sam Rivera', '09/24/2026 - 12/04/2026');
      const last = parse(page).rows.at(-1)!;
      expect([brief(last), last.startDate, last.endDate]).toEqual([
        'CSE 30 | Discussion | [1] | 14:40-15:45 | Oakes 222',
        '2026-09-24',
        '2026-12-04',
      ]);
    });

    it('a table laid out differently does not take columns from it', () => {
      const below = 1500.0;
      const page = myUcscPage(sampleCourses.slice(0, 1))
        .line(40, below, 'Course')
        .line(250, below, 'Days')
        .line(400, below, 'Time')
        .line(700, below, 'Location')
        .cells(below + 50, { 40: 'ART 20', 250: 'TuTh', 400: '9:50AM - 11:25AM', 700: 'BE 152' });
      const result = parse(page);
      expect(briefs(result)[result.rows.length - 1]).toBe('ART 20 |  | [1, 3] | 09:50-11:25 | BE 152');
      expect(result.rows).toHaveLength(3);
    });
  });
});

describe('days, times and rooms in the forms schedules use', () => {
  it.each(['9 A M - 10 A M', '9 AM - 10 AM', '9 a.m. - 10 a.m.', '9 A. M. - 10 A. M.'])('whole hours: %s', (time) => {
    const page = new OcrPage().line(40, 100, 'CSE 30').line(40, 140, `MWF ${time}`).line(40, 180, 'Classroom Unit 2');
    page.line(40, 260, 'MATH 19').line(40, 300, 'TuTh 1:20 PM - 2:55 PM').line(40, 340, 'Thimann 101');
    expect(parse(page).rows.map((r) => [r.course, r.days, r.start, r.end, r.location])).toEqual([
      ['CSE 30', [0, 2, 4], '09:00', '10:00', 'Classroom Unit 2'],
      ['MATH 19', [1, 3], '13:20', '14:55', 'Thimann 101'],
    ]);
  });

  it.each([
    ['M', [0]],
    ['Tu', [1]],
    ['W', [2]],
    ['Th', [3]],
    ['F', [4]],
    ['MWF', [0, 2, 4]],
    ['MW', [0, 2]],
    ['TuTh', [1, 3]],
    ['TTh', [1, 3]],
    ['MoWeFr', [0, 2, 4]],
    ['M W F', [0, 2, 4]],
    ['Tu Th', [1, 3]],
    ['Mon, Wed, Fri', [0, 2, 4]],
    ['Tue/Thu', [1, 3]],
    ['Tuesday', [1]],
    ['TUTH', [1, 3]],
  ])('days: %s', (text, want) => {
    const result = parse(oneRow(text, '1:20 PM - 2:25 PM'));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.days).toEqual(want);
    expect(needsReview(result.rows[0]!)).toBe(false);
  });

  it.each([
    ['8:00AM - 9:05AM', '08:00', '09:05'],
    ['1:20pm-2:25pm', '13:20', '14:25'],
    ['10:40 AM – 11:45 AM', '10:40', '11:45'],
    ['9:50 a.m. — 11:25 a.m.', '09:50', '11:25'],
    ['12:00 PM - 1:05 PM', '12:00', '13:05'],
    ['1:20 - 2:25 PM', '13:20', '14:25'],
    ['11:40 - 1:15 PM', '11:40', '13:15'],
    ['13:20 - 14:25', '13:20', '14:25'],
    ['08:00 – 09:35', '08:00', '09:35'],
    ['17:20-18:55', '17:20', '18:55'],
    ['9am-10:30am', '09:00', '10:30'],
    ['1:20 to 2:25 PM', '13:20', '14:25'],
  ])('12 and 24 hour times, with and without AM and PM, and any dash: %s', (text, start, end) => {
    const result = parse(oneRow('MWF', text));
    expect(result.rows).toHaveLength(1);
    expect([result.rows[0]!.start, result.rows[0]!.end]).toEqual([start, end]);
  });

  it.each([
    'Thimann 101',
    'Kresge 3201',
    'BE 152',
    'Baskin Engineering 152',
    'Kresge Acad 3201',
    'J Baskin Engr 156',
    'Earth&Marine B206',
    'Soc Sci 2 075',
    'Humanities Lecture Hall',
  ])('rooms as the schedule or a student writes them: %s', (room) => {
    const result = parse(oneRow('MWF', '1:20 PM - 2:25 PM', { room }));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.location).toBe(room);
    expect(result.rows[0]!.issues.has('noRoom')).toBe(false);
  });

  it('keeps instructor initials out of the time on a dated table', () => {
    const heads = { 40: 'Course', 122: 'Days', 180: 'Time', 346: 'Instructor', 476: 'Room', 690: 'Start/End Date' };
    const cells = { 40: 'AM 10', 122: 'TuTh', 180: '09:20 - 10:25', 346: 'PM Smith', 476: 'J Baskin Engr 156', 690: '09/24/2026 - 12/04/2026' };
    const { rows } = parse(new OcrPage().cells(60, heads).cells(100, cells));
    expect(rows.map((r) => [r.course, r.days, r.start, r.end, r.location, r.startDate, r.endDate, needsReview(r)])).toEqual([
      ['AM 10', [1, 3], '09:20', '10:25', 'J Baskin Engr 156', '2026-09-24', '2026-12-04', false],
    ]);
  });

  it.each(['09:20 - 10:25', '9:20 - 10:25'])('keeps TA initials after %s out of the time', (time) => {
    const heads = { 40: 'Course', 122: 'Days', 180: 'Time', 346: 'TA', 380: 'Room', 690: 'Start/End Date' };
    const cells = { 40: 'AM 10', 122: 'TuTh', 180: time, 346: 'PM', 380: 'J Baskin Engr 156', 690: '09/24/2026 - 12/04/2026' };
    const { rows } = parse(new OcrPage().cells(60, heads).cells(100, cells));
    expect(rows.map((r) => [r.course, r.days, r.start, r.end, r.location, r.startDate, r.endDate])).toEqual([
      ['AM 10', [1, 3], '09:20', '10:25', 'PM J Baskin Engr 156', '2026-09-24', '2026-12-04'],
    ]);
    expect(rows[0]!.issues.has('guessedTime')).toBe(time.startsWith('9'));
  });

  it.each([
    ['9:20 - 10:25 AM', '09:20', '10:25', 'AM Thimann 101', 'guessedTime'],
    ['9:20 AM - 10:25 PM', '09:20', '10:25', 'PM Thimann 101', 'correctedText'],
    ['9 AM - 10 AM', '09:00', null, 'AM Thimann 101', 'noTime'],
  ] as const)('leaves the room prefix when %s lacks a marked start or changes the range', (time, start, end, location, issue) => {
    const room = 310 + time.length * 12;
    const heads = { 40: 'Class', 180: 'Days', 300: 'Times', [room]: 'Location', [room + 200]: 'Instructor' };
    const cells = { 40: 'CSE 30', 180: 'TuTh', 300: time, [room]: 'Thimann 101', [room + 200]: 'Staff' };
    const { rows } = parse(new OcrPage().cells(60, heads).cells(100, cells));
    expect(rows.map((r) => [r.start, r.end, r.location])).toEqual([[start, end, location]]);
    expect(rows[0]!.issues.has(issue)).toBe(true);
  });

  it.each([
    ['11:40 AM - 1:15 PM', '11:40-13:15'],
    ['11:40 am - 1:15 pm', '11:40-13:15'],
    ['9 AM - 10 AM', '09:00-10:00'],
  ])('%s ends before a room close beside it', (time, expected) => {
    // An hour without minutes needs its AM inside the time column to be read as a clock.
    const gap = time === '9 AM - 10 AM' ? 20 : 10;
    const room = 300 + time.length * 12 + gap;
    const result = parse(
      new OcrPage()
        .cells(60, { 40: 'Class', 180: 'Days', 300: 'Times', [room]: 'Location', [room + 200]: 'Instructor' })
        .cells(100, { 40: 'CSE 30', 180: 'TuTh', 300: time, [room]: 'Thimann 101', [room + 200]: 'Staff' }),
    );
    expect(briefs(result)).toEqual([`CSE 30 |  | [1, 3] | ${expected} | Thimann 101`]);
    expect(issuesOf(result.rows[0]!)).toEqual(new Set());
  });

  it.each([
    [
      'the AM of an Applied Math class',
      { 40: 'Time', 206: 'Course', 288: 'Days', 346: 'Room' },
      { 40: '13:20 - 14:25', 206: 'AM 10', 288: 'TuTh', 346: 'Thimann 101' },
      'AM 10 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      "a teacher's initials",
      { 40: 'Course', 160: 'Days', 220: 'Time', 386: 'Instructor', 530: 'Room' },
      { 40: 'CSE 30', 160: 'TuTh', 220: '09:20 - 10:25', 386: 'PM Smith', 530: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 09:20-10:25 | Thimann 101',
    ],
  ])('a time ends before %s close beside it', (_, heads, cells, expected) => {
    const result = parse(new OcrPage().cells(60, heads).cells(100, cells));
    expect(briefs(result)).toEqual([expected]);
    expect(reviewed(result)).toEqual([]);
  });

  it.each(['Online', 'TBA', 'Remote Instruction', 'Zoom'])(
    'online and to-be-announced classes keep what the page says and need no room: %s',
    (room) => {
      const result = parse(oneRow('TuTh', '9:50 AM - 11:25 AM', { room }));
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]!.location).toBe(room);
      expect(needsReview(result.rows[0]!)).toBe(false);
    },
  );

  it('a class with no room on the page is kept, with the note that it has none', () => {
    const result = parse(new OcrPage().cells(100, { 40: 'ART 20', 250: 'MWF', 520: '1:20 PM - 2:25 PM' }));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.location).toBe('');
    expect(result.rows[0]!.issues.has('noRoom')).toBe(true);
    expect(needsReview(result.rows[0]!)).toBe(false);
  });
});

describe('a cell that does not start at its heading', () => {
  it('keeps its class if the number of the course is under the next heading', () => {
    const result = table(
      { 40: 'Course', 130: 'Days', 300: 'Time', 560: 'Room' },
      { 40: 'WRIT 113', 160: 'TuTh', 300: '1:20 PM - 2:25 PM', 560: 'Thimann 101' },
      { 40: 'CSE 30', 160: 'MWF', 300: '9:20 AM - 10:25 AM', 560: 'Oakes 222' },
    );
    expect(briefs(result)).toEqual([
      'WRIT 113 |  | [1, 3] | 13:20-14:25 | Thimann 101',
      'CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Oakes 222',
    ]);
    expect(reviewed(result)).toEqual([]);
  });

  it('leaves the hour of a time beside a room without a number', () => {
    const result = table(
      { 40: 'Course', 150: 'Room', 280: 'Time', 520: 'Days' },
      { 40: 'CSE 30', 150: 'Science 2', 280: '1:20 PM - 2:25 PM', 520: 'TuTh' },
      { 40: 'ART 20', 150: 'Music Room', 280: '9 AM - 10 AM', 520: 'MWF' },
    );
    expect(briefs(result)).toEqual([
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Science 2',
      'ART 20 |  | [0, 2, 4] | 09:00-10:00 | Music Room',
    ]);
  });

  it.each<[string, Cells, Cells, string]>([
    [
      'the number of a room under the next heading',
      { 40: 'Course', 150: 'Days', 260: 'Time', 500: 'Room', 640: 'Instructor' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM - 2:25 PM', 500: 'Soc Sci 2 075', 680: 'Kim' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Soc Sci 2 075',
    ],
    [
      'the number of a room under the days',
      { 40: 'Course', 150: 'Room', 280: 'Days', 400: 'Time' },
      { 40: 'CSE 30', 150: 'Science 2', 280: 'TuTh', 400: '1:20 PM - 2:25 PM' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Science 2',
    ],
    [
      'the number of a room beside an Applied Math class',
      { 40: 'Days', 160: 'Time', 460: 'Room', 680: 'Course' },
      { 40: 'TuTh', 160: '1:20 PM - 2:25 PM', 460: 'Crown Classroom 208', 700: 'AM 30' },
      'AM 30 |  | [1, 3] | 13:20-14:25 | Crown Classroom 208',
    ],
    [
      'the number of a course, and a section beside a room without a number',
      { 40: 'Course', 130: 'Room', 214: 'Section', 320: 'Days', 420: 'Time' },
      { 40: 'COWL 1', 130: 'Online', 214: '01', 320: 'TuTh', 420: '1:20 PM - 2:25 PM' },
      'COWL 1 |  | [1, 3] | 13:20-14:25 | Online',
    ],
    [
      'a long name of a day far left of the first heading',
      { 130: 'Days', 360: 'Time', 640: 'Course', 780: 'Room' },
      { 40: 'Monday,', 160: 'Wednesday', 360: '1:20 PM - 2:25 PM', 640: 'CSE 30', 780: 'Thimann 101' },
      'CSE 30 |  | [0, 2] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a heading that names no column',
      { 40: 'Course', 150: 'Days', 260: 'Time', 500: 'Units', 680: 'Room' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM - 2:25 PM', 500: '5', 600: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a note under a heading that names no column',
      { 40: 'Course', 150: 'Days', 260: 'Time', 520: 'Notes', 760: 'Room' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM - 2:25 PM', 520: 'Midterm Oct 30', 720: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'the number of a course, and a room beside a teacher without a heading',
      { 40: 'Course', 130: 'Days', 260: 'Time', 640: 'Room' },
      { 40: 'WRIT 113', 160: 'TuTh', 260: '1:20 PM - 2:25 PM', 510: 'Pat Kim', 640: 'Thimann 101' },
      'WRIT 113 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'the last of three days, and a teacher with an initial like a day',
      { 40: 'Time', 320: 'Instructor', 470: 'Days', 570: 'Course', 740: 'Room' },
      { 40: '1:20 PM - 2:25 PM', 320: 'Kim,', 392: 'R.', 470: 'M', 510: 'W', 550: 'F', 570: 'CSE 30', 740: 'Thimann 101' },
      'CSE 30 |  | [0, 2, 4] | 13:20-14:25 | Thimann 101',
    ],
    [
      'the last of three days under the next heading',
      { 40: 'Time', 330: 'Days', 430: 'Course', 600: 'Room' },
      { 40: '1:20 PM - 2:25 PM', 330: 'M', 370: 'W', 410: 'F', 430: 'CSE 30', 600: 'Thimann 101' },
      'CSE 30 |  | [0, 2, 4] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a teacher after two days, with an initial like a third one',
      { 40: 'Course', 180: 'Days', 246: 'Instructor', 440: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 180: 'M W', 264: 'F Smith', 440: '1:20 PM - 2:25 PM', 700: 'Thimann 101' },
      'CSE 30 |  | [0, 2] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a teacher after the days, with an initial like a day',
      { 40: 'Course', 200: 'Days', 420: 'Instructor', 640: 'Time', 900: 'Room' },
      { 40: 'CSE 30', 200: 'Tue', 420: 'A Friday', 640: '1:00 PM - 2:00 PM', 900: 'Thimann 101' },
      'CSE 30 |  | [1] | 13:00-14:00 | Thimann 101',
    ],
    [
      'a room left of a centred heading, with an initial first',
      { 80: 'Location', 300: 'Days', 400: 'Course', 560: 'Time' },
      { 40: 'J Baskin Engr 156', 300: 'TuTh', 400: 'CSE 30', 560: '1:20 PM - 2:25 PM' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | J Baskin Engr 156',
    ],
    [
      'a teacher close beside two days, with an initial like a third one',
      { 40: 'Course', 180: 'Days', 280: 'Instructor', 460: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 180: 'Mon Wed', 280: 'F Smith', 460: '1:20 PM - 2:25 PM', 700: 'Thimann 101' },
      'CSE 30 |  | [0, 2] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a teacher right at the next heading, with an initial like a third day',
      { 40: 'Course', 180: 'Days', 234: 'Instructor', 440: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 180: 'M W', 234: 'F Smith', 440: '1:20 PM - 2:25 PM', 700: 'Thimann 101' },
      'CSE 30 |  | [0, 2] | 13:20-14:25 | Thimann 101',
    ],
    [
      'days with wide spaces, close beside a section',
      { 40: 'Course', 150: 'Room', 330: 'Time', 590: 'Days', 725: 'Section' },
      { 40: 'CSE 30', 150: 'Thimann 101', 330: '1:20 PM - 2:25 PM', 590: 'Tue', 645: '&', 676: 'Thu', 725: '01' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room close beside a campus',
      { 40: 'Course', 150: 'Days', 260: 'Time', 500: 'Campus', 690: 'Room' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM - 2:25 PM', 500: 'Silicon Valley', 690: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'the number of a course under a heading of its own',
      { 40: 'Class #', 170: 'Section', 300: 'Subject', 430: 'Course', 560: 'Days', 680: 'Time', 940: 'Room' },
      { 40: '21248', 170: '01', 300: 'CSE', 442: '30', 560: 'TuTh', 680: '1:20 PM - 2:25 PM', 940: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'the PM of a start under the next heading',
      { 40: 'Course', 150: 'Days', 240: 'Start', 324: 'End', 430: 'Room', 590: 'Instructor' },
      { 40: 'CSE 30', 150: 'TuTh', 240: '1:20 PM', 336: '2:25 PM', 446: 'Soc Sci 2 075', 640: 'Kim' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Soc Sci 2 075',
    ],
    [
      'a room that starts beside the time',
      { 40: 'Course', 150: 'Days', 260: 'Time', 518: 'Room' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM - 2:25 PM', 480: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a teacher named like a day',
      { 40: 'Course', 180: 'Instructor', 330: 'Days', 420: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 180: 'Mo Salah', 330: 'TuTh', 420: '1:20 PM - 2:25 PM', 700: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a teacher named like the end of a time',
      { 40: 'Course', 122: 'Days', 180: 'Time', 346: 'Instructor', 476: 'Room' },
      { 40: 'CSE 30', 122: 'TuTh', 180: '09:20 - 10:25', 346: 'PM Smith', 476: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 09:20-10:25 | Thimann 101',
    ],
    [
      'a teacher named like the end of an afternoon time',
      { 40: 'Course', 122: 'Days', 180: 'Time', 346: 'Instructor', 476: 'Room' },
      { 40: 'CSE 30', 122: 'TuTh', 180: '13:20 - 14:25', 346: 'PM Smith', 476: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading',
      { 40: 'Course', 180: 'Days', 300: 'Time', 760: 'Room' },
      { 40: 'CSE 30', 180: 'TuTh', 300: '1:20 PM - 2:25 PM', 540: 'Nat Sci 2 Annex 103' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Nat Sci 2 Annex 103',
    ],
    [
      'a room far left of its heading, with a word right at the heading',
      { 40: 'Course', 160: 'Days', 280: 'Time', 740: 'Room' },
      { 40: 'CSE 30', 160: 'TuTh', 280: '1:20 PM - 2:25 PM', 600: 'Thimann', 740: 'Lecture', 880: '003' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann Lecture 003',
    ],
    [
      'a room far left of its heading, after a heading of two words',
      { 40: 'Course', 300: 'Days & Times', 760: 'Room' },
      { 40: 'CSE 30', 180: 'TuTh 1:20 PM - 2:25 PM', 560: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after days and a status',
      { 40: 'Course', 160: 'Time', 430: 'Days', 560: 'Status', 820: 'Room' },
      { 40: 'CSE 30', 160: '1:20 PM - 2:25 PM', 430: 'TuTh', 560: 'Open', 700: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a subject that ends like a number',
      { 40: 'Course', 180: 'Days', 300: 'Time', 640: 'Room' },
      { 40: 'POLI', 118: '20', 180: 'TuTh', 300: '1:20 PM - 2:25 PM', 540: 'Thimann 101' },
      'POLI 20 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a time of one word',
      { 40: 'Course', 180: 'Time', 500: 'Room', 760: 'Days' },
      { 40: 'CSE 30', 180: '13:20-14:25', 340: 'Thimann 101', 760: 'TuTh' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, beside a PM of its own',
      { 40: 'Course', 180: 'Days', 300: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 180: 'TuTh', 300: '1:20 PM - 2:25', 500: 'PM', 600: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a list of days',
      { 40: 'Course', 180: 'Days', 400: 'Section', 540: 'Time', 900: 'Room' },
      { 40: 'CSE 30', 180: 'Mon,', 250: 'Wed,', 320: 'Fri', 400: '01', 540: '1:20 PM - 2:25 PM', 800: 'Thimann 101' },
      'CSE 30 |  | [0, 2, 4] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after an end',
      { 40: 'Course', 150: 'Days', 260: 'Start', 380: 'End', 620: 'Room' },
      { 40: 'CSE 30', 150: 'TuTh', 260: '1:20 PM', 380: '2:25 PM', 500: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a room far left of its heading, after a course',
      { 40: 'Course', 330: 'Room', 560: 'Days', 680: 'Time' },
      { 40: 'CSE 30', 200: 'Thimann 101', 560: 'TuTh', 680: '1:20 PM - 2:25 PM' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a course far left of its heading',
      { 40: 'Time', 330: 'Days', 520: 'Course', 700: 'Room' },
      { 40: '1:20 PM - 2:25 PM', 320: 'TuTh', 420: 'CSE 30', 700: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
    [
      'a time of one word far left of its heading',
      { 94: 'Time', 330: 'Days', 460: 'Course', 640: 'Room' },
      { 40: '1:20PM-2:25PM', 330: 'TuTh', 460: 'CSE 30', 640: 'Thimann 101' },
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
    ],
  ])('is read whole: %s', (name, heads, cells, expected) => {
    const checkDays = /^(the last of three days|days with wide spaces, close beside a section)/.test(name);
    const result = table(heads, cells);
    expect(briefs(result)).toEqual([expected]);
    expect(issuesOf(result.rows[0]!)).toEqual(new Set(checkDays ? ['guessedDays'] : []));
  });

  it.each<Cells>([{ 40: 'CSE', 106: '30', 170: 'Systems' }, { 40: 'CSE30', 126: 'Systems' }])('leaves the title of a course beside it: %j', (course) => {
    const result = table(
      { 40: 'Course', 260: 'Days', 380: 'Time', 720: 'Room' },
      { ...course, 260: 'TuTh', 380: '1:20 PM - 2:25 PM', 620: 'Thimann 101' },
    );
    expect(result.rows.map((r) => [r.course, r.title, r.location])).toEqual([['CSE 30', 'Systems', 'Thimann 101']]);
  });

  it.each<[string, Cells, Cells]>([
    ['title', { 40: 'Course', 160: 'Title', 330: 'Units', 420: 'Days', 540: 'Time', 800: 'Room' }, { 160: 'Calculus', 366: '5' }],
    ['course', { 40: 'Course Title', 330: 'Units', 420: 'Days', 540: 'Time', 800: 'Room' }, { 142: 'Calculus', 366: '5' }],
  ])('leaves the units out of the %s', (_, heads, cells) => {
    const result = table(heads, { 40: 'CSE 30', ...cells, 420: 'MWF', 540: '9:20 AM - 10:25 AM', 800: 'Thimann 101' });
    expect(result.rows.map((r) => [r.course, r.title])).toEqual([['CSE 30', 'Calculus']]);
  });

  it('leaves out words that are left of all headings', () => {
    const result = table(
      { 330: 'Section', 430: 'Days & Times', 900: 'Room' },
      { 20: 'CSE 30 - Systems', 330: '02', 430: 'TuTh 1:20 PM - 2:25 PM', 800: 'Thimann 101' },
    );
    expect(result.rows.map((r) => [r.section, r.location])).toEqual([['02', 'Thimann 101']]);
  });

  it('keeps the number of a course beside the PM of a time', () => {
    const result = table(
      { 40: 'Days', 110: 'Time', 330: 'Course', 428: 'Room' },
      { 40: 'Tu', 110: '12:00 PM - 1:05 PM', 340: 'ECON 20', 440: 'Thimann 101' },
    );
    expect(briefs(result)).toEqual(['ECON 20 |  | [1] | 12:00-13:05 | Thimann 101']);
  });
});

describe('a row of a table without a course that can be read', () => {
  const heads = { 40: 'Course', 180: 'Days', 300: 'Time', 560: 'Room', 800: 'Instructor' };
  const morning = { 40: 'CSE 30', 180: 'MWF', 300: '9:20 AM - 10:25 AM', 560: 'Thimann 101', 800: 'Staff' };
  const evening = { 40: 'ART 20', 180: 'MWF', 300: '5:20 PM - 6:55 PM', 560: 'Science 2', 800: 'Li' };
  const online = { 40: 'CSE 12', 180: 'TBA', 300: 'TBA', 560: 'Online', 800: 'Staff' };
  const unread = { 40: '1b', 180: 'TuTh', 300: '1:20 PM - 2:25 PM', 560: 'Oakes 222', 800: 'Kim' };
  const unread2 = { 40: 'CHEM', 180: 'Fri', 300: '8:00 AM - 9:05 AM', 560: 'Kresge Acad 3201', 800: 'Ng' };
  const unread3 = { 40: 'MUSC', 180: 'Fri', 300: '1:20 PM - 2:25 PM', 560: 'Oakes 222', 800: 'Diaz' };
  const text = new Map<Cells, string>([
    [morning, 'CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Thimann 101'],
    [evening, 'ART 20 |  | [0, 2, 4] | 17:20-18:55 | Science 2'],
    [online, 'CSE 12 |  | [] | null-null | Online'],
    [unread, ' |  | [1, 3] | 13:20-14:25 | Oakes 222'],
    [unread2, ' |  | [4] | 08:00-09:05 | Kresge Acad 3201'],
    [unread3, ' |  | [4] | 13:20-14:25 | Oakes 222'],
  ]);

  it.each<[string, Cells[]]>([
    ['above the others', [unread, morning, evening]],
    ['between two others', [morning, unread, evening]],
    ['below the others', [morning, evening, unread]],
    ['beside another one', [morning, unread, unread2, evening]],
    ['with another one at the same time in the same room', [morning, unread, unread3, evening]],
    ['below a class without a time', [online, unread, evening]],
  ])('is a class to check, and changes no other: %s', (_, rows) => {
    const result = table(heads, ...rows);
    expect(briefs(result)).toEqual(rows.map((r) => text.get(r)));
    expect(result.rows.map((r) => r.issues.has('noCourse'))).toEqual(rows.map((r) => r === unread || r === unread2 || r === unread3));
    expect(result.notes).toEqual([]);
  });

  it.each<[string, Cells[], string[]]>([
    ['the days between two clocks', [{}, { 300: '1:20 PM -' }, { 40: '1b', 180: 'TuTh', 560: 'Oakes 222' }, { 300: '2:25 PM' }], [' |  | [1, 3] | 13:20-14:25 | Oakes 222']],
    ['the end above the start', [{ 420: '2:25 PM', 560: 'Oakes 222' }, { 40: '1b', 180: 'TuTh', 300: '1:20 PM -' }], [' |  | [1, 3] | null-null | Oakes 222']],
    [
      'a part of another row far below it',
      [{ 180: 'TuTh', 560: 'Oakes 222' }, {}, {}, { 300: '1:20 PM - 2:25 PM', 560: 'Science 2' }],
      ['CSE 30 |  | [1, 3] | null-null | Oakes 222', 'CSE 30 |  | [] | 13:20-14:25 | Science 2'],
    ],
  ])('is found on more than one line, with %s', (_, lines, expected) => {
    const result = table(heads, morning, ...lines);
    expect(briefs(result)).toEqual([text.get(morning), ...expected]);
    expect(result.rows.slice(1).every(needsReview)).toBe(true);
  });

  it('is left to the line reader if that finds a course', () => {
    const wrapped: Cells[] = [{ 40: '1b', 180: 'TuTh', 300: '1:20 PM -', 560: 'Oakes' }, { 300: '2:25 PM', 560: '222' }];
    const wrapped2: Cells[] = [{ 40: 'CHEM', 180: 'Fri', 300: '8:00 AM -', 560: 'Kresge Acad' }, { 300: '9:05 AM', 560: '3201' }];
    expect(briefs(table(heads, ...wrapped, ...wrapped2))).toEqual([text.get(unread), text.get(unread2)]);
    expect(briefs(table({ ...heads, 40: 'Kurs' }, morning, evening))).toEqual([text.get(morning), text.get(evening)]);
  });

  it('is read by its columns if the line reader finds no course either', () => {
    const result = table({ 40: 'Course', 180: 'Room', 400: 'Days', 520: 'Time' }, { 40: '1b', 180: 'Oakes 222', 400: 'TuTh', 520: '1:20 PM - 2:25 PM' });
    expect(briefs(result)).toEqual([text.get(unread)]);
  });

  it('is kept if the line reader leaves it out', () => {
    const result = table(
      { 100: 'Course', 240: 'Days', 360: 'Time', 640: 'Room' },
      { 4: 'CSE 30', 240: 'MWF', 360: '9:20 AM - 10:25 AM', 640: 'Thimann 101' },
      { 20: 'ART 20', 240: 'TuTh', 360: '10:40 AM - | 1:45 AM', 640: 'Oakes 222' },
    );
    expect(briefs(result)).toEqual([text.get(morning), ' |  | [1, 3] | null-null | Oakes 222']);
    expect(result.rows.map(needsReview)).toEqual([false, true]);
  });

  it('is read by its columns if the course and the time are on two lines', () => {
    const page = new OcrPage().cells(60, { 40: 'Class', 120: 'Time', 260: 'Days', 380: 'Room' });
    page.cells(108, { 40: 'CSE', 120: '9:20AM-', 380: 'Thimann' }).cells(138, { 40: '30', 120: '10:25AM', 260: 'MWF', 380: '101' });
    page.cells(198, { 40: 'ART', 120: '1:20PM-', 380: 'Oakes' }).cells(228, { 40: '20', 120: '2:25PM', 260: 'TuTh', 380: '222' });
    expect(briefs(parse(page))).toEqual([text.get(morning), 'ART 20 |  | [1, 3] | 13:20-14:25 | Oakes 222']);
  });

  it('is not joined to a class with its time on the next line', () => {
    const result = table(heads, unread, { 40: 'CSE 30', 180: 'Fri', 560: 'Thimann 101' }, { 300: '9:20 AM - 10:25 AM' });
    expect(briefs(result)).toEqual([text.get(unread), 'CSE 30 |  | [4] | 09:20-10:25 | Thimann 101']);
  });

  it('moves no word between two others', () => {
    const page = new OcrPage().cells(100, heads).cells(160, online).cells(222, { 560: 'Science' }).cells(280, { ...evening, 560: '2' });
    expect(briefs(parse(page.cells(400, unread)))).toEqual([text.get(online), text.get(evening), text.get(unread)]);
  });

  it('takes no word from the class above', () => {
    const page = new OcrPage().cells(60, heads).cells(108, { ...morning, 560: 'Thimann' }).cells(158, { 560: '101' });
    const result = parse(page.cells(204, { ...unread, 560: 'Oakes' }).cells(252, { 560: '222' }));
    expect(briefs(result)).toEqual([text.get(morning), text.get(unread)]);
  });

  it.each<[string, Cells, string]>([
    ['with a word for each day', { 180: 'M,', 240: 'W,', 290: 'F' }, '[0, 2, 4]'],
    ['with days that cannot be read', { 180: 'Ww' }, '[]'],
  ])('takes no line from a class above it that wraps, %s', (_, days, read) => {
    const page = new OcrPage().cells(60, heads).cells(110, { 40: 'CSE 30', ...days, 560: 'Thimann' }).cells(146, { 300: '9:20 AM - 10:25 AM', 560: '101' });
    expect(briefs(parse(page.cells(220, unread)))).toEqual([`CSE 30 |  | ${read} | 09:20-10:25 | Thimann 101`, text.get(unread)]);
  });

  it('leaves each class its time on the line above', () => {
    const page = new OcrPage().cells(60, heads).cells(110, { 300: '9:20 AM - 10:25 AM', 560: 'Thimann 101' }).cells(140, { 40: 'CSE 30', 180: 'MWF' });
    page.cells(172, { 300: '5:20 PM - 6:55 PM', 560: 'Science 2' }).cells(200, { 40: 'ART 20', 180: 'MWF' });
    expect(briefs(parse(page.cells(300, unread)))).toEqual([text.get(morning), text.get(evening), text.get(unread)]);
  });

  it('is not made of the last line of a class if a class above it has no days', () => {
    const page = new OcrPage().cells(60, heads).cells(108, { 40: 'CSE 30', 180: 'Ww', 560: 'Thimann' }).cells(150, { 300: '9:20 AM - 10:25 AM', 560: '101' });
    page.cells(204, { 40: 'ART 20', 180: 'MWF', 560: 'Science' }).cells(246, { 300: '5:20 PM - 6:55 PM', 560: '2' }).cells(300, unread);
    expect(briefs(parse(page))).toEqual(['CSE 30 |  | [] | 09:20-10:25 | Thimann 101', text.get(evening), text.get(unread)]);
  });

  it('is not made of the letter that is left of a PM', () => {
    const result = table(
      { 40: 'Course', 180: 'Days & Times', 560: 'Room', 800: 'Instructor' },
      { 290: '5:20 PM - 6:55', 560: 'Kresge Acad' },
      { 40: 'PHYS 183', 180: 'TuTh', 800: 'Ng' },
      { 290: 'M', 560: '3201' },
      {},
      { 40: '1b', 180: 'TuTh 1:20 PM - 2:25 PM', 560: 'Oakes 222', 800: 'Kim' },
    );
    expect(briefs(result)).toEqual(['PHYS 183 |  | [1, 3] | 17:20-18:55 | Kresge Acad 3201', text.get(unread)]);
  });

  it('takes no title and section for its course', () => {
    const result = table(
      { 40: 'Course', 226: 'Section', 330: 'Days', 450: 'Time', 760: 'Room' },
      { 40: '1b Calculus II', 220: '01', 330: 'TuTh', 450: '1:20 PM - 2:25 PM', 760: 'Oakes 222' },
      { 40: 'CSE 30', 220: '02', 330: 'MWF', 450: '9:20 AM - 10:25 AM', 760: 'Thimann 101' },
    );
    expect(briefs(result)).toEqual([text.get(unread), text.get(morning)]);
  });

  it('is left to the line reader if only a title and a section are under the headings', () => {
    const result = table(
      { 150: 'Course', 264: 'Section', 380: 'Days', 500: 'Time', 800: 'Room' },
      { 4: 'CSE 30', 122: 'Calculus', 264: '01', 380: 'MWF', 500: '9:20 AM - 10:25 AM', 800: 'Thimann 101' },
      { 44: 'ART 20', 142: 'Drawing', 264: '02', 380: 'TuTh', 500: '10:40 AM - | 1:45 AM', 800: 'Oakes 222' },
    );
    expect(briefs(result)).toEqual([text.get(morning), ' |  | [1, 3] | null-null | Oakes 222']);
  });

  it('takes no section for the number of its course', () => {
    const result = table(
      { 40: 'Course', 150: 'Section', 290: 'Days', 420: 'Time', 700: 'Room' },
      { 40: 'CSE 30', 150: '01', 290: 'MWF', 420: '9:20 AM - 10:25 AM', 700: 'Thimann 101' },
      { 40: 'CHEM', 150: '01A', 290: 'TuTh', 420: '1:20 PM - 2:25 PM', 700: 'Oakes 222' },
    );
    expect(briefs(result)).toEqual([text.get(morning), text.get(unread)]);
  });

  it.each<[string, Cells[]]>([
    ['on one line', [{ 180: 'Th', 300: '1:20 PM - 2:25 PM', 560: 'Oakes 222' }]],
    ['on two lines', [{ 180: 'Th', 300: '1:20 PM -', 560: 'Oakes' }, { 300: '2:25 PM', 560: '222' }]],
  ])('is a second time of the class above, to be checked: %s', (_, second) => {
    const result = table(heads, morning, ...second, evening);
    expect(briefs(result)).toEqual([text.get(morning), 'CSE 30 |  | [3] | 13:20-14:25 | Oakes 222', text.get(evening)]);
    expect(result.rows.map((r) => r.issues.has('guessedCourse'))).toEqual([false, true, false]);
  });

  it('is a second time of the class above, also if no time can be read', () => {
    const untimed = (cells: Cells) => ({ ...cells, 300: '' });
    const page = new OcrPage().cells(100, heads).cells(160, untimed(morning)).cells(222, { 180: 'Tu', 560: 'Oakes 222' });
    expect(briefs(parse(page.cells(280, untimed({ ...evening, 180: 'Fri' }))))).toEqual([
      'CSE 30 |  | [0, 2, 4] | null-null | Thimann 101',
      'CSE 30 |  | [1] | null-null | Oakes 222',
      'ART 20 |  | [4] | null-null | Science 2',
    ]);
  });

  it.each<[string, Cells]>([
    ['one time', { 40: 'Last updated 12/27/2026 9:41 PM' }],
    ['a day and one time', { 100: 'Last updated Sun, Dec 27, 2026, 9:41 PM' }],
    ['days', { 40: '1b', 180: 'TuTh', 800: 'Kim' }],
  ])('is named in a note if it has only %s', (_, cells) => {
    const result = table(heads, morning, cells);
    expect(briefs(result)).toEqual([text.get(morning)]);
    expect(result.notes).toEqual([`Couldn't read a row starting "${Object.values(cells).join(' ')}".`]);
  });

  it('is named in a note if only its class number and room can be read', () => {
    const cells = { 40: '20002', 200: '1b', 340: 'WwW', 460: '10:40 AM - | 1:45 AM', 760: 'Oakes 222' };
    const result = table(
      { 40: 'Class Nbr', 200: 'Course', 340: 'Days', 460: 'Time', 760: 'Room' },
      { 40: '20001', 200: 'CSE 30', 340: 'MWF', 460: '9:20 AM - 10:25 AM', 760: 'Thimann 101' },
      cells,
      { 40: '20003', 760: 'Science 2' },
    );
    expect(briefs(result)).toEqual([text.get(morning)]);
    expect(result.notes).toEqual([`Couldn't read a row starting "${Object.values(cells).join(' ')}".`]);
  });

  describe('under a course', () => {
    const numbers = { 40: 'Class Nbr', 180: 'Section', 290: 'Component', 430: 'Days & Times', 720: 'Room', 940: 'Instructor' };
    const lecture = { 40: '20001', 180: '01', 290: 'Lecture', 430: 'MoWeFr 9:20AM - 10:25AM', 720: 'Thimann 101', 940: 'Pat Kim' };
    const second = { 40: '20002', 180: '01', 290: 'Lecture', 430: 'TuTh 1:20PM - 2:25PM', 720: 'Oakes 222', 940: 'Pat Kim' };
    const read = 'CSE 30 | Lecture | [0, 2, 4] | 09:20-10:25 | Thimann 101';

    it('is a class of that course', () => {
      const result = table({ 40: 'CSE 30 - Sample Systems' }, numbers, lecture, { 430: 'Th 1:20PM - 2:25PM', 720: 'Oakes 222', 940: 'Pat Kim' }, { 40: '2026 Fall' });
      expect(briefs(result)).toEqual([read, 'CSE 30 |  | [3] | 13:20-14:25 | Oakes 222']);
      expect(reviewed(result)).toEqual([]);
    });

    it('is a class of that course if the headings are one space apart', () => {
      const cells: Cells[] = [{ 40: '20001', 136: 'Thimann 101', 290: 'MWF 9:20-10:25' }, { 136: 'Oakes 222', 290: 'TuTh 13:20-14:25' }];
      const result = table({ 40: 'CSE 30 - Sample Systems' }, { 40: 'Class # Room Days & Times' }, ...cells);
      expect(briefs(result)).toEqual([text.get(morning), 'CSE 30 |  | [1, 3] | 13:20-14:25 | Oakes 222']);
    });

    it('is not a class of the course above if its own title cannot be read', () => {
      const result = table({ 40: 'CSE 30 - Sample Systems' }, numbers, lecture, { 40: 'PHYS SC - Sample Physics' }, numbers, second);
      expect(briefs(result)).toEqual([read, ' | Lecture | [1, 3] | 13:20-14:25 | Oakes 222']);
      expect(result.rows.map((r) => r.issues.has('noCourse'))).toEqual([false, true]);
    });

    it('has the title between its headings and those above, also with a word like `Time`', () => {
      const page = new OcrPage().cells(60, numbers).cells(90, { 40: 'PHYS 5 - Time and Place' }).cells(150, numbers).cells(200, lecture);
      const result = parse(page.cells(250, { 40: 'PHYS SC - Sample Physics' }).cells(300, numbers).cells(350, second));
      expect(briefs(result)).toEqual(['PHYS 5 | Lecture | [0, 2, 4] | 09:20-10:25 | Thimann 101', ' | Lecture | [1, 3] | 13:20-14:25 | Oakes 222']);
    });

    it.each<[string, Cells[]]>([
      ['with a class number and a time on two lines', [{ ...lecture, 430: 'MoWeFr 9:20AM -' }, { 430: '10:25AM' }]],
      ['without a class number', [{ 290: 'Lecture', 430: 'MoWeFr 9:20AM - 10:25AM', 720: 'Thimann 101' }]],
    ])('is to be checked if the picture starts below the headings of its table: %s', (_, cells) => {
      const bar: Cells[] = [{ 180: '12', 430: 'Tue 9:41 AM' }, { 430: '12:05 PM' }, {}, {}];
      const result = table(...bar, ...cells, { 40: 'PHYS 5 - Sample Physics' }, numbers, second);
      expect(briefs(result)).toEqual([' | Lecture | [0, 2, 4] | 09:20-10:25 | Thimann 101', 'PHYS 5 | Lecture | [1, 3] | 13:20-14:25 | Oakes 222']);
      expect(result.rows.map((r) => r.issues.has('noCourse'))).toEqual([true, false]);
      expect(result.notes).toEqual([]);
    });

    it('is to be checked if it has no room', () => {
      const result = table({ 40: 'CSE 30 - Sample Systems' }, numbers, lecture, { 40: 'Advising hours', 430: 'MoWeFr 1:00PM - 5:00PM' });
      expect(briefs(result)).toEqual([read, 'CSE 30 |  | [0, 2, 4] | 13:00-17:00 | ']);
      expect(result.rows.map(needsReview)).toEqual([false, true]);
    });
  });
});

describe('the tables of MyUCSC', () => {
  const read = (...rows: [number, Cells][]) => parse(rows.reduce((page, [y, cells]) => page.cells(y, cells), new OcrPage({ width: 1400 })));
  const all = (s: ParsedSchedule) => s.rows.map((r) => [brief(r), r.section, r.title, needsReview(r)]);

  it('the shopping cart, with its field for a class number beside the headings', () => {
    const result = read(
      [60, { 40: 'Enter Class Nbr', 400: 'Class', 620: 'Days/Times', 820: 'Room', 1000: 'Instructor', 1160: 'Units', 1260: 'Status' }],
      [108, { 400: 'CSE 30-01', 620: 'MoWeFr', 820: 'Earth&Marine', 1000: 'Staff', 1160: '5.00' }],
      [138, { 400: '(20001)', 620: '9:20AM -', 820: 'B206' }],
      [168, { 620: '10:25AM' }],
      [216, { 400: 'CSE 30-01A', 620: 'Mo 3:30PM -', 820: 'Crown Clrm', 1000: 'Staff' }],
      [246, { 400: '(20002)', 620: '4:40PM', 820: '202' }],
    );
    expect(all(result)).toEqual([
      ['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Earth&Marine B206', '01', '', false],
      ['CSE 30 |  | [0] | 15:30-16:40 | Crown Clrm 202', '01A', '', false],
    ]);
  });

  it('a status after the room', () => {
    const result = read(
      [60, { 40: 'Class', 240: 'Days/Times', 620: 'Room', 860: 'Status' }],
      [108, { 40: 'CSE 30-01', 240: 'MoWe 5:20PM - 6:55PM', 620: 'Oakes 222', 860: 'Enrolled' }],
    );
    expect(all(result)).toEqual([['CSE 30 |  | [0, 2] | 17:20-18:55 | Oakes 222', '01', '', false]]);
  });

  it('the page to drop a class, with each heading in the middle of its column', () => {
    const result = read(
      [60, { 70: 'Class', 262: 'Description', 484: 'Days/Times', 714: 'Room', 858: 'Instructor', 1014: 'Units' }],
      [108, { 40: 'SOCY 1-01', 220: 'Intro Sociology', 460: 'MoWe 5:00PM -', 660: 'Media Theater', 840: 'A. Example', 1020: '5.00' }],
      [138, { 40: '(20003)', 220: '(Lecture)', 460: '6:45PM', 660: 'M110' }],
      [186, { 40: 'SOCY 1-01A', 220: 'Intro Sociology', 460: 'Mo 8:00AM -', 660: 'Eight Acad', 840: 'Staff' }],
      [216, { 40: '(20004)', 220: '(Discussion)', 460: '9:10AM', 660: '242' }],
    );
    expect(all(result)).toEqual([
      ['SOCY 1 | Lecture | [0, 2] | 17:00-18:45 | Media Theater M110', '01', 'Intro Sociology', false],
      ['SOCY 1 | Discussion | [0] | 08:00-09:10 | Eight Acad 242', '01A', 'Intro Sociology', false],
    ]);
  });

  it('the week on the first page, with the days, the time and the room in one cell', () => {
    const result = read(
      [60, { 142: 'Class', 378: 'Schedule' }],
      [108, { 100: 'CHEM 1A-01', 300: 'MoWeFr 12:00PM -' }],
      [138, { 100: 'LEC (20005)', 300: '1:05PM' }],
      [168, { 300: 'ClassroomUnit 002' }],
      [216, { 100: 'CLNI 80A-04', 300: 'TuTh 3:20PM -' }],
      [246, { 100: 'SEM (20006)', 300: '4:55PM' }],
      [276, { 300: 'Soc Sci 2 171' }],
      [306, { 300: 'Tu 7:10PM - 9:10PM' }],
      [336, { 300: 'Oakes 222' }],
    );
    expect(all(result)).toEqual([
      ['CHEM 1A | Lecture | [0, 2, 4] | 12:00-13:05 | ClassroomUnit 002', '01', '', false],
      ['CLNI 80A | Seminar | [1, 3] | 15:20-16:55 | Soc Sci 2 171', '04', '', false],
      ['CLNI 80A | Seminar | [1] | 19:10-21:10 | Oakes 222', '04', '', true],
    ]);
  });

  it('MyScheduler, with the subject and the number of a course in two columns', () => {
    const result = read(
      [60, { 40: 'Class #', 160: 'Status', 290: 'Section', 400: 'Subject', 510: 'Course', 610: 'Instructor', 830: 'Day(s) & Location(s)', 1160: 'Credits' }],
      [108, { 40: '20007', 160: 'Enrolled', 310: '01', 420: 'CSE', 530: '30', 610: 'Example, A', 780: 'TTh 7:10pm - 8:45pm -', 1180: '5' }],
      [138, { 780: 'J Bask Aud 101' }],
      [186, { 40: '20008', 160: 'Enrolled', 310: '02', 420: 'ART', 530: '20', 610: 'Example, B', 780: 'MWF 9:20am - 10:25am -', 1180: '5' }],
      [216, { 780: 'Oakes 222' }],
    );
    expect(all(result)).toEqual([
      ['CSE 30 |  | [1, 3] | 19:10-20:45 | J Bask Aud 101', '01', '', false],
      ['ART 20 |  | [0, 2, 4] | 09:20-10:25 | Oakes 222', '02', '', false],
    ]);
  });

  it('a table whose last headings were read only in the table above it', () => {
    const result = read(
      [40, { 40: 'SOCY 1 - Intro Sociology' }],
      [70, { 40: 'Class Nbr', 190: 'Section', 310: 'Component', 470: 'Days & Times', 800: 'Room', 1030: 'Instructor' }],
      [100, { 40: '20009', 190: '01', 310: 'Lecture', 470: 'TuTh 5:20PM - 6:55PM', 800: 'Thimann 101', 1030: 'Staff' }],
      [170, { 40: 'ART 20 - Drawing' }],
      [200, { 190: 'Section', 310: 'Component', 470: 'Days & Times' }],
      [230, { 40: '20010', 190: '01', 310: 'Lecture', 470: 'MoWe 2:40PM - 3:45PM', 820: 'Oakes 222', 1050: 'A. Example' }],
      [260, { 40: '20011', 190: '01A', 310: 'Discussion', 470: 'Fr 9:20AM - 10:25AM', 820: 'Crown Clrm 202', 1050: 'Staff' }],
    );
    expect(all(result)).toEqual([
      ['SOCY 1 | Lecture | [1, 3] | 17:20-18:55 | Thimann 101', '01', 'Intro Sociology', false],
      ['ART 20 | Lecture | [0, 2] | 14:40-15:45 | Oakes 222', '01', 'Drawing', false],
      ['ART 20 | Discussion | [4] | 09:20-10:25 | Crown Clrm 202', '01A', 'Drawing', false],
    ]);
  });

  it('rows with lines far apart and each cell in the middle', () => {
    const result = read(
      [60, { 400: 'Class', 620: 'Days/Times', 820: 'Room', 1000: 'Instructor', 1160: 'Units' }],
      [120, { 620: 'MoWe', 820: 'Media' }],
      [144, { 400: 'ART 20-01' }],
      [168, { 620: '5:20PM -', 820: 'Theater', 1000: 'A. Example' }],
      [192, { 400: '(20012)' }],
      [216, { 620: '6:55PM', 820: 'M110' }],
      [276, { 620: 'TuTh', 820: 'Physical' }],
      [300, { 400: 'CSE 30-02' }],
      [324, { 620: '1:20PM -', 820: 'Sciences', 1000: 'Staff' }],
      [348, { 400: '(20013)' }],
      [372, { 620: '2:55PM', 820: '110' }],
    );
    expect(all(result)).toEqual([
      ['ART 20 |  | [0, 2] | 17:20-18:55 | Media Theater M110', '01', '', false],
      ['CSE 30 |  | [1, 3] | 13:20-14:55 | Physical Sciences 110', '02', '', false],
    ]);
  });

  it('a second time beside the second line of its class', () => {
    const result = read(
      [60, { 142: 'Class', 378: 'Schedule' }],
      [108, { 300: 'TuTh 3:20PM - 4:55PM' }],
      [138, { 100: 'CLNI 80A-04', 300: 'Soc Sci 2 171' }],
      [168, { 100: 'SEM (20014)', 300: 'Tu 7:10PM - 9:10PM' }],
      [198, { 300: 'Oakes 222' }],
    );
    expect(all(result)).toEqual([
      ['CLNI 80A | Seminar | [1, 3] | 15:20-16:55 | Soc Sci 2 171', '04', '', false],
      ['CLNI 80A | Seminar | [1] | 19:10-21:10 | Oakes 222', '04', '', true],
    ]);
  });

  it('times under a heading that was read without its last words', () => {
    const result = read(
      [60, { 40: 'Class #', 160: 'Status', 290: 'Section', 400: 'Subject', 510: 'Course', 830: 'Day(s)' }],
      [108, { 40: '20015', 160: 'Enrolled', 310: '01', 420: 'CSE', 530: '30', 780: 'TTh 7:10pm - 8:45pm -' }],
      [138, { 780: 'J Bask Aud 101' }],
    );
    expect(all(result)).toEqual([['CSE 30 |  | [1, 3] | 19:10-20:45 | J Bask Aud 101', '01', '', false]]);
  });

  it('a page with its second heading misread', () => {
    const result = read(
      [60, { 142: 'Class', 378: 'chedule' }],
      [108, { 100: 'CHEM 1A-01', 300: 'MoWeFr 12:00PM -' }],
      [138, { 100: 'LEC (20016)', 300: '1:05PM' }],
      [168, { 300: 'ClassroomUnit 002' }],
    );
    expect(all(result)).toEqual([['CHEM 1A | Lecture | [0, 2, 4] | 12:00-13:05 | ClassroomUnit 002', '01', '', false]]);
  });

  it('titles that end like a class', () => {
    const result = read(
      [60, { 40: 'Class', 400: 'Days/Times', 760: 'Room' }],
      [108, { 40: 'BIOL 20 DNA', 400: 'MoWe 5:20PM - 6:55PM', 760: 'Thimann 101' }],
      [156, { 40: 'MUSC 80 Choir (Honors)', 400: 'TuTh 1:20PM - 2:55PM', 760: 'Oakes 222' }],
    );
    expect(result.rows.map((r) => [r.title, r.component])).toEqual([
      ['DNA', ''],
      ['Choir (Honors)', ''],
    ]);
  });

  it('asks for the course when its headings were not read and a title is above them', () => {
    const page = (subject: string, course: string) =>
      read(
        [20, { 40: 'ECE 101 Intro Electronics' }],
        [60, { 40: 'Class #', 160: 'Status', 290: 'Section', 400: subject, 510: course, 610: 'Instructor', 830: 'Day(s) & Location(s)' }],
        [108, { 40: '20017', 160: 'Enrolled', 310: '01', 420: 'CSE', 530: '30', 610: 'Example, A', 780: 'TTh 7:10pm - 8:45pm - Oakes 222' }],
      );
    expect(all(page('Subject', 'Course')).map((r) => [r[0], r[3]])).toEqual([['CSE 30 |  | [1, 3] | 19:10-20:45 | Oakes 222', false]]);
    expect(all(page('Sul', 'Cou')).map((r) => r[3])).toEqual([true]);
    const list = read(
      [20, { 40: 'ECE 101 Intro Electronics' }],
      [60, { 40: 'Class Nbr', 190: 'Section', 310: 'Component', 470: 'Days & Times', 800: 'Room', 1030: 'Notes' }],
      [108, { 40: '20018', 190: '01', 310: 'Lecture', 470: 'TuTh 5:20PM - 6:55PM', 800: 'Oakes 222' }],
    );
    expect(all(list).map((r) => [r[0], r[3]])).toEqual([['ECE 101 | Lecture | [1, 3] | 17:20-18:55 | Oakes 222', false]]);
  });

  it('a list with the menu of the page on its left', () => {
    const list = (above: Cells) =>
      all(
        read(
          [60, above],
          [120, { 20: 'Drop Classes', 400: 'Class Nbr', 550: 'Section', 670: 'Days & Times', 1000: 'Room' }],
          [170, { 400: '20019', 550: '01', 670: 'TuTh 9:50AM - 11:25AM', 1000: 'Oakes 222' }],
        ),
      );
    expect(list({ 20: 'Class Schedule', 280: '>', 400: 'CSE 30 - Prog Abs: Python' })).toEqual([
      ['CSE 30 |  | [1, 3] | 09:50-11:25 | Oakes 222', '01', 'Prog Abs: Python', false],
    ]);
    expect(list({ 40: 'Two of the next classes from CSE 101 moved to another room' })).toEqual([
      [' |  | [1, 3] | 09:50-11:25 | Oakes 222', '01', '', true],
    ]);
  });

  describe('a list with a table whose headings were not read', () => {
    const headings = { 40: 'Class Nbr', 190: 'Section', 310: 'Component', 470: 'Days & Times', 800: 'Room' };
    const unread = { 40: 'Cass Nor', 190: 'Section', 310: 'Certponent', 470: 'Dover', 800: 'Room' };
    const table = (y: number, title: string, heads: Cells, row: Cells, status: Cells = { 40: 'Enrolled' }): [number, Cells][] => [
      [y, { 40: title }],
      [y + 40, status],
      [y + 80, heads],
      [y + 110, row],
    ];
    const cse = { 40: '20021', 190: '01', 310: 'Lecture', 470: 'MoWe 5:20PM - 6:55PM', 800: 'Oakes 222' };
    const econ = { 40: '20022', 190: '01', 310: 'Lecture', 470: 'TuTh 9:50AM - 11:25AM', 800: 'Thimann 101' };
    const art = { 40: '20023', 190: '01', 310: 'Lecture', 470: 'Fr 8:00AM - 9:05AM', 800: 'Oakes 105' };
    const rows = [
      ['CSE 30 | Lecture | [0, 2] | 17:20-18:55 | Oakes 222', false],
      ['ECON 113 | Lecture | [1, 3] | 09:50-11:25 | Thimann 101', false],
      ['ART 20 | Lecture | [4] | 08:00-09:05 | Oakes 105', false],
    ];
    const brief4 = (s: ParsedSchedule) => all(s).map((r) => [r[0], r[3]]);

    it.each([0, 1, 2])('table %i', (i) => {
      const heads = (k: number) => (k === i ? unread : headings);
      const result = read(
        ...table(60, 'CSE 30 - Prog Abs: Python', heads(0), cse),
        ...table(260, 'ECON 113 - Econometrics', heads(1), econ),
        ...table(460, 'ART 20 - Drawing', heads(2), art),
      );
      expect(brief4(result)).toEqual(rows);
    });

    it('beside its first class', () => {
      const result = read(
        ...table(60, 'CSE 30 - Prog Abs: Python', headings, cse),
        ...table(260, 'ECON 113 - Econometrics', {}, { ...econ, 800: 'Class Unit 2' }),
        [358, { 800: 'Room' }],
      );
      expect(brief4(result)).toEqual([rows[0], ['ECON 113 | Lecture | [1, 3] | 09:50-11:25 | Class Unit 2', false]]);
    });

    it('and what is known about its status', () => {
      const result = read(
        ...table(60, 'CSE 30 - Prog Abs: Python', headings, cse),
        ...table(260, 'ECON 113 - Econometrics', unread, econ, { 40: 'Waitlisted' }),
        ...table(460, 'ART 20 - Drawing', unread, art, {}),
        ...table(660, 'HIS 10 - History', headings, econ, { 40: 'Dropped' }),
      );
      expect(brief4(result)).toEqual([rows[0], rows[2]]);
      expect(result.notes).toEqual(['Skipped ECON 113 (waitlisted).', 'Skipped HIS 10 (dropped).']);
    });

    it('but no row is a title', () => {
      const sections = read(
        [60, { 40: 'CSE 30 - Prog Abs: Python' }],
        [140, { 40: 'Section', 310: 'Days & Times', 640: 'Room' }],
        [180, { 40: 'LEC 01', 310: 'MoWe 5:20PM - 6:55PM', 640: 'Oakes 222' }],
        [220, { 40: 'DIS 01A', 310: 'Fr 8:00AM - 9:05AM', 640: 'Oakes 105' }],
        [260, { 40: 'CSE 30-01B', 310: 'Tu 8:00AM - 9:05AM', 640: 'Thimann 101' }],
      );
      expect(sections.rows.map(brief)).toEqual([
        'CSE 30 |  | [0, 2] | 17:20-18:55 | Oakes 222',
        'CSE 30 |  | [4] | 08:00-09:05 | Oakes 105',
        'CSE 30 |  | [1] | 08:00-09:05 | Thimann 101',
      ]);
      const beside = read(
        [60, { 20: 'My courses', 400: 'CSE 30 - Prog Abs: Python' }],
        [140, { 20: 'ART 20 - Drawing', 400: 'Class Nbr', 550: 'Section', 670: 'Days & Times', 1000: 'Room' }],
        [180, { 20: 'HIS 10 - History', 400: '20021', 550: '01', 670: 'MoWe 5:20PM - 6:55PM', 1000: 'Oakes 222' }],
        [220, { 20: 'BME 160 - Python', 400: '20022', 550: '01A', 670: 'Fr 8:00AM - 9:05AM', 1000: 'Oakes 105' }],
      );
      expect(brief4(beside)).toEqual([
        ['CSE 30 |  | [0, 2] | 17:20-18:55 | Oakes 222', false],
        ['CSE 30 |  | [4] | 08:00-09:05 | Oakes 105', false],
      ]);
    });
  });

  it('a time on two lines beside the days', () => {
    const result = read(
      [60, { 40: 'Course', 240: 'Days', 340: 'Time', 560: 'Room' }],
      [105, { 340: '9:20 AM -', 560: 'Crown Clrm' }],
      [120, { 40: 'CSE 30', 240: 'MWF' }],
      [135, { 340: '10:25 AM', 560: '202' }],
      [195, { 340: '5:20 PM -', 560: 'Oakes 222' }],
      [210, { 40: 'ART 20', 240: 'TuTh' }],
      [225, { 340: '6:55 PM' }],
    );
    expect(all(result)).toEqual([
      ['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Crown Clrm 202', '', '', false],
      ['ART 20 |  | [1, 3] | 17:20-18:55 | Oakes 222', '', '', false],
    ]);
  });

  it('a time on two lines that are close together', () => {
    const result = read(
      [60, { 40: 'Course', 240: 'Days', 340: 'Time', 560: 'Room' }],
      [105, { 342: '9:20 AM -', 560: 'Crown Clrm 202' }],
      [111, { 40: 'CSE 30', 240: 'MWF' }],
      [116, { 340: '10:25 AM' }],
    );
    expect(all(result)).toEqual([['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Crown Clrm 202', '', '', false]]);
  });

  it('a time whose first clock has a box over all of it', () => {
    const page = new OcrPage()
      .cells(60, { 40: 'Course', 240: 'Days', 340: 'Time', 640: 'Room' })
      .cells(108, { 40: 'CSE 30', 240: 'MWF', 340: '9:20 AM - 10:25 AM', 640: 'Oakes 222' })
      .build();
    const readWith = (low: number, right: number) => {
      const words = page.lines[1]!.words.map(({ text, box: b }) => {
        const down = ['AM', '-', '10:25'].includes(text) && b.left < 500 ? low : 0;
        return { text, box: new Box(b.left, b.top + down, text === '9:20' ? right : b.right, b.bottom + down) };
      });
      return all(parseSchedule(new RecognizedText(page.width, page.height, [page.lines[0]!, { ...page.lines[1]!, words }])));
    };
    const whole = [['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Oakes 222', '', '', false]];
    expect(readWith(4, 556)).toEqual(whole);
    // the end can be higher than the start on a line that is not level
    expect(readWith(-8, 388)).toEqual(whole);
  });

  it.each([
    ['of their own', { time: 360, days: 620 }],
    ['that is one', { days: 360, time: 460 }],
  ])('days, a time or a room a little nearer to a class that has `TBA` or none (columns %s)', (_, { days, time }) => {
    const page = (first: Cells, between: Cells, second: Cells) =>
      read(
        [60, { 40: 'Course', 160: 'Title', [days]: 'Days', [time]: 'Time', 760: 'Room' }],
        [108, { 40: 'CSE 30', 160: 'Programming', ...first }],
        [138, { 160: 'Abstractions' }],
        [170, between],
        [228, { 40: 'HIS 10', 160: 'History', ...second }],
        [258, { 160: 'of Art' }],
        [288, { 160: 'in Europe' }],
      ).rows.map((r) => [brief(r), needsReview(r)]);
    const first: Cells = { [days]: 'MoWe', [time]: '9:20AM - 10:25AM', 760: 'Oakes 222' };
    const second: Cells = { [days]: 'TuTh', [time]: '1:20PM - 2:25PM', 760: 'Thimann 101' };
    const only = (cells: Cells, ...places: number[]): Cells => Object.fromEntries(places.map((x) => [x, cells[x]!]));
    const next = ['HIS 10 |  | [1, 3] | 13:20-14:25 | Thimann 101', false];
    expect(page({ ...first, [time]: 'TBA' }, only(second, time), only(second, days, 760))).toEqual([
      ['CSE 30 |  | [0, 2] | null-null | Oakes 222', true],
      next,
    ]);
    expect(page({ ...first, [days]: 'TBA', [time]: 'TBA' }, only(second, days, time), only(second, 760))).toEqual([
      ['CSE 30 |  | [] | null-null | Oakes 222', true],
      next,
    ]);
    // with nothing where it was, it can belong to either class
    expect(page(only(first, days, 760), only(second, time), only(second, days, 760))[0]![1]).toBe(true);
    expect(page(only(first, time, 760), only(second, days), only(second, time, 760))[0]![1]).toBe(true);
    expect(page(only(first, days, time), only(second, 760), only(second, days, time))[0]![1]).toBe(true);
    // not if the nearer class has its own or says that it has none, or the word says nothing
    const mine = ['CSE 30 |  | [0, 2] | 09:20-10:25 | Oakes 222', false];
    expect(page(only(first, days, time), only(first, 760), second)[0]).toEqual(mine);
    expect(page(only(first, days, 760), only(first, time), second)[0]).toEqual(mine);
    expect(page(only(first, time, 760), only(first, days), second)[0]).toEqual(mine);
    const later: Cells = { ...second, [days]: 'TBA', [time]: 'TBA' };
    expect(page(only(first, days, 760), only(first, time), later)[0]).toEqual(mine);
    expect(page(only(first, time, 760), only(first, days), later)[0]).toEqual(mine);
    expect(page(first, { [time]: 'TBA' }, only(second, days, 760))[0]).toEqual(mine);
    // a room can be on two lines
    expect(page({ ...first, 760: 'Nat Sci 2' }, { 760: 'Annex 101' }, second)[0]).toEqual(['CSE 30 |  | [0, 2] | 09:20-10:25 | Nat Sci 2 Annex 101', false]);
  });

  it('the end of a time a little nearer to the next class', () => {
    const rowsOf = (...lines: [number, Cells][]) => read(...lines).rows.map((r) => [brief(r), needsReview(r)]);
    const page = (start: string, end: string, next: string, left = 240) =>
      rowsOf(
        [60, { 40: 'Class', 240: 'Days/Times', 560: 'Room' }],
        [103, { 240: 'MoWeFr' }],
        [115, { 40: 'LIT 1-01' }],
        [127, { 240: start, 560: 'Oakes 222' }],
        [139, { 40: '(36871)' }],
        [151, { [left]: end }],
        [177, { 40: 'LIT 1-01C', 240: next, 560: 'Thimann 101' }],
        [201, { 40: '(21415)', 240: '3:20PM' }],
      );
    const both = [
      ['LIT 1 |  | [0, 2, 4] | 14:40-15:45 | Oakes 222', false],
      ['LIT 1 |  | [4] | 13:20-15:20 | Thimann 101', false],
    ];
    expect(page('2:40PM -', '3:45PM', 'Fr 1:20PM -')).toEqual(both);
    expect(page('2:40 PM -', '3:45 PM', 'Fr 1:20 PM -')).toEqual(both);
    const apart = rowsOf(
      [60, { 40: 'Class', 240: 'Time', 420: 'Days', 560: 'Room' }],
      [115, { 40: 'LIT 1-01', 420: 'MoWeFr' }],
      [127, { 240: '2:40PM -', 560: 'Oakes 222' }],
      [139, { 40: '(36871)' }],
      [151, { 240: '3:45PM' }],
      [177, { 40: 'LIT 1-01C', 240: '1:20PM -', 420: 'Fr', 560: 'Thimann 101' }],
      [201, { 40: '(21415)', 240: '3:20PM' }],
    );
    expect(apart).toEqual(both);
    // it stays where it is if the class above has a whole time or no start, the class below has no whole time without it,
    // or it is after the start, as in a line that is not level
    const asked = (...cells: Parameters<typeof page>) => page(...cells).map((r) => r[1]);
    expect(asked('2:40PM - 3:45PM', '4:45PM', 'Fr 1:20PM -')).toEqual([false, true]);
    expect(asked('TBA', '3:45PM', 'Fr 1:20PM -')).toEqual([true, true]);
    expect(asked('2:40PM -', '3:45PM', 'Fr')).toEqual([true, true]);
    expect(asked('2:40PM -', 'Mo 3:45PM', 'Fr 1:20PM -')).toEqual([true, true]);
    expect(asked('2:40PM -', '3:45PM', 'Fr 1:20PM -', 348)).toEqual([true, true]);
  });

  const headings = { 400: 'Class Nbr', 550: 'Section', 670: 'Days & Times', 1000: 'Room' };
  const twoTables = (above: Cells, first: Cells, second: Cells) =>
    all(
      read(
        [10, { 20: '09/25/2027' }],
        [60, { 400: 'CSE 30 - Prog Abs: Python' }],
        [100, { 400: 'Enrolled 5.00', 722: 'Graded', ...above }],
        [135, first],
        [180, { 400: '20019', 550: '01', 670: 'TuTh 9:50AM - 11:25AM', 1000: 'Oakes 222' }],
        [300, { 400: 'ART 20 - Intro Drawing' }],
        [360, second],
        [405, { 400: '20020', 550: '01', 670: 'MWF 1:20PM - 2:25PM', 1000: 'Oakes 105' }],
      ),
    );
  const twoClasses = [
    ['CSE 30 |  | [1, 3] | 09:50-11:25 | Oakes 222', '01', 'Prog Abs: Python', false],
    ['ART 20 |  | [0, 2, 4] | 13:20-14:25 | Oakes 105', '01', 'Intro Drawing', false],
  ];

  it('a menu on the left whose words are headings too', () => {
    expect(twoTables({ 20: 'Enrollment Dates' }, headings, headings)).toEqual(twoClasses);
    expect(twoTables({ 20: 'Enrollment Dates', 400: 'Dropped 5.00' }, headings, headings)).toEqual(twoClasses.slice(1));
    expect(twoTables({ 20: 'Class Search', 400: 'Dropped 5.00' }, headings, headings)).toEqual(twoClasses.slice(1));
    expect(twoTables({}, headings, { 20: 'Browse Course Catalog', ...headings })).toEqual(twoClasses);
  });

  it('one heading of the days and times that is read as two, or as one of them', () => {
    for (const text of ['Days 8 Times', 'Davs & Times', 'Days & Tirnes']) {
      expect(twoTables({}, { ...headings, 670: text }, headings)).toEqual(twoClasses);
      expect(twoTables({}, headings, { ...headings, 670: text })).toEqual(twoClasses);
    }
  });

  it('a line about another course above a table, which is not its title', () => {
    const line = { 200: 'CSE 101 students meet in Oakes 222' };
    const days = read(
      [60, line],
      [120, { 40: 'Days', 240: 'Time', 560: 'Section', 760: 'Room' }],
      [170, { 40: 'TuTh', 240: '9:50 AM - 11:25 AM', 560: '01', 760: 'Oakes 105' }],
    );
    expect(days.rows.map((r) => [brief(r), r.section])).toEqual([['CSE 101 |  | [1, 3] | 09:50-11:25 | Oakes 105', '01']]);
    const course = read(
      [60, line],
      [120, { 20: 'Course', 240: 'Days', 340: 'Time', 660: 'Room' }],
      [170, { 20: 'ART 20', 240: 'TuTh', 340: '9:50 AM - 11:25 AM', 660: 'Oakes 105' }],
    );
    expect(course.rows.map(brief)).toEqual(['ART 20 |  | [1, 3] | 09:50-11:25 | Oakes 105']);
    const dates = read(
      [60, { 340: 'CSE 30 - Prog Abs: Python' }],
      [120, { 20: 'Dates', 340: 'Section', 460: 'Days & Times', 900: 'Room' }],
      [170, { 20: '09/25/2027 - 12/04/2027', 340: '01', 460: 'TuTh 9:50AM - 11:25AM', 900: 'Oakes 105' }],
    );
    expect(dates.rows.map((r) => `${r.startDate} ${r.endDate}`)).toEqual(['2027-09-25 2027-12-04']);
  });

  it('a room number halfway to the next row', () => {
    const roomsOf = (first: Cells, number: Cells, second: Cells = { 600: 'Oakes 105' }) =>
      read(
        [60, { 40: 'CSE 30 - Prog Abs: Python' }],
        [120, { 40: 'Section', 180: 'Days & Times', 600: 'Room' }],
        [160, { 40: '01', 180: 'TuTh 9:50AM - 11:25AM', ...first }],
        [185, number],
        [208, { 40: '01A', 180: 'Mo 3:30PM - 4:40PM', ...second }],
      ).rows.map((r) => r.location);
    expect(roomsOf({ 600: 'Crown Clrm' }, { 600: '202' })).toEqual(['Crown Clrm 202', 'Oakes 105']);
    expect(roomsOf({ 600: 'Humanities 1' }, { 600: '202' })).toEqual(['Humanities 1 202', 'Oakes 105']);
    // the room above has its number, the number is not where a line of the cell starts, or there is no name
    expect(roomsOf({ 600: 'Crown Clrm 208' }, { 600: '202' })[0]).toBe('Crown Clrm 208');
    expect(roomsOf({ 600: 'Crown Clrm' }, { 720: '202' })[0]).toBe('Crown Clrm');
    expect(roomsOf({ 600: 'Crown Clrm' }, { 600: '202' }, {})).toEqual(['Crown Clrm', '202']);
  });
});

describe('a week view', () => {
  type Lines = [y: number, cells: Cells][];
  /** Lines of text at a column. A column is 280 wide, and Monday's starts at 80. */
  type Block = [column: number, y: number, ...lines: string[]];
  const middle = (names: string[], x = 220): Lines => names.map((name, i) => [100, { [x + 280 * i - 6 * name.length]: name }]);
  const hours: Lines = ['8:00AM', '9:00AM', '10:00AM', '11:00AM'].map((hour, i) => [180 + 200 * i, { 14: hour }]);
  const mondayToFriday = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const weekdays = [...middle(mondayToFriday), ...hours];
  const leftDays: Lines = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, i) => [100, { [88 + 280 * i]: name }]);
  const rowsAt = (page: Lines, ...blocks: Block[]) => {
    const text = blocks.flatMap(([column, y, ...lines]): Lines => lines.map((line, i) => [y + 30 * i, { [88 + 280 * column]: line }]));
    return parse([...page, ...text].reduce((p, [y, cells]) => p.cells(y, cells), new OcrPage({ width: 2100 }))).rows;
  };
  const at = (page: Lines, ...blocks: Block[]) =>
    rowsAt(page, ...blocks).map((r) => `${brief(r)}${needsReview(r) ? ` (${reasonsOf(r)[0]})` : ''}`);
  const lecture = ['CSE 30 - 01', 'Lecture', '9:20AM - 10:25AM', 'Soc Sci 2 075'];
  const evening = ['MATH 19A - 02', 'Lecture', '5:20PM - 6:55PM', 'Crown Clrm 208'];
  const lab = ['ART 20 - 01A', 'Laboratory', '2:40PM - 4:40PM', 'Kresge Clrm 325'];

  it('has one class for the blocks of all its days', () => {
    const withoutKind = lecture.filter((text) => text !== 'Lecture');
    const blocks: Block[] = [
      [0, 200, ...lecture],
      [2, 200, ...withoutKind],
      [4, 200, ...lecture],
      [1, 600, ...evening],
      [3, 600, ...evening],
      [2, 400, ...lab],
    ];
    expect(at(weekdays, ...blocks)).toEqual([
      'CSE 30 | Lecture | [0, 2, 4] | 09:20-10:25 | Soc Sci 2 075',
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it('can start on Sunday, with the times of a calendar app', () => {
    const dates: Lines = middle(['3', '4', '5', '6', '7', '8', '9']).map(([, cells]) => [140, cells]);
    const page = [...middle(['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']), ...dates];
    const block = ['CSE 30 Lecture', '9:20 - 10:25am', 'Soc Sci 2 075'];
    const blocks: Block[] = [
      [1, 200, ...block],
      [3, 200, ...block],
      [5, 200, ...block],
      [4, 500, 'AM 10', '6 - 8pm', 'Kresge Clrm 325'],
    ];
    expect(at(page, ...blocks)).toEqual([
      'CSE 30 | Lecture | [0, 2, 4] | 09:20-10:25 | Soc Sci 2 075',
      'AM 10 |  | [3] | 18:00-20:00 | Kresge Clrm 325',
    ]);
  });

  it('has its hours beside the text of Monday', () => {
    expect(at(weekdays, [0, 200, ...lab], [1, 200, 'ART 20 - 01B', 'Laboratory', '6:00PM - 8:00PM', 'Kresge Clrm 325'])).toEqual([
      'ART 20 | Laboratory | [0] | 14:40-16:40 | Kresge Clrm 325',
      'ART 20 | Laboratory | [1] | 18:00-20:00 | Kresge Clrm 325',
    ]);
  });

  it('can have a time and a room that go on in the next lines, under names at the left of their columns', () => {
    const blocks: Block[] = [
      [0, 200, 'CSE 101', '8 AM -', '10 AM', 'Kresge', 'Clrm 325'],
      [1, 200, 'LING 50', '1:20 PM - 3:20', 'PM', 'Physical', 'Sciences', '110'],
      [2, 200, 'BIOL 20A', '9:20AM - 1', '11:20AM', 'Thimann Lecture 003', 'Staff'],
      [3, 200, 'CHEM 1A', '6:00PM -', '8:00PM', 'McHenry Library'],
      [3, 320, 'HIS 10A', '8:10PM - 10:10PM', 'Humanities 1'],
      [3, 700, '202'],
    ];
    expect(at(leftDays, ...blocks)).toEqual([
      'CSE 101 |  | [0] | 08:00-10:00 | Kresge Clrm 325',
      'LING 50 |  | [1] | 13:20-15:20 | Physical Sciences 110',
      'BIOL 20A |  | [2] | 09:20-11:20 | Thimann Lecture 003',
      'CHEM 1A |  | [3] | 18:00-20:00 | McHenry Library',
      'HIS 10A |  | [3] | 20:10-22:10 | Humanities 1',
    ]);
  });

  it('can have text at the very edge of a column', () => {
    expect(at(middle(mondayToFriday, 232), [0, 200, ...lab], [1, 200, ...lab])).toEqual([
      'ART 20 | Laboratory | [0, 1] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it.each(['9:20AM - 1', '9:20AM -1', '9:20AM-1', '9:20AM-|'])('can have the edge of a block after the dash of a time (%s)', (start) => {
    expect(at(leftDays, [2, 200, 'BIOL 20A', start, '11:20AM', 'Thimann Lecture 003'], [0, 400, ...lab])).toEqual([
      'ART 20 | Laboratory | [0] | 14:40-16:40 | Kresge Clrm 325',
      'BIOL 20A |  | [2] | 09:20-11:20 | Thimann Lecture 003',
    ]);
  });

  it('asks for the days if the block of one more day can be missing', () => {
    expect(at(weekdays, [0, 200, ...lecture], [4, 200, ...lecture], [1, 600, ...evening], [2, 400, ...lab])).toEqual([
      'CSE 30 | Lecture | [0, 4] | 09:20-10:25 | Soc Sci 2 075 (The days may be wrong.)',
      'MATH 19A | Lecture | [1] | 17:20-18:55 | Crown Clrm 208 (The days may be wrong.)',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it('asks for the day of a block if the columns can also start somewhere else', () => {
    const first = ['CSE 12', '2:40PM -', '4:40PM', 'Physical', 'Sciences', '110'];
    const second = ['HIS 10', '6:00PM -', '8:00PM', 'Oakes 105'];
    // the right half of a column, or the left half of the next one with the names in the middle
    expect(at(leftDays, [0.58, 200, ...first], [1.58, 400, ...second])).toEqual([
      'CSE 12 |  | [1] | 14:40-16:40 | Physical Sciences 110 (The days may be wrong.)',
      'HIS 10 |  | [2] | 18:00-20:00 | Oakes 105 (The days may be wrong.)',
    ]);
    // the same day in both, or a word on two columns in one of them
    expect(at(leftDays, [0, 200, ...first], [1, 400, ...second])).toEqual([
      'CSE 12 |  | [0] | 14:40-16:40 | Physical Sciences 110',
      'HIS 10 |  | [1] | 18:00-20:00 | Oakes 105',
    ]);
    expect(at(leftDays, [0.58, 200, ...first], [1.58, 400, ...second], [2.1, 600, ...lab])).toEqual([
      'CSE 12 |  | [0] | 14:40-16:40 | Physical Sciences 110',
      'HIS 10 |  | [1] | 18:00-20:00 | Oakes 105',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325',
    ]);
    // At 2.2 a right-aligned grid also fits between the names and the blocks.
    expect(at(leftDays, [0.58, 200, ...first], [1.58, 400, ...second], [2.2, 600, ...lab])).toEqual([
      'CSE 12 |  | [0] | 14:40-16:40 | Physical Sciences 110 (The days may be wrong.)',
      'HIS 10 |  | [1] | 18:00-20:00 | Oakes 105 (The days may be wrong.)',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325 (The days may be wrong.)',
    ]);
  });

  it('asks about a class under a name that was not read', () => {
    const names = weekdays.filter((_, i) => i !== 2);
    const blocks: Block[] = [
      [0, 200, ...lecture],
      [2, 200, ...lecture],
      [4, 200, ...lecture],
      [1, 600, ...evening],
      [3, 600, ...evening],
    ];
    expect(at(names, ...blocks)).toEqual([
      'CSE 30 | Lecture | [0, 2, 4] | 09:20-10:25 | Soc Sci 2 075 (Some of this was hard to read.)',
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
    ]);
  });

  it('asks about two blocks with one difference', () => {
    const blocks: Block[] = [
      [0, 200, ...lecture],
      [2, 200, ...lecture],
      [4, 200, ...lecture],
      [1, 600, ...lab],
      [3, 600, ...lab.slice(0, 3), 'Kresge Clrm 326'],
    ];
    expect(at(weekdays, ...blocks)).toEqual([
      'CSE 30 | Lecture | [0, 2, 4] | 09:20-10:25 | Soc Sci 2 075',
      'ART 20 | Laboratory | [1] | 14:40-16:40 | Kresge Clrm 325 (Some of this was hard to read.)',
      'ART 20 | Laboratory | [3] | 14:40-16:40 | Kresge Clrm 326 (Some of this was hard to read.)',
    ]);
  });

  it('can have two blocks side by side in one day', () => {
    const narrow = ['CSE 30', '9:20AM -', '10:25AM', 'Soc Sci 2', '075'];
    const blocks: Block[] = [
      [0, 200, ...narrow],
      [0.5, 204, 'Study', 'group', '10:00AM -', '11:00AM'],
      [2, 200, ...narrow],
      [4, 200, ...narrow],
    ];
    expect(at(weekdays, ...blocks)).toEqual([
      'CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Soc Sci 2 075',
      ' |  | [0] | 10:00-11:00 |  (No course was found.)',
    ]);
  });

  it('can have a class right below the names', () => {
    expect(at(weekdays, [0, 118, ...lab], [1, 600, ...evening], [3, 600, ...evening])).toEqual([
      'ART 20 | Laboratory | [0] | 14:40-16:40 | Kresge Clrm 325',
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
    ]);
  });

  it('finds its columns with two names', () => {
    const names = middle(mondayToFriday).filter((_, i) => i === 1 || i === 3);
    expect(at(names, [2, 400, ...lab], [1, 600, ...evening], [3, 600, ...evening])).toEqual([
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325 (Some of this was hard to read.)',
    ]);
  });

  it('has classes without days if the names were not read', () => {
    const blocks: Block[] = [
      [0, 200, ...lab],
      [1, 200, ...evening],
      [3, 200, ...evening],
      [4, 400, 'CSE 30', '6 - 8pm', 'Soc Sci 2 075'],
    ];
    expect(at(hours, ...blocks)).toEqual([
      'ART 20 | Laboratory | [] | 14:40-16:40 | Kresge Clrm 325 (No days were found.)',
      'MATH 19A | Lecture | [] | 17:20-18:55 | Crown Clrm 208 (No days were found.)',
      'CSE 30 |  | [] | 18:00-20:00 | Soc Sci 2 075 (No days were found.)',
    ]);
  });

  it('keeps a block together if one of its lines was not read', () => {
    expect(at(weekdays, [0, 200, lab[0]!], [0, 260, ...lab.slice(2)], [1, 200, ...lab])).toEqual([
      'ART 20 | Laboratory | [0, 1] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it('does not give a course the time of the next block', () => {
    const blocks: Block[] = [
      [1, 600, ...evening],
      [3, 600, ...evening],
      [2, 200, ...lecture.slice(0, 2)],
      [2, 310, ...lab.slice(2)],
    ];
    expect(at(weekdays, ...blocks)).toEqual([
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
      'CSE 30 |  | [2] | null-null |  (No time was found.)',
      ' |  | [2] | 14:40-16:40 | Kresge Clrm 325 (No course was found.)',
    ]);
  });

  it('has one class for each section and kind of class', () => {
    const blocks: Block[] = [
      [1, 200, ...lab],
      [3, 200, 'ART 20 - 01B', ...lab.slice(1)],
      [4, 200, lab[0]!, 'Seminar', ...lab.slice(2)],
    ];
    expect(at(weekdays, ...blocks)).toEqual([
      'ART 20 | Laboratory | [1] | 14:40-16:40 | Kresge Clrm 325',
      'ART 20 | Laboratory | [3] | 14:40-16:40 | Kresge Clrm 325',
      'ART 20 | Seminar | [4] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it('has the section and the kind of class if one block has them', () => {
    const rows = rowsAt(weekdays, [0, 200, 'ART 20', ...lab.slice(2)], [1, 200, ...lab]);
    expect(rows.map((r) => [r.days, r.section, r.component])).toEqual([[[0, 1], '01A', 'Laboratory']]);
  });

  it('keeps a course that is not in a block', () => {
    const card: Lines = [
      [10, { 88: 'CSE 12' }],
      [40, { 88: '9:50AM - 11:25AM Crown Clrm 208' }],
    ];
    const blocks: Block[] = [
      [0, 200, ...lab],
      [1, 200, ...lab],
      [2, 200, 'ART 20 - 01B', ...lab.slice(1)],
    ];
    expect(at([...card, ...weekdays], ...blocks)).toEqual([
      'ART 20 | Laboratory | [0, 1] | 14:40-16:40 | Kresge Clrm 325',
      'ART 20 | Laboratory | [2] | 14:40-16:40 | Kresge Clrm 325',
      'CSE 12 |  | [] | 09:50-11:25 | Crown Clrm 208 (No days were found.)',
    ]);
  });

  it('keeps a block whose time was not read', () => {
    expect(at(weekdays, [1, 600, ...evening], [3, 600, ...evening], [2, 400, 'ART 20 - 01A', 'Laboratory', 'Kresge Clrm 325'])).toEqual([
      'MATH 19A | Lecture | [1, 3] | 17:20-18:55 | Crown Clrm 208',
      'ART 20 |  | [2] | null-null |  (No time was found.)',
    ]);
  });

  it('ends at the last column with a name, or on Friday', () => {
    expect(at(weekdays, [0, 200, ...lab], [2, 200, ...lab], [5, 200, ...evening])).toEqual([
      'ART 20 | Laboratory | [0, 2] | 14:40-16:40 | Kresge Clrm 325',
    ]);
  });

  it('does not replace a list that has a complete class', () => {
    const card: Lines = [
      [10, { 88: 'CSE 12' }],
      [40, { 88: 'TuTh 9:50AM - 11:25AM Crown Clrm 208' }],
    ];
    const rows = at([...card, ...weekdays], [0, 200, ...lab], [1, 600, ...evening], [3, 600, ...evening]);
    expect(rows[0]).toBe('CSE 12 |  | [1, 3] | 09:50-11:25 | Crown Clrm 208');
  });

  const printing = ['ART 20 Introduction Printmaking', ...lab.slice(2)];
  const biology = ['BIOL 20 Introduction Microbiology', '6:00PM - 8:00PM', 'Crown Clrm 208'];
  const uneven: Lines = [0, 0.6, 2, 3, 3.6].map((column, i) => [100, { [88 + 280 * column]: mondayToFriday[i]! }]);
  // the names of the days, then the classes below them
  const others: [string, Lines, ...Block[]][] = [
    ['the columns of only some days', middle(['Tuesday', 'Thursday']), [0, 200, ...lab], [1, 200, ...evening]],
    ['names that are not columns', uneven, [0, 200, ...lab], [2, 200, ...evening]],
    ['text over the edges of the columns', middle(mondayToFriday), [0, 200, ...printing], [2, 400, ...biology]],
    ['the classes of one day under the names of all days', middle(mondayToFriday), [0, 200, ...lab], [0, 400, ...evening]],
  ];
  it.each(others)('is not a page with %s', (_, names, ...blocks) => {
    expect(at(names, ...blocks)).toEqual(at([], ...blocks));
    expect(at(names, ...blocks).every((row) => row.includes('No days were found.'))).toBe(true);
  });
});

describe('cards and rows of text', () => {
  const card = (
    p: OcrPage,
    y: number,
    { head = 'BME 160 Lecture', when = 'MWF 1:20 PM - 2:25 PM', room = 'Baskin Engineering 152' } = {},
  ) =>
    p
      .line(60, y, head)
      .line(60, y + 50, 'Cell Biology')
      .line(60, y + 100, when)
      .line(60, y + 150, room);

  it('a card: course and kind of class, the title, days and times, then the room', () => {
    const result = parse(card(new OcrPage(), 100));
    expect(briefs(result)).toEqual(['BME 160 | Lecture | [0, 2, 4] | 13:20-14:25 | Baskin Engineering 152']);
    expect(needsReview(result.rows[0]!)).toBe(false);
  });

  it('cards one after the other each get their own course, time and room', () => {
    const p = new OcrPage();
    card(p, 100);
    card(p, 360, { head: 'BME 160 Discussion', when: 'Th 8:30 AM - 9:35 AM', room: 'Thimann 101' });
    card(p, 620, { head: 'CSE 101 Lecture', when: 'TuTh 9:50 AM - 11:25 AM', room: 'BE 152' });
    expect(briefs(parse(p))).toEqual([
      'BME 160 | Lecture | [0, 2, 4] | 13:20-14:25 | Baskin Engineering 152',
      'BME 160 | Discussion | [3] | 08:30-09:35 | Thimann 101',
      'CSE 101 | Lecture | [1, 3] | 09:50-11:25 | BE 152',
    ]);
  });

  it.each(['•', 'O', '|', '○', '.', '-', '+', '«', 'e'])('a pin or bullet drawn before the room is not part of it: %s', (glyph) => {
    const result = parse(card(new OcrPage(), 100, { room: `${glyph} Kresge Acad 3201` }));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.location).toBe('Kresge Acad 3201');
  });

  it.each([
    ['- TBA', 'Kresge Acad 3201', 'Kresge Acad 3201'],
    ['e TBA', 'Kresge Acad 3201', 'Kresge Acad 3201'],
    ['- TBA', 'BE 152', 'BE 152'],
    ['+ TBA', 'WE 120', 'WE 120'],
    ['. TBA', 'Room list', 'TBA'],
    ['- Online', 'Winter', 'Online'],
  ])('with `%s` after the time and `%s` below it, the room is %s', (end, below, room) => {
    const page = new OcrPage().line(60, 100, 'CSE 30').line(60, 160, `MWF - 9:20 AM - 10:25 AM ${end}`).line(60, 220, below);
    expect(briefs(parse(page))).toEqual([`CSE 30 |  | [0, 2, 4] | 09:20-10:25 | ${room}`]);
  });

  it('a W read as the sign ₩ is a W', () => {
    const page = new OcrPage().line(60, 100, 'CSE 30').line(60, 160, 'M₩F 9:20 AM - 10:25 AM').line(60, 220, 'Kresge Acad 3201');
    expect(briefs(parse(page))).toEqual(['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Kresge Acad 3201']);
  });

  it('a time that wraps onto a second line is one time', () => {
    const p = new OcrPage()
      .line(60, 100, 'BME 160 Lecture')
      .line(60, 150, 'MWF 1:20 PM -')
      .line(60, 175, '2:25 PM')
      .line(60, 230, 'Thimann 101');
    expect(briefs(parse(p))).toEqual(['BME 160 | Lecture | [0, 2, 4] | 13:20-14:25 | Thimann 101']);
  });

  it('a card that labels each field: the value is the line under the label', () => {
    const p = new OcrPage()
      .line(60, 100, 'MATH 30 - Seminar in Ethics')
      .line(60, 150, 'Status')
      .line(60, 190, 'Enrolled')
      .line(60, 250, 'Section')
      .line(60, 290, '01A-DIS')
      .line(60, 350, 'Days & Times')
      .line(60, 390, 'Fr 8:00am-9:05am')
      .line(60, 450, 'Room')
      .line(60, 490, 'Crown Classroom 104');
    const result = parse(p);
    expect(briefs(result)).toEqual(['MATH 30 | Discussion | [4] | 08:00-09:05 | Crown Classroom 104']);
    expect(result.rows[0]!.section).toBe('01A');
    expect(result.rows[0]!.title).toBe('Seminar in Ethics');
  });

  it('a course that is dropped or wait-listed is left out and said so', () => {
    const p = new OcrPage()
      .line(60, 100, 'MATH 30 - Seminar in Ethics')
      .line(60, 150, 'Status')
      .line(60, 190, 'Dropped')
      .line(60, 350, 'Days & Times')
      .line(60, 390, 'Fr 8:00am-9:05am')
      .line(60, 450, 'Room')
      .line(60, 490, 'Crown Classroom 104');
    const result = parse(p);
    expect(result.rows).toEqual([]);
    expect(result.notes).toEqual(['Skipped MATH 30 (dropped).']);
    expect(result.problem).toBe('noClasses');
  });

  it('a second time under the same course takes that course, and is flagged as a guess', () => {
    const p = new OcrPage()
      .line(60, 100, 'BME 160 Lecture')
      .line(60, 150, 'MWF 1:20 PM - 2:25 PM')
      .line(60, 200, 'Th 4:00 PM - 5:05 PM');
    const result = parse(p);
    expect(result.rows.map((r) => r.course)).toEqual(['BME 160', 'BME 160']);
    expect(needsReview(result.rows[0]!)).toBe(false);
    expect(result.rows[1]!.issues.has('guessedCourse')).toBe(true);
    expect(needsReview(result.rows[1]!)).toBe(true);
  });

  it('the first line of a wrapped time is not mistaken for the course of the next class', () => {
    const p = new OcrPage()
      .line(60, 100, 'BME 160 Lecture')
      .line(60, 150, 'MWF 1:20 PM -')
      .line(60, 175, '2:25 PM')
      .line(60, 230, 'Thimann 101')
      .line(60, 600, 'Th 4:00 PM - 5:05 PM')
      .line(60, 650, 'BE 152');
    const result = parse(p);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]!.course).toBe('');
    expect(result.rows[1]!.issues.has('noCourse')).toBe(true);
  });

  it('rows of a table with no headings: every cell on one line', () => {
    const p = new OcrPage()
      .cells(100, { 40: 'ART 20', 250: 'MWF', 520: '1:20pm-2:25pm', 900: 'Thimann Lec 001' })
      .cells(160, { 40: 'ART 20', 250: 'M', 520: '1:20pm-2:25pm', 900: 'Social Sci 2 159' })
      .cells(220, { 40: 'ECON 1', 250: 'TuTh', 520: '5:20pm-6:55pm', 900: 'BE 165' });
    expect(briefs(parse(p))).toEqual([
      'ART 20 |  | [0, 2, 4] | 13:20-14:25 | Thimann Lec 001',
      'ART 20 |  | [0] | 13:20-14:25 | Social Sci 2 159',
      'ECON 1 |  | [1, 3] | 17:20-18:55 | BE 165',
    ]);
  });

  it('a class listed once for each day is one class on those days', () => {
    const p = new OcrPage()
      .cells(100, { 40: 'HIS10', 250: 'Tue', 520: '09:50', 700: '11:25', 900: 'Oakes 222' })
      .cells(160, { 40: 'HIS10', 250: 'Thu', 520: '09:50', 700: '11:25', 900: 'Oakes 222' })
      .cells(220, { 40: 'HIS10', 250: 'Mon', 520: '13:20', 700: '14:25', 900: 'Crown 104' });
    expect(briefs(parse(p))).toEqual(['HIS 10 |  | [1, 3] | 09:50-11:25 | Oakes 222', 'HIS 10 |  | [0] | 13:20-14:25 | Crown 104']);
  });
});

describe('bars, joined words and names beside the days', () => {
  const card = (when: string) => {
    const page = new OcrPage().line(60, 100, 'CSE 30').line(60, 160, when).line(60, 220, 'Kresge Acad 3201');
    return parse(page).rows.map((r) => [brief(r), ...(needsReview(r) ? reasonsOf(r) : [])]);
  };

  it.each([
    ['MWF |8:00 AM - 9:05 AM', '[0, 2, 4] | 08:00-09:05'],
    ['MW 1 9:20 AM - 10:25 AM', '[0, 2] | 09:20-10:25'],
    ['F7:10 PM - 8:45 PM', '[4] | 19:10-20:45'],
    ['M | W | F | 1:20 PM - 2:25 PM', '[0, 2, 4] | 13:20-14:25'],
    ['M • W • F • 1:20 PM - 2:25 PM', '[0, 2, 4] | 13:20-14:25'],
    ['FRI 9:20 AM - 10:25 AM', '[4] | 09:20-10:25'],
  ])('%s', (when, expected) => {
    expect(card(when)).toEqual([[`CSE 30 |  | ${expected} | Kresge Acad 3201`]]);
  });

  it.each([
    ['MO | WF | 9:20 AM - 10:25 AM', '[2, 4] | 09:20-10:25', 'The days may be wrong.'],
    ['SU, T. M 9:20 AM - 10:25 AM', '[0] | 09:20-10:25', 'The days may be wrong.'],
    ['MWE 9:20 AM - 10:25 AM', '[0, 2, 4] | 09:20-10:25', 'The days may be wrong.'],
    ['MO TuTh 9:20 AM - 10:25 AM', '[1, 3] | 09:20-10:25', 'The days may be wrong.'],
    ['MWF12:40 PM - 3:45 PM', '[0, 2, 4] | 12:40-15:45', 'Some of this was hard to read.'],
    ['MW |2:40 PM - 3:45 PM', '[0, 2] | 14:40-15:45', 'Some of this was hard to read.'],
  ])('%s is marked', (when, expected, reason) => {
    expect(card(when)).toEqual([[`CSE 30 |  | ${expected} | Kresge Acad 3201`, reason]]);
  });

  it('a course, its days, its time and its room on one line with bars', () => {
    const page = new OcrPage().line(60, 100, 'CSE 30 | MWF | 9:20 AM - 10:25 AM | R Carson Acad 240');
    expect(briefs(parse(page))).toEqual(['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | R Carson Acad 240']);
  });

  it.each([
    ['M, W, F', [0, 2, 4]],
    ['Mon, Wed, and Fri', [0, 2, 4]],
    ['Tu, Th', [1, 3]],
    ['T, Th', [1, 3]],
    ['M | W | F', [0, 2, 4]],
    ['M/ W/ F', [0, 2, 4]],
    ['Thursday, Tuesday', [1, 3]],
  ])('the list %s stays whole in a table with centred headings', (days, expected) => {
    const page = new OcrPage()
      .cells(60, { 40: 'Course', 360: 'Days', 600: 'Time', 900: 'Room' })
      .cells(130, { 40: 'CSE 30', 300: days, 600: '9:20 AM - 10:25 AM', 900: 'Kresge Acad 3201' });
    expect(parse(page).rows.map((r) => [r.title, r.days, needsReview(r)])).toEqual([['', expected, false]]);
  });

  it.each([
    ['M - F', [0, 1, 2, 3, 4]],
    ['Mon - Fri', [0, 1, 2, 3, 4]],
    ['MON- FRI', [0, 1, 2, 3, 4]],
    ['Mon to Wed', [0, 1, 2]],
    ['M thru F', [0, 1, 2, 3, 4]],
    ['M-F', []],
  ])('the range %s is to be checked', (days, expected) => {
    const table = new OcrPage()
      .cells(60, { 40: 'Course', 300: 'Days', 600: 'Time' })
      .cells(130, { 40: 'CSE 30', 300: days, 600: '9:20 AM - 10:25 AM' });
    const rows = [...parse(table).rows, ...parse(new OcrPage().line(60, 100, `CSE 30 ${days} 9:20 AM - 10:25 AM`)).rows];
    expect(rows.map((r) => [r.days, needsReview(r)])).toEqual([[expected, true], [expected, true]]);
  });

  const instructors = ['SU, T.', 'Lee, M.', 'Lee, J. M.', 'M. Lee', 'T. Su', 'Y. MO', 'FR. Smith', 'Fr. Ito', 'Tu, F.', 'Tu, F'];
  it.each(instructors.flatMap((name) => ['M', 'MWF', 'TuTh', 'Tu Th', 'MOWEFR'].map((days) => [name, days] as const)))(
    'the instructor %s stays out of the days %s, on either side of them',
    (name, days) => {
      const rows: Record<number, string>[] = [
        { 40: 'Course', 220: 'Instructor', 370: 'Days', 500: 'Time', 800: 'Room' },
        { 40: 'CSE 30', 220: name, 370: days, 500: '9:20 AM - 10:25 AM', 800: 'Kresge Acad 3201' },
        { 40: 'Course', 220: 'Days', 350: 'Instructor', 500: 'Time', 800: 'Room' },
        { 40: 'CSE 30', 220: days, 350: name, 500: '9:20 AM - 10:25 AM', 800: 'Kresge Acad 3201' },
      ];
      const alone = parse(new OcrPage().cells(100, { 60: `${days} 9:20 AM - 10:25 AM` })).rows[0]!.days;
      for (const [head, row] of [rows.slice(0, 2), rows.slice(2)]) {
        const page = new OcrPage().cells(60, head!).cells(130, row!);
        expect(parse(page).rows.map((r) => [r.days, r.location, needsReview(r)])).toEqual([[alone, 'Kresge Acad 3201', false]]);
      }
    },
  );
});

describe('a reader that often takes the F of a day code for an E', () => {
  const card = (days: string, { course = 'CSE 30', instructor = '', y = 100, page = new OcrPage() } = {}) =>
    page.line(60, y, course).line(60, y + 40, `${days} 9:20 AM - 10:25 AM`).line(60, y + 80, 'Kresge Acad 3201').line(60, y + 120, instructor);
  const table = (rows: readonly (readonly string[])[], { head = ['Course', 'Days', 'Time', 'Room'], xs = [40, 300, 500, 900] } = {}) => {
    const page = new OcrPage();
    [head, ...rows].forEach((row, i) => page.cells(60 + 70 * i, new Map(row.map((text, k) => [xs[k]!, text]))));
    return page;
  };
  const read = (page: OcrPage) => parseSchedule(new RecognizedText(page.width, page.height, page.lines, true)).rows;
  const daysOf = (page: OcrPage) => read(page).map((r) => [...r.days, ...(needsReview(r) ? reasonsOf(r) : [])]);
  const ask = 'The days may be wrong.';

  it('is only believed of a reading that says so', () => {
    expect(daysOf(card('WE'))).toEqual([[2, 4, ask]]);
    const { rows } = parse(card('WE'));
    expect(rows.map((r) => [r.days, needsReview(r)])).toEqual([[[2], false]]);
  });

  it('a surname that looks like a day hides no mark', () => {
    expect(daysOf(card('WE', { instructor: 'Instructor: MO, Y.' }))).toEqual([[2, 4, ask]]);
    const rows = [
      ['HIS 10', 'Y. MO', 'TuTh', '9:20 AM - 10:25 AM', 'Kresge Acad 3201'],
      ['CSE 30', 'Staff', 'WE', '2:40 PM - 3:45 PM', 'Baskin Engr 152'],
    ];
    const people = table(rows, { head: ['Course', 'Instructor', 'Days', 'Time', 'Room'], xs: [40, 200, 420, 620, 900] });
    expect(daysOf(people)[1]).toEqual([2, 4, ask]);
  });

  it('titles and rooms keep their words', () => {
    const page = card('TuTh', { course: 'HIS 10 - WHO ARE WE?' });
    expect(read(page).map((r) => [r.title, r.days, needsReview(r)])).toEqual([['WHO ARE WE?', [1, 3], false]]);
    const room = new OcrPage().line(60, 100, 'HIS 10').line(60, 140, 'WE 9:20 AM - 10:25 AM').line(60, 180, 'Theater Arts E 100');
    expect(read(room).map((r) => [r.location, r.days])).toEqual([['Theater Arts E 100', [2, 4]]]);
  });

  it.each([
    [['WE', 'TUTH'], [[2, 4, ask], [1, 3]]],
    [['WE', 'MOWEFR'], [[2, ask], [0, 2, 4]]],
    [['WE', 'MO'], [[2, ask], [0]]],
    [['TUWE', 'FR'], [[1, 2, ask], [4]]],
    [['MWE', 'MO'], [[0, 2, 4, ask], [0]]],
    [['TUE', 'MON'], [[1], [0]]],
    [['TUE', 'WED'], [[1], [2]]],
    [['TUE', 'THU'], [[1], [3]]],
    [['TUE', 'FRI'], [[1], [4]]],
    [['TUE', 'MWF'], [[1, ask], [0, 2, 4]]],
    [['TUE', 'MO'], [[1, ask], [0]]],
  ])('the other days on the page tell what WE and TUE are: %s', (days, expected) => {
    const rows = days.map((d, i) => [`CSE ${i + 30}`, d, `${i + 1}:20 PM - ${i + 1}:50 PM`, 'Kresge Acad 3201']);
    expect(daysOf(table(rows))).toEqual(expected);
  });

  it('a class with a row for each day keeps its Friday', () => {
    const row = (days: string) => ['HIS 10', days, '9:20 AM - 10:25 AM', 'Kresge Acad 3201'];
    expect(daysOf(table([row('M'), row('W'), row('E')]))).toEqual([[0, 2, 4, ask]]);
  });

  const roomAfter = (gap: number, days: string, room: string) =>
    table([['HIS 10', days, room, '9:20 AM - 10:25 AM']], {
      head: ['Course', 'Days', 'Room', 'Time'],
      xs: [40, 300, 300 + days.length * 12 + gap, 900],
    });

  it.each([
    ['M W E', 20, 'Kresge Acad 3201'],
    ['M / W / E', 20, 'Kresge Acad 3201'],
    ['M & W & E', 20, 'Kresge Acad 3201'],
    ['M and W and E', 20, 'Kresge Acad 3201'],
    ['MWE', 20, 'E Baskin Woodshop 120'],
  ])('%s stays apart from a room %s away', (days, gap, room) => {
    expect(read(roomAfter(gap, days, room)).map((r) => [r.days, r.location, reasonsOf(r)])).toEqual([[[0, 2, 4], room, [ask]]]);
  });

  const time = '9:20 AM - 10:25 AM';
  const room = 'Kresge Acad 3201';
  const details = (page: OcrPage) => read(page).map((r) => [r.days, reasonsOf(r), r.title, r.location]);

  it.each([
    ['W & E.', [2, 4]],
    ['W E,', [2, 4]],
    ['W , E', [2, 4]],
    ['M W E:', [0, 2, 4]],
    ['M TE', [0, 1, 4]],
    ['M TUE', [0, 1]],
    ['M/TUE', [0, 1]],
    ['M, and TUE;', [0, 1]],
  ] as const)('keeps %s in a narrow Days column', (days, expected) => {
    const page = table([['HIS 10', days, 'Smith', time, room]], {
      head: ['Course', 'Days', 'Instructor', 'Time', 'Room'],
      xs: [20, 150, 205, 390, 660],
    });
    expect(details(page)).toEqual([[expected, [ask], '', room]]);
  });

  it.each(['T&E 10:40AM - 11:45AM', 'TU E; 2:40 p.m. - 3:45 p.m.'])('reads %s left of a centred heading', (when) => {
    const page = new OcrPage()
      .cells(60, { 20: 'Course', 140: 'Title', 420: 'Days & Times', 820: 'Room' })
      .cells(130, { 20: 'HIS 10', 140: 'MORE THAN ME' })
      .line(340, 130, when)
      .line(820, 130, room);
    expect(details(page)).toEqual([[[1, 4], [ask], 'MORE THAN ME', room]]);
  });

  it.each([
    ['W, E • 11;40 AM - 1;15 PM', [2, 4], 'Who Are We'],
    ['W, E at 11;40 AM - 1;15 PM', [2, 4], 'Who Are We'],
    ['W E; Lec 7;10 PM - 8;45 PM', [2, 4], 'Who Are We'],
    ['M / TU/W&E. Staff 9:20 AM - 10:25 AM', [0, 1, 2, 4], 'History'],
  ] as const)('places %s like the printed Friday under a centred heading', (when, expected, title) => {
    const page = (text: string) => new OcrPage()
      .cells(60, { 20: 'Course', 140: 'Title', 420: 'Days & Times', 820: 'Room' })
      .cells(130, { 20: 'HIS 10', 140: when.startsWith('W') ? 'Who Are We' : 'History' })
      .line(330, 130, text)
      .line(820, 130, room);
    expect(details(page(when))).toEqual([[expected, [ask], title, room]]);
    expect(parse(page(when.replace('E', 'F'))).rows.map((r) => r.days)).toEqual([expected]);
  });

  it.each(['Title', 'Room'])('leaves the E after an instructor initial in %s', (column) => {
    const title = column === 'Title' ? 'E COMMERCE' : '';
    const location = title ? room : 'E Baskin Woodshop 120';
    const page = table([['HIS 10', 'Smith, W.', title || location, 'TuTh', time, ...(title ? [room] : [])]], {
      head: ['Course', 'Instructor', column, 'Days', 'Time', ...(title ? ['Room'] : [])],
      xs: [10, 110, 236, 570, 640, 885],
    });
    expect(details(page)).toEqual([[[1, 3], [], title, location]]);
  });

  it.each([26, 34])('keeps a Friday across a gap of %i pixels in the day column', (gap) => {
    const page = new OcrPage()
      .cells(60, { 20: 'Course', 150: 'Days', 220: 'Title', 390: 'Time', 660: 'Room' })
      .cells(130, { 20: 'HIS 10', 240: 'History', 390: time, 660: room })
      .cells(130, { 150: 'W', [162 + gap]: 'E.' });
    expect(details(page)).toEqual([[[2, 4], [ask], 'History', room]]);
  });

  it.each(['ET | M', 'S&E | M'])('ignores words separated from the chosen days in %s', (days) => {
    const page = table([['HIS 10', days, time, room]]);
    expect(details(page)).toEqual([[[0], [], '', room]]);
  });

  it('keeps the warning when the guessed days repeat a class', () => {
    const page = table(['MT', 'M TUE'].map((days) => ['HIS 10', days, time, room]));
    expect(details(page)).toEqual([[[0, 1], [ask], '', room]]);
    expect(needsReview(read(page)[0]!)).toBe(true);
  });

  it('keeps the first plain reading when a less certain row repeats it', () => {
    const page = table(['MWF', 'MoWer'].map((days) => ['HIS 10', days, time, room]));
    expect(parse(page).rows.map(reasonsOf)).toEqual([[]]);
  });

  it('warns about a moved word even when the first day group wins', () => {
    const page = (days: string) =>
      table([['HIS 10', days, 'Smith', time, room]], {
        head: ['Course', 'Days', 'Instructor', 'Time', 'Room'],
        xs: [20, 150, 245, 390, 660],
      });
    expect(details(page('F | W E'))).toEqual([[[4], [ask], '', room]]);
    expect(details(page('M | W E'))).toEqual([[[0, 2, 4], [ask], '', room]]);
  });

  it('keeps a room initial after AM in a joined line', () => {
    const page = table([['HIS 10', 'MW ' + time, 'E Baskin Woodshop 120']], {
      head: ['Course', 'Days & Times', 'Room'],
      xs: [20, 150, 420],
    });
    expect(details(page)).toEqual([[[0, 2], [], '', 'E Baskin Woodshop 120']]);
  });

  it('keeps a room initial after a Friday', () => {
    expect(details(roomAfter(20, 'MWF', 'E Baskin Woodshop 120'))).toEqual([[[0, 2, 4], [], '', 'E Baskin Woodshop 120']]);
  });

  it.each(['ART&E', 'E&ART'])('keeps a room starting with a partial day code %s', (prefix) => {
    expect(details(roomAfter(20, 'MW', prefix + ' 120'))).toEqual([[[0, 2], [], '', prefix + ' 120']]);
  });

  it.each([[145, 'E 120'], [210, 'ME 120']] as const)('keeps the room at %i after a slash', (x, location) => {
    const page = new OcrPage()
      .cells(60, { 20: 'Course', [x]: 'Room', [x + location.length * 14]: 'Days', 550: 'Time' })
      .cells(130, { 20: 'HIS 10 /', [x]: location, [x + location.length * 14]: 'MW', 550: time });
    expect(details(page)).toEqual([[[0, 2], [], '/', location]]);
  });

  it('keeps a Friday at the start of a line that continues with a time', () => {
    const page = new OcrPage()
      .cells(60, { 20: 'Course', 150: 'Days', 205: 'Instructor', 390: 'Time', 660: 'Room' })
      .cells(130, { 20: 'HIS 10', 150: 'W', 660: room })
      .cells(130, { 180: 'E', 220: 'Smith', 390: time });
    expect(details(page)).toEqual([[[2, 4], [ask], '', room]]);
  });

  it('keeps the E that starts a separate room line beside the days', () => {
    const page = new OcrPage()
      .cells(60, { 20: 'Course', 150: 'Days', 205: 'Room', 500: 'Time' })
      .cells(130, { 20: 'HIS 10', 150: 'MW', 500: time })
      .line(205, 130, 'E Baskin Woodshop 120');
    expect(details(page)).toEqual([[[0, 2], [], '', 'E Baskin Woodshop 120']]);
  });

  it('an E that is no day stays in its column', () => {
    const rows = [
      ['HIS 10', 'MW', '9:20 AM - 10:25 AM', 'E Baskin Woodshop 120'],
      ['ART 20', 'TuTh', '9:20 AM - 10:25 AM', 'Kresge Acad 3201'],
    ];
    expect(read(table(rows)).map((r) => [r.days, r.location, needsReview(r)])).toEqual([
      [[0, 2], 'E Baskin Woodshop 120', false],
      [[1, 3], 'Kresge Acad 3201', false],
    ]);
    expect(read(roomAfter(38, 'MW', 'E Baskin Woodshop 120'))[0]?.location).toBe('E Baskin Woodshop 120');
    expect(read(roomAfter(20, 'MW', 'Kresge Acad 3201'))[0]?.location).toBe('Kresge Acad 3201');
    expect(parse(roomAfter(20, 'M W E', 'Kresge Acad 3201')).rows[0]?.location).toBe('E Kresge Acad 3201');
  });

  it('a class with one time and only that E for a day is not lost', () => {
    const page = new OcrPage().line(60, 100, 'HIS 10').line(60, 140, 'E 9:20 AM').line(60, 180, 'Kresge Acad 3201');
    expect(read(page).map((r) => [r.course, r.days, r.start, r.end])).toEqual([['HIS 10', [4], '09:20', null]]);
    expect(parse(page).rows).toEqual([]);
  });
});

describe('rows that need a look', () => {
  const single = (s: ParsedSchedule) => {
    expect(s.rows).toHaveLength(1);
    return s.rows[0]!;
  };

  it('a clean row is sure of itself', () => {
    const row = single(parse(oneRow('MWF', '1:20 PM - 2:25 PM')));
    expect(row.confidence).toBeGreaterThan(0.9);
    expect(needsReview(row)).toBe(false);
    expect(reasonsOf(row)).toEqual([]);
  });

  it('days with a letter lost are guessed and flagged', () => {
    const row = single(parse(oneRow('MoWer', '1:20 PM - 2:25 PM')));
    expect(row.days).toEqual([0, 2, 4]);
    expect(issuesOf(row)).toEqual(new Set<RowIssue>(['guessedDays']));
    expect(needsReview(row)).toBe(true);
    expect(reasonsOf(row)).toEqual(['The days may be wrong.']);
  });

  it('a class before seven in the morning is flagged', () => {
    expect(needsReview(single(parse(oneRow('We', '3:00 AM - 10:00 AM'))))).toBe(true);
    expect(needsReview(single(parse(oneRow('We', '7:00 AM - 10:00 AM'))))).toBe(false);
  });

  it('a course with a subject that UCSC does not have is flagged', () => {
    const courses = ['SE 101', 'STATI 131', 'CSE 101', 'YIDD 1'];
    const rows = courses.map((course) => single(parse(oneRow('MWF', '1:20 PM - 2:25 PM', { course }))));
    expect(rows.map((row) => [row.course, reasonsOf(row)])).toEqual([
      ['SE 101', ['The course may be wrong.']],
      ['STATI 131', ['The course may be wrong.']],
      ['CSE 101', []],
      ['YIDD 1', []],
    ]);
  });

  it.each([['Mo,wWe', [0]], ['Monday, Wedresday', [0]], ['Tw/Th', [3]]] as const)('days of a table with one that cannot be read are flagged: %s', (days, found) => {
    const row = single(table({ 40: 'Course', 180: 'Days', 420: 'Time', 660: 'Room' }, { 40: 'CSE 30', 180: days, 420: '1:20 PM - 2:25 PM', 660: 'Thimann 101' }));
    expect(row.days).toEqual(found);
    expect(issuesOf(row)).toEqual(new Set<RowIssue>(['guessedDays']));
  });

  it('days after the time of a table are not', () => {
    const row = single(table({ 40: 'Course', 180: 'Days & Times', 560: 'Room' }, { 40: 'CSE 30', 180: '9:20 AM - 10:25 AM, MWF', 560: 'Thimann 101' }));
    expect(row.days).toEqual([0, 2, 4]);
    expect(issuesOf(row)).toEqual(new Set());
  });

  it('AM and PM guessed from school hours is flagged', () => {
    const row = single(parse(oneRow('MWF', '1:20 - 2:25')));
    expect([row.start, row.end]).toEqual(['13:20', '14:25']);
    expect(issuesOf(row)).toEqual(new Set<RowIssue>(['guessedTime']));
    expect(needsReview(row)).toBe(true);
  });

  it('a time with a digit read for a letter is repaired and only noted', () => {
    const row = single(parse(oneRow('MWF', '1:2O PM - 2:25 PM')));
    expect([row.start, row.end]).toEqual(['13:20', '14:25']);
    expect(issuesOf(row)).toEqual(new Set<RowIssue>(['correctedText']));
    expect(needsReview(row)).toBe(false);
    expect(reasonsOf(row)).toEqual(['Some characters were corrected.']);
  });

  it('text the phone was unsure of is flagged', () => {
    const p = new OcrPage().cells(100, { 40: 'ART 20', 250: 'MWF', 520: '1:20 PM - 2:25 PM', 900: 'BE 152' }, { confidence: 0.3 });
    const row = single(parse(p));
    expect(row.issues.has('unsureText')).toBe(true);
    expect(needsReview(row)).toBe(true);
  });

  it.each([
    ['1:20 PM - 2:25 PM', 'Crown Classroom'],
    ['1:20 PM - 2:25 PM', 'Soc Sci 2'],
    ['1:20 PM - 2:25 PM 3:30 PM', 'Thimann 101'],
    ['1:20 PM 2:25 PM -', 'Thimann 101'],
  ])('a cell of a table that was cut or has words of another row is flagged: %s in %s', (time, room) => {
    const row = single(table({ 40: 'Course', 180: 'Days', 300: 'Time', 660: 'Room' }, { 40: 'CSE 30', 180: 'TuTh', 300: time, 660: room }));
    expect([row.start, row.end, row.location]).toEqual(['13:20', '14:25', room]);
    expect(issuesOf(row)).toEqual(new Set<RowIssue>(['unsureText']));
  });

  it.each(['1:20 PM - 2:25 PM -', '1:20 PM to 2:25 PM', '1:20 PM 2:25 PM'])('a whole time under the heading of the starts is not: %s', (time) => {
    const row = single(table({ 40: 'Course', 180: 'Days', 300: 'Start', 560: 'End', 660: 'Room' }, { 40: 'CSE 30', 180: 'TuTh', 300: time, 660: 'Thimann 101' }));
    expect([row.start, row.end]).toEqual(['13:20', '14:25']);
    expect(issuesOf(row)).toEqual(new Set());
  });

  it('a course read with a guess in it is flagged', () => {
    const row = single(parse(oneRow('MWF', '1:20 PM - 2:25 PM', { course: 'BIOLI' })));
    expect(row.course).toBe('BIOL 1');
    expect(row.issues.has('guessedCourse')).toBe(true);
    expect(needsReview(row)).toBe(true);
  });

  it('what is missing comes first in the reasons, and a row can be missing several things', () => {
    const row = single(parse(new OcrPage().cells(100, { 520: '1:20 PM - 2:25 PM' })));
    expect(row.issues.has('noCourse') && row.issues.has('noDays')).toBe(true);
    expect(reasonsOf(row).slice(0, 2).sort()).toEqual(['No course was found.', 'No days were found.']);
    expect(needsReview(row)).toBe(true);
    expect(row.confidence).toBeLessThan(0.5);
  });
});

describe('repeats and noise', () => {
  it('a class that appears twice is kept once, and the repeat is mentioned', () => {
    const p = new OcrPage()
      .cells(100, { 40: 'ART 20', 250: 'MWF', 520: '1:20 PM - 2:25 PM', 900: 'BE 152' })
      .cells(160, { 40: 'ECON 1', 250: 'TuTh', 520: '5:20 PM - 6:55 PM', 900: 'BE 165' })
      .cells(220, { 40: 'ART 20', 250: 'MWF', 520: '1:20 PM - 2:25 PM', 900: 'BE 152' });
    const result = parse(p);
    expect(result.rows).toHaveLength(2);
    expect(result.notes).toEqual(['Skipped a class that appeared more than once.']);
  });

  it.each([
    [['MWF', ''], [[0, 2, 4], []]],
    [['', 'MWF'], [[], [0, 2, 4]]],
    [['Mo', '', 'We'], [[0, 2], []]],
    [['', 'Mo', 'We'], [[], [0, 2]]],
    [['', ''], [[]]],
  ] as [string[], number[][]][])('a row whose days were not read is kept beside the same class with days: %j', (cells, days) => {
    const p = new OcrPage();
    cells.forEach((d, i) => p.cells(100 + 60 * i, { 40: 'ART 20', 250: d, 520: '1:20 PM - 2:25 PM', 900: 'BE 152' }));
    const { rows } = parse(p);
    expect(rows.map((r) => r.days)).toEqual(days);
    expect(rows.map((r) => r.issues.has('noDays'))).toEqual(days.map((d) => d.length === 0));
  });

  it('the same line read twice at the same place is one line', () => {
    const p = oneRow('MWF', '1:20 PM - 2:25 PM');
    const twice = new RecognizedText(1200, 1600, [...p.lines, ...p.lines]);
    expect(parseSchedule(twice).rows).toHaveLength(1);
  });

  it('lines that are not classes, between and around the rows, are ignored', () => {
    const p = new OcrPage()
      .line(40, 40, 'Fall 2026 - My Schedule')
      .cells(100, { 40: 'ART 20', 250: 'MWF', 520: '1:20 PM - 2:25 PM', 900: 'BE 152' })
      .line(40, 140, '| | | ||')
      .line(40, 180, '• • •')
      .line(40, 220, 'Updated just now')
      .cells(260, { 40: 'ECON 1', 250: 'TuTh', 520: '5:20 PM - 6:55 PM', 900: 'BE 165' })
      .line(40, 320, 'Total units 10.00')
      .line(800, 360, 'Printer Friendly Page');
    expect(briefs(parse(p))).toEqual(['ART 20 |  | [0, 2, 4] | 13:20-14:25 | BE 152', 'ECON 1 |  | [1, 3] | 17:20-18:55 | BE 165']);
  });

  it('a sentence that names columns is no heading of the classes below it', () => {
    const below = (...lines: string[]) => briefs(parse(lines.reduce((page, text, i) => page.line(40, 60 + 48 * i, text), new OcrPage())));
    const [first, second] = ['MWF 9:20 AM - 10:25 AM Thimann 101', 'TuTh 1:20 PM - 2:25 PM BE 152'];
    const classes = ['CSE 30 |  | [0, 2, 4] | 09:20-10:25 | Thimann 101', 'ART 20 |  | [1, 3] | 13:20-14:25 | BE 152'];
    expect(below('The day, time and room of a class can change before the quarter starts.', `CSE 30 ${first}`, `ART 20 ${second}`)).toEqual(classes);
    expect(below('All sections of the class start in week two unless the teacher says so.', 'CSE 30', first, 'ART 20', second)).toEqual(classes);
  });

  it('`Class` heads the courses also far left of `Section`, but not in a menu beside the table', () => {
    const far = table(
      { 40: 'Class', 160: 'Title', 460: 'Section', 570: 'Days', 660: 'Time', 900: 'Room' },
      { 40: 'CSE 30', 160: 'Sample Systems', 460: '01', 570: 'TuTh', 660: '1:20 PM - 2:25 PM', 900: 'Thimann 101' },
    );
    const beside = table(
      { 40: 'Class', 160: 'Days', 270: 'Time', 520: 'Course', 640: 'Section', 760: 'Room' },
      { 160: 'TuTh', 270: '1:20 PM - 2:25 PM', 520: 'CSE 30', 640: '01', 760: 'Thimann 101' },
    );
    const titled = table(
      { 460: 'CSE 30 - Sample Systems' },
      { 40: 'Class', 460: 'Section', 570: 'Component', 700: 'Days & Times', 980: 'Room' },
      { 460: '01', 570: 'Lecture', 700: 'TuTh 1:20 PM - 2:25 PM', 980: 'Thimann 101' },
    );
    expect([far, beside, titled].flatMap(briefs)).toEqual([
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
      'CSE 30 |  | [1, 3] | 13:20-14:25 | Thimann 101',
      'CSE 30 | Lecture | [1, 3] | 13:20-14:25 | Thimann 101',
    ]);
  });

  it('prices and other numbers that look a little like times are not classes', () => {
    const p = new OcrPage()
      .cells(100, { 40: 'Soup', 600: '5.50 - 6.50' })
      .cells(160, { 40: 'Units', 600: '5.00' })
      .cells(220, { 40: 'Sale', 600: '10.00 - 12.00' });
    const result = parse(p);
    expect(result.rows).toEqual([]);
    expect(result.problem).toBe('noClasses');
  });
});

describe('words and lines', () => {
  it('a line given without its words is spread over its box by length', () => {
    const reading = new RecognizedText(1000, 1000, [recognizedLine('ART 20 MWF 1:20 PM - 2:25 PM BE 152', new Box(0, 100, 700, 130))]);
    const tokens = tokensOf(reading);
    expect(tokens.map((t) => t.text)).toEqual(['ART', '20', 'MWF', '1:20', 'PM', '-', '2:25', 'PM', 'BE', '152']);
    expect(tokens[0]!.left).toBe(0);
    expect(tokens[tokens.length - 1]!.right).toBeCloseTo(700, 9);
    expect(parseSchedule(reading).rows).toHaveLength(1);
  });

  it('a word the phone placed wrongly, with a box twice as tall as the text, stays on its own line', () => {
    const normal = 24.0;
    const tokens = [
      new Token('We', new Box(964, 594, 1000, 638), 1),
      new Token('12:00PM-', new Box(1006, 590, 1100, 637), 1),
      new Token('1:05PM', new Box(971, 622, 1050, 649), 1),
    ];
    const lines = visualLines(tokens, normal);
    expect(lines.map((l) => l.text)).toEqual(['12:00PM- We'.split(' ').reverse().join(' '), '1:05PM']);
  });

  it('ordinary text height ignores boxes that are taller because two lines were read together', () => {
    const tokens = [
      ...Array.from({ length: 20 }, (_, i) => new Token(`word${i}`, new Box(0, i * 30.0, 50, i * 30.0 + 20), 1)),
      ...Array.from({ length: 6 }, (_, i) => new Token(`tall${i}`, new Box(0, 700 + i * 60.0, 50, 700 + i * 60.0 + 44), 1)),
    ];
    expect(typicalHeight(tokens)).toBe(20);
  });

  it('words with impossible positions are dropped', () => {
    const reading = new RecognizedText(1000, 1000, [
      recognizedLine('ART 20', new Box(NaN, 100, 200, 130)),
      recognizedLine('ECON 1 TuTh 9:50 AM - 11:25 AM BE 152', new Box(0, 200, 500, 230), {
        words: [{ text: 'ECON', box: new Box(0, Infinity, 50, 230) }],
      }),
    ]);
    expect(() => parseSchedule(reading)).not.toThrow();
  });
});

describe('bad input', () => {
  it('nothing in the picture', () => {
    const result = parseSchedule(new RecognizedText(100, 100, []));
    expect(result.rows).toEqual([]);
    expect(result.problem).toBe('noText');
  });

  it('lines of only spaces count as nothing', () => {
    const result = parseSchedule(new RecognizedText(100, 100, [recognizedLine('   ', new Box(0, 0, 10, 10))]));
    expect(result.problem).toBe('noText');
  });

  it('text that is not a schedule', () => {
    const p = new OcrPage()
      .line(40, 40, 'Corner Cafe - Lunch Menu')
      .cells(100, { 40: 'Margherita Pizza', 700: '$12.50' })
      .cells(160, { 40: 'Caesar Salad', 700: '$9.00' });
    const result = parse(p);
    expect(result.rows).toEqual([]);
    expect(result.problem).toBe('noClasses');
  });

  it('boxes with no size do not break the reading', () => {
    const lines = Array.from({ length: 5 }, (_, i) =>
      recognizedLine('ART 20 MWF 1:20 PM - 2:25 PM BE 152', new Box(0, i * 30.0, 0, i * 30.0)),
    );
    expect(() => parseSchedule(new RecognizedText(100, 100, lines))).not.toThrow();
  });

  it('a great many lines are read in good time', () => {
    const random = new DartRandom(7);
    const p = new OcrPage({ height: 90000 });
    for (let i = 0; i < 4000; i++) {
      p.cells(
        i * 20.0,
        new Map([
          [40, `ART ${random.nextInt(300)}`],
          [250, 'MWF'],
          [520, '1:20 PM - 2:25 PM'],
          [900, `BE ${random.nextInt(999)}`],
        ]),
      );
    }
    const started = performance.now();
    const result = parse(p);
    const elapsed = performance.now() - started;
    expect(result.rows.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(20_000);
  }, 30_000);

  it('a very long line', () => {
    const p = new OcrPage({ width: 200000 }).line(0, 0, Array(3000).fill('MWF 1:20 PM - 2:25 PM').join(' '));
    expect(() => parse(p)).not.toThrow();
  });

  it('random words and numbers never raise an error', () => {
    const random = new DartRandom(42);
    const vocabulary = [
      'ART', '20', 'MWF', 'TuTh', '1:20', 'PM', 'AM', '-', '–', 'BE', '152', 'Lecture', 'Section', 'Room', 'Days',
      '&', 'Times', 'Class', 'Nbr', 'Status', 'Enrolled', 'Dropped', '09/24/2026', ':45PM', 'O', 'l', '|', '5.00',
      'Kresge', 'TBA', 'Online', 'Instructor', 'Component', 'Start/End', 'Date', '01A', '20001', '2918301', 'Mo', 'We',
      'Fr', '12:00PM-', '•',
    ];
    for (let round = 0; round < 150; round++) {
      const p = new OcrPage({ charWidth: 4 + random.nextInt(14), textHeight: 8 + random.nextInt(40) });
      for (let i = 0; i < 1 + random.nextInt(40); i++) {
        const cells = new Map<number, string>();
        for (let c = 0; c < 1 + random.nextInt(5); c++) {
          const x = random.nextInt(1000);
          const count = 1 + random.nextInt(5);
          cells.set(x, Array.from({ length: count }, () => vocabulary[random.nextInt(vocabulary.length)]!).join(' '));
        }
        p.cells(random.nextInt(1500), cells, { confidence: random.nextDouble() });
      }
      const result = parse(p);
      for (const row of result.rows) {
        expect(row.confidence).toBeGreaterThanOrEqual(0);
        expect(row.confidence).toBeLessThanOrEqual(1);
        expect(row.days.every((d) => d >= 0 && d <= 6)).toBe(true);
        if (row.start !== null && row.end !== null) expect(row.end > row.start).toBe(true);
      }
    }
  });
});

describe('days beside an instructor or room', () => {
  const time = '9:20 AM - 10:25 AM';
  it.each([
    [`${time} T R Carson, James`, [1], true],
    [`T Th, J. Carson, ${time}`, [1, 3], false],
    [`${time} TU TH 101 Thimann`, [1, 3], false],
    [`Smith, J. T. Th. ${time}`, [3], true],
    [`${time} T. R. Su, T.`, [1], true],
    [`${time} MWF, M. Su`, [0, 2, 4], true],
    [`Tu, W | ${time} | R. Carson`, [1, 2], true],
    [`${time} W | S. Moon`, [2], false],
    [`${time} Tu • F Garcia`, [1], false],
    [`${time} T R Carson Acad 240`, [1], true],
    [`${time} T, Th | S 12`, [1, 3], false],
    [`Tu, W | ${time} | FR 12`, [1, 2], true],
    [`${time} TH FR, F. R. Mohan`, [3, 4], true],
    [`Hu, T. W. T. Th. ${time}`, [3], true],
    [`${time} W · R. Patel`, [2], false],
    [`Tu, W ; ${time} ; FR 12`, [1, 2], true],
    [`Tu, W : ${time} : FR 12`, [1, 2], true],
    [`Tu, W @ ${time} @ FR 12`, [1, 2], true],
    [`Section M | W | ${time}`, [0, 2], true],
    [`${time} TUE | Sat Prep`, [1, 5], true],
    [`${time} Tue | Wed. Lab`, [1, 2], true],
    [`${time} M | R for Data`, [0, 3], true],
    [`The Sun ${time} MWF`, [6], true],
    [`Mo, F | ${time} | Dr. R. Lee`, [3], true],
    [`${time} We, W. Mo`, [0], true],
    [`R. Smith, M., ${time}`, [3], true],
    [`${time} Sa Su, J. Carson`, [5], true],
    [`${time} W S. Moon`, [2, 5], false],
    [`${time} T R Smith`, [1, 3], false],
    [`T. R. Su, T. ${time}`, [1], true],
    [`${time} Tu, W | Su Kim`, [6], true],
    [`Mo, F | ${time} | Th. Becker`, [3], true],
    [`TH 110; Th, F; ${time}`, [3], true],
    [`TuTh | We the People | ${time}`, [2], true],
    [`${time} We the People MWF`, [2], true],
    [`MWF | The Sun | ${time}`, [6], true],
    [`M 1/4/2027 - 3/12/2027 ${time}`, [0], false],
    [`Lec M | W | F ${time}`, [0, 2, 4], false],
    [`Reyes: M | W ${time}`, [0, 2], true],
    [`W | S. Moon ${time}`, [2], true],
    [`Fri Sat ${time}`, [4, 5], false],
    [`Fri/Sun ${time}`, [4, 6], false],
    [`Mon Thu Fri Sat ${time}`, [0, 3, 4, 5], false],
    [`MWF, J. Smith, ${time}`, [0, 2, 4], false],
    [`Mon Wed Fri, J. Smith, ${time}`, [0, 2, 4], false],
    [`TuTh J. Wei ${time}`, [1, 3], false],
    [`Section F1 ${time} TuTh`, [1, 3], false],
    [`MWF Room WI ${time}`, [0, 2, 4], false],
    [`MIT - ${time} - MWF`, [0, 2, 4], false],
    [`TI MWF ${time}`, [0, 2, 4], false],
    [`M RI ${time}`, [0], true],
    [`MI W ${time}`, [2], true],
    [`${time} TU TH SA 101A`, [1, 3], true],
    [`M W F 3 Thimann ${time}`, [0, 2, 4], false],
    [`${time}, M`, [0], false],
    [`${time} • Lecture T80: 01/04/2027 | Fri`, [4], false],
    ['TuTh Lab M1 10:20 AM - 11:25 AM', [1, 3], false],
    ['TuTh Media Theater M110: 12:00 PM - 1:05 PM', [1, 3], false],
    ['TuTh Media Theater M110;11 AM - 12:05 PM', [1, 3], true],
    ['9AM - 10AM M | W | F', [0, 2, 4], false],
    [`FRI, Kim, R., ${time}`, [4], true],
    [`${time} M | Tu, F.I Kresge 321`, [0], false],
    [`${time} MoI Fr`, [4], true],
    [`lWE/FR | ${time}`, [4], true],
    [`${time} Mo 1 We | Fr`, [0], true],
  ] as const)('%s', (text, days, review) => {
    const { rows } = parse(new OcrPage().line(60, 100, 'CSE 30').line(60, 160, text).line(60, 220, 'Classroom Unit 2'));
    expect(rows.map((row) => [row.days, needsReview(row)])).toEqual([[days, review]]);
  });

  it.each([
    ['TuTh | J. Wei| 11:40 AM - 1:15 PM', [1, 3], false],
    ['TuTh | J. Wei 11:40 AM - 1:15 PM', [2], true],
    ['Mori Wl 11:40 AM - 1:15 PM | TuTh', [2], true],
  ] as const)('%s on a page with bars', (text, days, review) => {
    const page = new OcrPage().line(60, 100, 'MATH 19A').line(60, 160, 'MWF | 9:20 AM - 10:25 AM').line(60, 220, 'Thimann Lecture 003');
    const { rows } = parse(page.line(60, 340, 'CSE 30').line(60, 400, text).line(60, 460, 'Classroom Unit 2'));
    expect(rows.map((row) => [row.days, needsReview(row)])).toEqual([[[0, 2, 4], false], [days, review]]);
  });
});

describe('a letter or a 1 that can be a bar', () => {
  const ask = 'Some of this was hard to read.';
  const fields = (row: ParsedRow) => [row.course, row.days, row.start, row.location, ...(needsReview(row) ? reasonsOf(row) : [])];
  // the first class on a page where the second one shows printed bars
  const beside = (other: string, ...first: string[]) => {
    const page = new OcrPage();
    [...first, '', 'MATH 19A', other, 'Science 2'].forEach((text, i) => page.line(60, 100 + 50 * i, text));
    const [row, last] = parse(page).rows;
    expect(fields(last!)).toEqual(['MATH 19A', [1, 3], '13:00', 'Science 2']);
    return fields(row!);
  };
  const beforeTime = 'TuTh | 1:00 PM - 2:30 PM';
  const betweenDays = 'Tu | Th 1:00 PM - 2:30 PM';

  it.each([
    ['Mo Wei 9:20 AM - 10:25 AM', beforeTime, [0, 2], '09:20'],
    ['Wei 9:20 AM - 10:25 AM', beforeTime, [2], '09:20'],
    ['M W F1 9:20 AM - 10:25 AM', beforeTime, [0, 2, 4], '09:20'],
    ['MWI9:20 AM - 10:25 AM', beforeTime, [0, 2], '09:20'],
    ['MWF I2:40 PM - 3:45 PM', beforeTime, [0, 2, 4], '14:40'],
    ['MIT 9:20 AM - 10:25 AM', betweenDays, [0, 1], '09:20'],
    ['MI W 9:20 AM - 10:25 AM', betweenDays, [0, 2], '09:20'],
    ['W.9:20 AM - 10:25 AM', beforeTime, [2], '09:20'],
    ['MWF-2:40 PM - 3:45 PM', beforeTime, [0, 2, 4], '14:40'],
    ['WeI2:40 PM - 3:45 PM', beforeTime, [2], '14:40'],
    ['MO WE FRI2:40 PM - 1:45 PM', beforeTime, [0, 2, 4], '12:40'],
    ['MWF]1:00 AM - 12:15 PM', beforeTime, [0, 2, 4], '01:00'],
    ['TuTh Lab T10:40 AM - 11:45 AM', beforeTime, [1], '10:40'],
    ['TuTh Lab T- 10:40 AM - 11:45 AM', beforeTime, [1], '10:40'],
    ['MWF, Mel T.10:40 AM - 11:45 AM', beforeTime, [1], '10:40'],
  ])('is marked in %s beside %s', (when, other, days, start) => {
    expect(beside(other, 'CSE 101', when, 'BE 152')).toEqual(['CSE 101', days, start, 'BE 152', ...((when.startsWith('TuTh Lab') || when.startsWith('MWF, Mel')) ? ['The days may be wrong.'] : []), ask]);
  });

  it('is marked in a time that goes on in the next line', () => {
    expect(beside(beforeTime, 'CSE 101', 'Mo Wei 9:20 AM -', '10:25 AM', 'BE 152')).toEqual(['CSE 101', [0, 2], '09:20', 'BE 152', ask]);
    expect(beside(beforeTime, 'CSE 101', 'MWF I2:40 PM -', '3:45 PM', 'BE 152')).toEqual(['CSE 101', [0, 2, 4], '14:40', 'BE 152', ask]);
    const corrected = 'Some characters were corrected.';
    expect(beside(beforeTime, 'CSE 101', 'WF WWI2:40 PM -', '3:45 PM', 'BE 152')).toEqual(['CSE 101', [2, 4], '12:40', 'BE 152', ask, corrected]);
    expect(beside(beforeTime, 'CSE 101', 'MWF |2:00 PM -', '1:05 PM', 'BE 152')).toEqual(['CSE 101', [0, 2, 4], '12:00', 'BE 152']);
  });

  it.each([
    [' I House 12', 'House 12'],
    [' 1 Main St 5', 'Main St 5'],
    [' I 1 Main St 5', '1 Main St 5'],
    [' ] TBA', 'TBA'],
    ['I TBA', 'TBA'],
  ])('is marked before the room:%s', (end, room) => {
    expect(beside(beforeTime, 'CSE 101', `MWF 9:20 AM - 10:25 AM${end}`, 'BE 152')).toEqual(['CSE 101', [0, 2, 4], '09:20', room, ask]);
  });

  it('is marked in a table', () => {
    const page = new OcrPage()
      .cells(60, { 40: 'Course', 300: 'Days', 500: 'Time', 800: 'Room' })
      .cells(130, { 40: 'CSE 101', 300: 'Mo Wei', 500: '9:20 AM - 10:25 AM', 800: 'Classroom Unit 2' })
      .cells(200, { 40: 'MATH 19A', 300: 'TuTh |', 500: '1:00 PM - 2:30 PM', 800: 'Science 2' });
    expect(parse(page).rows.map(fields)).toEqual([
      ['CSE 101', [0, 2], '09:20', 'Classroom Unit 2', ask],
      ['MATH 19A', [1, 3], '13:00', 'Science 2'],
    ]);
  });

  it('keeps the street number joined to the time on a page without bars', () => {
    const { rows } = parse(new OcrPage().line(60, 100, 'CSE 101').line(60, 150, 'MWF 13:20 - 14:251 Main St 5'));
    expect(rows.map((row) => [row.end, row.location, needsReview(row)])).toEqual([['14:25', '1 Main St 5', true]]);
  });

  it('is marked right after a time without AM or PM', () => {
    expect(beside(beforeTime, 'CSE 101', 'MWF 13:20 - 14:251 Main St 5')).toEqual(['CSE 101', [0, 2, 4], '13:20', 'Main St 5', ask]);
  });

  it.each([
    ['WeI2:40 PM - 3:45 PM', [2], '14:40'],
    ['MOWEFRI2:40 PM - 1:45 PM', [0, 2, 4], '12:40'],
  ])('is marked on a page without bars: %s', (when, days, start) => {
    const page = new OcrPage().line(60, 100, 'CSE 101').line(60, 150, when).line(60, 200, 'BE 152');
    expect(parse(page).rows.map(fields)).toEqual([['CSE 101', days, start, 'BE 152', ...(when.startsWith('TuTh Lab') ? ['The days may be wrong.'] : []), ask]]);
  });

  it('is no bar at the end of a column or in the next course', () => {
    const page = new OcrPage()
      .cells(60, { 40: 'Room', 300: 'Time', 640: 'Course', 900: 'Days' })
      .cells(130, { 40: 'Bldg F 1', 300: '9:20 AM - 10:25 AM', 640: 'CSE 101', 900: 'MWF' })
      .cells(200, { 40: 'Lab W I', 300: '12:40 PM - 3:45 PM', 640: 'CSE 102', 900: 'Tu |' })
      .cells(270, { 40: 'Science 2', 300: '13:20 - 14:25', 640: 'AM 1', 900: 'TuTh |' });
    expect(parse(page).rows.map(fields)).toEqual([
      ['CSE 101', [0, 2, 4], '09:20', 'Bldg F 1'],
      ['CSE 102', [1], '12:40', 'Lab W I'],
      ['AM 1', [1, 3], '13:20', 'Science 2'],
    ]);
  });

  it('is a bar if it is a bracket', () => {
    expect(beside(betweenDays, 'CSE 101', 'FRI] 1:20PM-2:25PM ] Bldg T 1')).toEqual(['CSE 101', [4], '13:20', 'Bldg T 1']);
    expect(beside(betweenDays, 'CSE 101', 'MWF 9:20 AM - 10:25 AM ] 1 Main St 5')).toEqual(['CSE 101', [0, 2, 4], '09:20', '1 Main St 5']);
  });

  it.each([
    ['MWF9:20 AM - 10:25 AM', [0, 2, 4], '09:20'],
    ['M]9:20 AM - 10:25 AM', [0], '09:20'],
    ['MWF I 9:20 AM - 10:25 AM', [0, 2, 4], '09:20'],
    ['MW 1 8:00 AM - 9:05 AM', [0, 2], '08:00'],
    ['MO FR 1I:00 AM - 12:15 PM', [0, 4], '11:00'],
    ['TuTh W12:11:O0 AM - 12:15 PM', [1, 3], '11:00'],
    ['Mo Fr M2:12:40 PM - 3:45 PM', [0, 4], '12:40'],
  ])('is not marked if it changes neither the days nor the time: %s', (when, days, start) => {
    expect(beside(beforeTime, 'CSE 101', when, 'BE 152')).toEqual(['CSE 101', days, start, 'BE 152']);
  });

  it.each(['WRIT 1', 'MERR 1', 'TIM 1'])('is not the number of the course %s', (course) => {
    expect(beside(beforeTime, `${course} 9:20 AM - 10:25 AM MWF`, 'BE 152')).toEqual([course, [0, 2, 4], '09:20', 'BE 152']);
  });
});

function readPhoto(cells: [number, number, string][], width = 8, height = 20, pageWidth = 2048, pageHeight = 1024) {
  const lines = cells.map(([left, y, text]) => {
    let x = left;
    const words = text.split(' ').map((word) => {
      const box = new Box(x, y, x + width * word.length, y + height);
      x = box.right + width;
      return { text: word, box };
    });
    return { text, words, box: new Box(left, y, x - width, y + height), confidence: 1 };
  });
  return parseSchedule(new RecognizedText(pageWidth, pageHeight, lines));
}

function positioned(cells: [number, number, string][], width = 8, height = 20, pageWidth = 2048, pageHeight = 1024) {
  return readPhoto(cells, width, height, pageWidth, pageHeight).rows;
}

describe('ownership of days and clocks', () => {
  function spaced(name: string, heading = 250, first = 'M', second = 'W') {
    return positioned([
      [30, 20, 'Course'],
      [180, 20, 'Days'],
      [heading, 20, 'Instructor'],
      [490, 20, 'Time'],
      [750, 20, 'Room'],
      [30, 80, 'CSE 30'],
      [180, 80, first],
      [215, 80, second],
      [250, 80, name],
      [490, 80, '8:00AM - 9:00AM'],
      [750, 80, 'Cowell Acad 113'],
    ])[0]!;
  }
  it.each(['F Smith', 'F. Smith', 'F M Smith', 'T Smith', 'S Smith', 'Sa Smith'])('keeps %s with the instructor', (name) => {
    expect(spaced(name).days).toEqual([0, 2]);
  });
  it('uses the gap to the surname when the heading is offset', () => {
    expect(spaced('F Smith', 278).days).toEqual([0, 2]);
    expect(spaced('F Smith', 278).issues.has('guessedDays')).toBe(true);
    expect(spaced('F Smith', 278, 'T', 'R').days).toEqual([1, 3]);
  });
  it('keeps a final day with no surname', () => {
    expect(spaced('F').days).toEqual([0, 2, 4]);
  });
  it('questions a day from another column beside detached days', () => {
    const rows = positioned(
      [
        [30, 20, 'Class'],
        [145, 20, 'Day'],
        [241, 20, 'Time'],
        [356, 20, 'Instructor'],
        [462, 20, 'Room'],
        [30, 237, 'ECON 113'],
        [241, 237, '14:00 - 17:00'],
        [356, 237, 'A Friday'],
        [462, 237, 'Cowell Acad 113'],
        [145, 252, 'M W'],
      ],
      7.5,
    );
    expect(rows[0]!.issues.has('guessedDays') || rows[0]!.days.join('') === '02').toBe(true);
  });
  it('checks both shifted rows when the last days are left over', () => {
    const rows = positioned(
      [
        [30.0, 20.0, 'Course'],
        [162.77, 20.0, 'Description'],
        [340.83, 20.0, 'Days'],
        [472.74, 20.0, 'Instructor'],
        [634.84, 20.0, 'Time'],
        [849.31, 20.0, 'Location'],
        [30.0, 55.48, 'SOCY 1'],
        [162.77, 55.48, 'World Music'],
        [340.83, 55.48, 'Mon Wed Fri'],
        [483.15, 55.48, 'A Friday'],
        [634.84, 55.48, '8:00AM - 9:05AM'],
        [849.31, 55.48, 'Merrill Acad 102'],
        [30.0, 84.85, 'PHIL 11'],
        [162.77, 84.85, 'Statistics'],
        [340.83, 84.85, 'Mon Wed'],
        [483.15, 84.85, 'S. Moore'],
        [634.84, 84.85, '1:30PM - 3:05PM'],
        [849.31, 84.85, 'Nat Sci 2 Annex 101'],
        [30.0, 114.23, 'ECON 113'],
        [162.77, 114.23, 'Modern'],
        [498.78, 114.23, 'Staff'],
        [634.84, 114.23, '1:00PM - 2:00PM'],
        [162.77, 140.34, 'Physics for'],
        [849.31, 140.34, 'Oakes 222'],
        [162.77, 166.44, 'Engineers'],
        [340.83, 166.44, 'Wed'],
        [30.0, 195.82, 'LIT 1'],
        [162.77, 195.82, 'History of'],
        [483.15, 195.82, 'Mo Salah'],
        [634.84, 195.82, '1:20PM - 2:25PM'],
        [162.77, 221.92, 'Art in'],
        [849.31, 221.92, 'Soc Sci 2 075'],
        [162.77, 248.03, 'Europe'],
        [340.83, 248.03, 'Mon Wed Fri'],
        [30.0, 277.41, 'MATH 19A'],
        [162.77, 277.41, 'Introduction'],
        [483.15, 277.41, 'L Nguyen'],
        [634.84, 277.41, '1:00PM - 2:00PM'],
        [849.31, 290.46, 'Kresge Acad 3201'],
        [162.77, 303.51, 'to Economics'],
        [340.83, 303.51, 'Wed'],
      ],
      10.416423738375308,
    );
    expect(rows.filter((r) => r.issues.has('guessedDays')).map((r) => r.course)).toEqual(['LIT 1', 'MATH 19A']);
  });
});

describe('titles beside meetings and menus', () => {
  it.each(['DIS', 'LAB', 'LEC', 'SEM', 'STU', 'XYZ'])('keeps a timed %s section inside its table', (code) => {
    const rows = positioned([
      [40, 60, 'CSE 30 - Programming'],
      [40, 140, 'Section'],
      [310, 140, 'Days & Times'],
      [640, 140, 'Room'],
      [40, 180, 'LEC 01'],
      [310, 180, 'MoWe 5:20PM - 6:55PM'],
      [640, 180, 'Cowell Acad 113'],
      [40, 220, code + ' 01A - Discussion'],
      [310, 220, 'Fr 8:00AM - 9:05AM'],
      [640, 220, 'Merrill Acad 102'],
      [40, 260, 'LAB 01B - Laboratory'],
      [310, 285, 'Tu 8:00AM - 9:05AM'],
      [640, 285, 'Cowell Acad 113'],
    ]);
    expect(rows.map((r) => [r.course, r.days, r.start])).toEqual([
      ['CSE 30', [0, 2], '17:20'],
      ['CSE 30', [4], '08:00'],
      ['CSE 30', [1], '08:00'],
    ]);
  });
  it.each([100, 60])('chooses aligned courses with a menu at y=%s', (y) => {
    const rows = positioned([
      [20, y, 'ART 20 - Drawing'],
      [400, 60, 'CSE 30 - Programming'],
      [400, 100, 'Enrolled'],
      [400, 140, 'Class Nbr'],
      [550, 140, 'Section'],
      [670, 140, 'Days & Times'],
      [1000, 140, 'Room'],
      [400, 170, '20021'],
      [550, 170, '01'],
      [670, 170, 'MoWe 5:20PM - 6:55PM'],
      [1000, 170, 'Cowell Acad 113'],
      [20, y + 200, 'HIS 10 - History'],
      [400, 260, 'ECON 113 - Econometrics'],
      [400, 300, 'Enrolled'],
      [400, 340, 'Cass Nor'],
      [550, 340, 'Section'],
      [670, 340, 'Dover'],
      [1000, 340, 'Room'],
      [400, 370, '20022'],
      [550, 370, '01'],
      [670, 370, 'TuTh 9:50AM - 11:25AM'],
      [1000, 370, 'Merrill Acad 102'],
    ]);
    expect(rows.map((r) => [r.course, r.days])).toEqual([
      ['CSE 30', [0, 2]],
      ['ECON 113', [1, 3]],
    ]);
  });
});

it('asks for the course when two titles align with the same table', () => {
  const rows = positioned([
    [40, 35, 'ART 20 - Drawing'],
    [40, 60, 'CSE 30 - Programming'],
    [40, 110, 'Section'],
    [310, 110, 'Days & Times'],
    [640, 110, 'Room'],
    [40, 160, 'LEC 01'],
    [310, 160, 'MoWe 5:20PM - 6:55PM'],
    [640, 160, 'Cowell Acad 113'],
  ]);
  expect(rows[0]!.issues.has('guessedCourse')).toBe(true);
});

it('checks all blocks that change days with inset weekday names', () => {
  const rows = positioned([
    [60, 20, 'Mon'],
    [460, 20, 'Tue'],
    [860, 20, 'Wed'],
    [1260, 20, 'Thu'],
    [1660, 20, 'Fri'],
    [270, 90, 'CSE 30'],
    [270, 115, '8:00AM - 10:00AM'],
    [270, 140, 'Cowell Acad 113'],
    [670, 240, 'HIS 10'],
    [670, 265, '1:00PM - 3:00PM'],
    [670, 290, 'Merrill Acad 102'],
    [828, 400, 'MATH 19A'],
    [828, 425, '3:00PM - 5:00PM'],
    [828, 450, 'Merrill Acad 102'],
  ]);
  expect(rows.filter((r) => r.issues.has('guessedDays')).map((r) => r.course)).toEqual(expect.arrayContaining(['CSE 30', 'HIS 10']));
  expect(rows).toHaveLength(3);
});
it('keeps a separate final day next to another initial', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [245, 20, 'Instructor'],
    [490, 20, 'Time'],
    [750, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [180, 80, 'M'],
    [208, 80, 'W'],
    [236, 80, 'F'],
    [253, 80, 'W Smith'],
    [490, 80, '8:00AM - 9:00AM'],
    [750, 80, 'Cowell Acad 113'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2, 4]);
});

it('does not move the instructor heading onto repeated day letters', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [300, 20, 'Instructor'],
    [490, 20, 'Time'],
    [750, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [180, 80, 'M'],
    [220, 80, 'W'],
    [280, 80, 'F M Lee'],
    [490, 80, '8:00AM - 9:00AM'],
    [750, 80, 'Cowell Acad 113'],
    [30, 140, 'ECON 113'],
    [180, 140, 'T'],
    [220, 140, 'R'],
    [300, 140, 'T Smith'],
    [490, 140, '2:00PM - 3:00PM'],
    [750, 140, 'Oakes 222'],
  ]);
  expect(rows.map((r) => r.days)).toEqual([
    [0, 2],
    [1, 3],
  ]);
});

it('allows adjacent time ranges to fill a line wider than one day', () => {
  const rows = positioned([
    [90, 20, 'Mon'],
    [245, 20, 'Tue'],
    [400, 20, 'Wed'],
    [30, 90, 'CSE 30'],
    [30, 115, '8:00 AM - 10:00 AM'],
    [30, 140, 'Cowell Acad 113'],
    [185, 90, 'HIS 10'],
    [185, 115, '8:00 AM - 10:00 AM'],
    [185, 140, 'Merrill Acad 102'],
  ]);
  expect(rows.map((r) => [r.course, r.days])).toEqual([
    ['CSE 30', [0]],
    ['HIS 10', [1]],
  ]);
});
it('checks a displaced time beside an empty time cell', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [510, 20, 'Time'],
    [810, 20, 'Room'],
    [30, 100, 'MATH 19A'],
    [180, 100, 'MoWeFr'],
    [510, 130, '12:00 - 13:00'],
    [810, 100, 'Oakes 222'],
    [30, 180, 'ECON 113'],
    [180, 180, 'TuTh'],
    [810, 180, 'Oakes 222'],
  ]);
  expect(rows.map((r) => [r.course, r.start])).toEqual([
    ['MATH 19A', '12:00'],
    ['ECON 113', null],
  ]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it.each(['left', 'right'])('measures a Saturday-first week from the %s edges of unequal names', (side) => {
  const names = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const headings = names.map((name, i): [number, number, string] => [25 + 280 * i + (side === 'left' ? 0 : 265 - name.length * 8), 20, name]);
  const rows = positioned([
    ...headings,
    [28, 90, 'CSE 30'],
    [28, 115, '8:00AM - 10:00AM'],
    [28, 140, 'Cowell Acad 113'],
    [588, 220, 'HIS 10'],
    [588, 245, '1:00PM - 3:00PM'],
    [588, 270, 'Merrill Acad 102'],
    [1708, 360, 'MATH 19A'],
    [1708, 385, '3:00PM - 5:00PM'],
    [1708, 410, 'Merrill Acad 102'],
  ]);
  expect(rows.map((r) => [r.course, r.days])).toEqual([
    ['CSE 30', [5]],
    ['HIS 10', [0]],
    ['MATH 19A', [4]],
  ]);
});
it('keeps a day-shaped surname with its initial across a narrow gap', () => {
  const rows = positioned([
    [38, 20, 'Course'],
    [146, 20, 'Days'],
    [228, 20, 'Professor'],
    [391, 20, 'Time'],
    [574, 20, 'Room'],
    [42, 76, 'LIT 1'],
    [146, 76, 'Mon, Wed'],
    [228, 76, 'A Friday'],
    [355, 76, '13:30 - 15:05'],
    [514, 76, 'Crown Classroom 208'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2]);
});

it('retains both Sunday blocks when the names are inset', () => {
  const rows = positioned([
    [110, 20, 'Sun'],
    [470, 20, 'Mon'],
    [830, 20, 'Tue'],
    [1190, 20, 'Wed'],
    [1550, 20, 'Thu'],
    [1910, 20, 'Fri'],
    [2270, 20, 'Sat'],
    [28, 100, 'CSE 30'],
    [208, 100, 'HIS 10'],
    [28, 125, '08:00 - 09:00'],
    [208, 125, '10:00 - 11:00'],
    [28, 150, 'Merrill Acad 102'],
    [208, 150, 'Oakes 222'],
    [1665, 460, 'MATH 19A'],
    [1665, 485, '12:00 - 13:00'],
    [1665, 510, 'Oakes 222'],
    [2250, 640, 'ECON 113'],
    [2250, 665, '14:00 - 15:00'],
    [2250, 690, 'Oakes 222'],
  ]);
  expect(rows.find((r) => r.course === 'CSE 30')?.days).toEqual([6]);
  expect(rows.find((r) => r.course === 'HIS 10')?.days).toEqual([6]);
});
it('keeps a class row ending in Day below the headings even when the time wraps', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [142, 20, 'Days & Times'],
    [283, 20, 'Room'],
    [533, 20, 'Professor'],
    [30, 50, 'LIT 1'],
    [172, 50, 'M W F'],
    [283, 50, 'Kresge Acad 3201'],
    [544, 50, 'Pat Day'],
    [154, 75, '1:20PM -'],
    [166, 99, '2:25PM'],
    [30, 142, 'STAT 5'],
    [190, 142, 'Tu'],
    [283, 142, 'Oakes 222'],
    [538, 142, 'Th. Mann'],
    [154, 166, '5:20PM -'],
    [166, 189, '6:55PM'],
  ]);
  expect(rows.map((r) => [r.course, r.days])).toEqual([
    ['LIT 1', [0, 2, 4]],
    ['STAT 5', [1]],
  ]);
});

it('keeps a right-aligned course together after a description', () => {
  const rows = positioned(
    [
      [30, 20, 'Days'],
      [98, 20, 'Room'],
      [334, 20, 'Description'],
      [570, 20, 'Class'],
      [645, 20, 'Time'],
      [30, 50, 'T'],
      [98, 50, 'Science 2'],
      [334, 50, 'World Music'],
      [558, 50, 'ANTH 2'],
      [645, 50, '09:50 - 11:25'],
      [334, 77, 'Introduction to'],
      [30, 89, 'MW'],
      [98, 89, 'Nat Sci 2 Annex 101'],
      [535, 89, 'ECON 113'],
      [645, 89, '08:00 - 09:05'],
      [334, 100, 'Economics'],
    ],
    11.52,
  );
  expect(rows.map((r) => r.course)).toEqual(['ANTH 2', 'ECON 113']);
});

it('does not move the teacher column onto repeated room numbers', () => {
  const rows = positioned([
    [30, 20, 'Time'],
    [184, 20, 'Course'],
    [288, 20, 'Room'],
    [406, 20, 'Instructor'],
    [510, 20, 'Days'],
    [30, 73, '11:40AM - 1:15PM'],
    [184, 73, 'ART 20'],
    [288, 73, 'Porter Acad'],
    [406, 73, 'Th. Mann'],
    [529, 73, 'Fri'],
    [349, 101, '144'],
    [34, 145, '1:20PM - 2:25PM'],
    [184, 145, 'CHEM 1B'],
    [334, 145, 'Crown'],
    [406, 145, 'Mo Salah'],
    [510, 145, 'Tue, Thu'],
    [303, 174, 'Classroom'],
    [349, 203, '208'],
  ]);
  expect(rows[0]!.location).toBe('Porter Acad 144');
});
it('keeps the second day before a grouped name', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [245, 20, 'Instructor'],
    [510, 20, 'Time'],
    [810, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [180, 80, 'M'],
    [212, 80, 'W'],
    [237, 80, 'Sa Jones'],
    [510, 80, '08:00 - 09:00'],
    [810, 80, 'Cowell Acad 113'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2]);
});

it('keeps a numeric section note with its course when the clock wraps', () => {
  const rows = positioned([
    [40, 60, 'CSE 30 - Programming'],
    [40, 140, 'Section'],
    [310, 140, 'Days & Times'],
    [640, 140, 'Room'],
    [40, 180, 'LEC 01'],
    [310, 180, 'MoWe 5:20PM - 6:55PM'],
    [640, 180, 'Cowell Acad 113'],
    [40, 220, 'XYZ 01A - 123'],
    [310, 245, 'Fr 8:00AM - 9:05AM'],
    [640, 245, 'Merrill Acad 102'],
  ]);
  expect(rows.map((r) => r.course)).toEqual(['CSE 30', 'CSE 30']);
});
it('checks a shifted time when the next class is several lines away and has none', () => {
  const rows = positioned(
    [
      [30, 20, 'Course'],
      [104, 20, 'Name'],
      [200, 20, 'Time'],
      [329, 20, 'Instructor'],
      [434, 20, 'Days'],
      [494, 20, 'Room'],
      [30, 226, 'LIT 1'],
      [108, 226, 'Statistics'],
      [200, 226, '10:40 - 11:45'],
      [329, 226, 'W Day'],
      [434, 226, 'F'],
      [494, 226, 'Science 2'],
      [123, 253, 'Modern'],
      [200, 253, '13:00 - 14:00'],
      [329, 253, 'T. Wu'],
      [104, 282, 'Physics for'],
      [434, 282, 'MW'],
      [30, 311, 'STAT 5'],
      [112, 311, 'Engineers'],
      [494, 311, 'Soc Sci 2 075'],
      [130, 338, 'Data'],
      [200, 338, '15:20 - 16:55'],
      [329, 338, 'Mo Salah'],
      [108, 367, 'Structures'],
      [434, 382, 'F'],
      [134, 396, 'and'],
      [30, 425, 'PSYC 1'],
      [108, 425, 'Algorithms'],
      [494, 425, 'Science 2'],
    ],
    7.39,
  );
  expect(rows.find((r) => r.course === 'STAT 5')?.issues.has('unsureText')).toBe(true);
});

it('measures unequal weekday names from their common right edge', () => {
  const rows = positioned(
    [
      [364, 20, 'Saturday'],
      [778, 20, 'Sunday'],
      [1178, 20, 'Monday'],
      [1571, 20, 'Tuesday'],
      [1957, 20, 'Wednesday'],
      [2364, 20, 'Thursday'],
      [2778, 20, 'Friday'],
      [265, 100, 'CSE 30'],
      [265, 125, '08:00 - 09:00'],
      [265, 150, 'Cowell Acad 113'],
      [826, 280, 'HIS 10'],
      [826, 305, '10:00 - 11:00'],
      [826, 330, 'Merrill Acad 102'],
      [1690, 460, 'MATH 19A'],
      [1690, 485, '12:00 - 13:00'],
      [1690, 510, 'Merrill Acad 102'],
      [2426, 640, 'ECON 113'],
      [2426, 665, '14:00 - 15:00'],
      [2426, 690, 'Oakes 222'],
    ],
    7,
  );
  expect(rows.map((r) => r.days)).toEqual([[5], [0], [2], [4]]);
});
it('keeps a detached period with the instructor beside a wrapped clock', () => {
  const rows = positioned(
    [
      [45, 150, 'Course'],
      [253, 150, 'Days'],
      [398, 150, 'Time'],
      [554, 150, 'Location'],
      [783, 150, 'Instructor'],
      [399, 206, '6:00 PM -'],
      [554, 206, 'Kresge Clrm'],
      [46, 224, 'MATH 21'],
      [251, 224, 'Th'],
      [399, 242, '8:00 PM'],
      [554, 242, '325'],
      [783, 224, 'S'],
      [802, 225, '. Rivera'],
      [44, 316, 'AM 10'],
      [253, 317, 'MoWe'],
      [400, 300, '7:10 PM -'],
      [552, 300, 'J Baskin Engr'],
      [804, 317, '. Lee'],
      [399, 334, '8:45 PM'],
      [555, 334, '152'],
    ],
    11,
  );
  expect(rows[0]!.days).toEqual([3]);
});

it('reads finals before days', () => {
  const rows = positioned(
    [
      [55, 20, 'Course'],
      [255, 20, 'Finals'],
      [455, 20, 'Days'],
      [650, 20, 'Times'],
      [880, 20, 'Room'],
      [20, 80, 'STAT 5'],
      [185, 80, 'Tuesday, Dec 8'],
      [410, 80, 'Mon, Wed, Fri'],
      [575, 80, '11:40 AM-1:15 PM'],
      [805, 80, 'Media Theater M110'],
    ],
    12.5,
    23,
    1073,
    440,
  );
  expect(rows.some((r) => r.course === 'STAT 5' && r.start === '11:40' && r.days.join('') === '024')).toBe(true);
});

it('reads finals before one day', () => {
  const rows = positioned(
    [
      [20, 20, 'Course'],
      [140, 20, 'Finals'],
      [310, 20, 'Day'],
      [420, 20, 'Class Time'],
      [560, 20, 'Location'],
      [560, 80, 'Baskin'],
      [20, 120, 'LING 50'],
      [140, 120, 'Tuesday, Dec 8'],
      [310, 120, 'Mon'],
      [420, 120, '1:30-3:05pm'],
      [560, 120, 'Auditorium'],
      [560, 150, '101'],
    ],
    11,
    22,
    832,
    800,
  );
  expect(rows.some((r) => r.course === 'LING 50' && r.start === '13:30' && r.days.join('') === '0')).toBe(true);
});

it('reads office hours before days', () => {
  const rows = positioned(
    [
      [20, 20, 'Class'],
      [140, 20, 'Office Hours'],
      [290, 20, 'Day/Time'],
      [660, 20, 'Room'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Tue 2pm'],
      [290, 60, 'MWF 9:20 AM - 10:25 AM'],
      [660, 60, 'Thimann Lecture 003'],
      [20, 95, 'MATH 19A'],
      [140, 95, 'Mon 1pm'],
      [290, 95, 'Tu 11:40 AM - 1:15 PM'],
      [660, 95, 'Cowell Acad 113'],
    ],
    10.5,
    21,
    1000,
    260,
  );
  expect(rows.some((r) => r.course === 'CSE 30' && r.start === '09:20' && r.days.join('') === '024')).toBe(true);
  expect(rows.some((r) => r.course === 'MATH 19A' && r.start === '11:40' && r.days.join('') === '1')).toBe(true);
});

it('reads row number beside the course', () => {
  const rows = positioned(
    [
      [65, 20, 'Course Name'],
      [230, 20, 'Day'],
      [365, 20, 'Times'],
      [540, 20, 'Location'],
      [65, 50, 'CRWN 1'],
      [20, 85, '3'],
      [65, 85, 'FILM 20A'],
      [200, 85, 'Tue Thu'],
      [305, 85, '9:20am - 10:25am'],
      [485, 85, 'Nat Sci 2 Annex 101'],
    ],
    12,
    21,
    973,
    245,
  );
  expect(rows.some((r) => r.course === 'FILM 20A' && r.start === '09:20' && r.days.join('') === '13')).toBe(true);
});

it('reads subject and number in two columns', () => {
  const rows = positioned(
    [
      [20, 20, 'Class Number'],
      [180, 20, 'Subject'],
      [280, 20, 'No.'],
      [350, 20, 'Day'],
      [470, 20, 'TIME'],
      [610, 20, 'Building & Room'],
      [20, 60, '26047'],
      [180, 60, 'EART'],
      [280, 60, '5'],
      [350, 60, 'Wed'],
      [470, 60, '19:10-20:45'],
      [610, 60, 'Steven Acad 150'],
    ],
    12.5,
    21,
    1310,
    480,
  );
  expect(rows.some((r) => r.course === 'EART 5' && r.start === '19:10' && r.days.join('') === '2')).toBe(true);
});

it('reads row number becomes a course number', () => {
  const rows = positioned(
    [
      [130, 20, 'Class'],
      [180, 20, 'Name'],
      [330, 20, 'Days'],
      [375, 20, '&'],
      [395, 20, 'Times'],
      [545, 20, 'Room'],
      [20, 50, '2'],
      [90, 50, 'OCEA'],
      [150, 50, '1'],
      [165, 50, 'The'],
      [200, 50, 'Oceans'],
      [360, 50, 'Online'],
      [300, 85, 'Mon'],
      [340, 85, '2:40PM-3:45PM'],
      [485, 85, 'Media'],
      [540, 85, 'Theater'],
      [605, 85, 'M110'],
      [20, 115, '4'],
    ],
    10.5,
    21,
    856,
    281,
  );
  expect(rows.some((r) => r.course === 'OCEA 1' && r.start === '14:40' && r.days.join('') === '0')).toBe(true);
});

it('reads teacher Thu Le under Lecturer', () => {
  const rows = positioned(
    [
      [20, 20, 'Class'],
      [140, 20, 'Lecturer'],
      [250, 20, 'Day/Time'],
      [620, 20, 'Room'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Thu Le'],
      [250, 60, 'MWF 9:20 AM - 10:25 AM'],
      [620, 60, 'Thimann Lecture 003'],
      [20, 95, 'MATH 19A'],
      [140, 95, 'Mo Salah'],
      [250, 95, 'Tu 11:40 AM - 1:15 PM'],
      [620, 95, 'Cowell Acad 113'],
    ],
    10.5,
    21,
    1000,
    260,
  );
  expect(rows.some((r) => r.course === 'CSE 30' && r.start === '09:20' && r.days.join('') === '024')).toBe(true);
  expect(rows.some((r) => r.course === 'MATH 19A' && r.start === '11:40' && r.days.join('') === '1')).toBe(true);
});

it('reads class name and class nbr', () => {
  const rows = positioned(
    [
      [20, 20, 'Class Name'],
      [170, 20, 'Class Nbr'],
      [330, 20, 'Day/Time'],
      [520, 20, 'Location'],
      [510, 90, 'R Carson'],
      [30, 100, 'BME 160'],
      [190, 100, '57231'],
      [310, 100, 'Tu 08:00-09:35'],
      [510, 110, 'Acad 240'],
    ],
    11,
    22,
    887,
    696,
  );
  expect(rows.some((r) => r.course === 'BME 160' && r.start === '08:00' && r.days.join('') === '1')).toBe(true);
});

it('reads days in two lines', () => {
  const rows = positioned(
    [
      [20, 20, 'Class Name'],
      [456, 20, 'Day'],
      [842, 20, 'Where'],
      [456, 80, 'Monday, Wednesday, '],
      [20, 92, 'HAVC 10: Art of Africa'],
      [698, 92, '12:00 - 13:05'],
      [842, 92, 'Media Theater M110'],
      [456, 104, 'Friday'],
    ],
    9.5,
    20,
    1149,
    380,
  );
  expect(rows.some((r) => r.course === 'HAVC 10' && r.start === '12:00' && r.days.join('') === '024')).toBe(true);
});

it('reads names at the right, with a sidebar', () => {
  const rows = positioned(
    [
      [408, 84, 'Mon 4'],
      [1048, 84, 'Thu 7'],
      [201, 104, 'all-day'],
      [18, 160, 'Google'],
      [668, 233, 'WRIT 2 LEC'],
      [1093, 457, 'STAT 5 LEC'],
      [1093, 471, '2:00 PM - 6:00 PM'],
      [1093, 485, 'Soc Sci 2 075'],
    ],
    6,
    13,
    1728,
    919,
  );
  expect(rows.some((r) => r.course === 'STAT 5' && r.start === '14:00' && (r.days.join('') === '4' || r.issues.has('guessedDays')))).toBe(true);
});
it('keeps repeated rooms close to their heading out of the days column', () => {
  const rows = positioned(
    [
      [20, 20, 'Course'],
      [160, 20, 'Room'],
      [410, 20, 'Days'],
      [660, 20, 'Time'],
      [20, 65, 'CSE 30'],
      [189, 65, 'Merrill 102'],
      [450, 65, 'Tu'],
      [660, 65, '9:00AM - 10:00AM'],
      [20, 100, 'HIS 10'],
      [189, 100, 'Merrill 102'],
      [450, 100, 'Tu'],
      [660, 100, '9:00AM - 10:00AM'],
    ],
    7,
  );
  expect(rows.map((r) => r.location)).toEqual(['Merrill 102', 'Merrill 102']);
});
it('keeps a section suffix with the course beside spreadsheet row numbers', () => {
  const rows = positioned([
    [70, 55, 'Class'],
    [125, 55, 'Title'],
    [176, 55, 'Days of Week'],
    [306, 55, 'Time'],
    [443, 55, 'Location'],
    [20, 82, '2'],
    [70, 82, 'PSYC'],
    [125, 82, '1-01'],
    [176, 82, 'We'],
    [306, 82, '2:40-3:45pm'],
    [443, 82, 'Cowell Acad 113'],
    [20, 110, '3'],
  ]);
  expect(rows[0]!.course).toBe('PSYC 1');
});

it('keeps the first word of a building beside a teacher', () => {
  const rows = positioned(
    [
      [30, 20, 'Times'],
      [231, 20, 'Days'],
      [313, 20, 'Professor'],
      [463, 20, 'Location'],
      [584, 20, 'Course'],
      [30, 59, '9:20 AM - 10:25 AM'],
      [231, 59, 'MoWe'],
      [313, 59, 'Mo Salah'],
      [426, 59, 'J Baskin Engr 156'],
      [584, 59, 'CHEM 1B'],
    ],
    8.2,
  );
  expect(rows.map((r) => r.location)).toEqual(['J Baskin Engr 156']);
});

it('keeps classes with a wrapped Schedule column', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [106, 20, 'Schedule'],
    [216, 20, 'Instructor'],
    [338, 20, 'Credits'],
    [451, 20, 'Location'],
    [30, 50, 'LIT 1'],
    [106, 50, 'We'],
    [216, 50, 'W Day'],
    [451, 50, 'Porter Acad 144'],
    [106, 77, '11:40 AM -'],
    [106, 104, '1:15 PM'],
    [30, 129, 'ASTR 3'],
    [106, 129, 'TuTh'],
    [216, 129, 'L Nguyen'],
    [451, 129, 'Oakes 222'],
    [106, 156, '11:40 AM -'],
    [106, 183, '1:15 PM'],
  ]);
  expect(rows.map((r) => r.course)).toContain('ASTR 3');
});

it('checks a day below both lines of a clock range', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [170, 20, 'Description'],
    [358, 20, 'Instructor'],
    [531, 20, 'Days/Times'],
    [830, 20, 'Location'],
    [531, 57, 'MW'],
    [531, 83, '09:50 -'],
    [30, 110, 'BIOL 20A'],
    [358, 110, 'R Kim'],
    [531, 110, '11:25'],
    [818, 110, 'Oakes 222'],
    [531, 140, 'MW'],
    [531, 167, '11:40 -'],
    [30, 194, 'ART 20'],
    [358, 194, 'T. Wu'],
    [531, 194, '13:15'],
    [716, 194, 'Classroom Unit 002'],
    [531, 224, 'F'],
    [531, 250, '08:00 -'],
    [30, 277, 'BME 160'],
    [358, 277, 'Pat Day'],
    [531, 277, '09:00'],
    [796, 277, 'Thimann 101'],
  ]);
  expect(rows.find((r) => r.course === 'ART 20')?.issues.has('guessedDays')).toBe(true);
});

it('checks a wrapped building without a number beside numbered rooms', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [200, 20, 'Days/Times'],
    [540, 20, 'Location'],
    [30, 60, 'CHEM 1B'],
    [200, 60, 'MWF 11:40AM-1:15PM'],
    [540, 60, 'Baskin'],
    [540, 85, 'Auditorium'],
    [30, 150, 'CSE 30'],
    [200, 150, 'Tu 09:20AM-10:25AM'],
    [540, 150, 'ISB 221'],
  ]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it('keeps all three wrapped meetings when the right edge clips Room', () => {
  const rows = positioned(
    [
      [225, 394, 'Class'],
      [427, 394, 'Description'],
      [675, 394, 'Days/Times'],
      [945, 394, 'Roo'],
      [383, 734, 'Intro Data'],
      [154, 752, 'CSE 101-01'],
      [643, 752, 'MoWeFr 4:00PM'],
      [888, 752, 'Media The'],
      [383, 772, 'Struct&Alg'],
      [154, 787, '(10763)'],
      [643, 787, '- 5:05PM'],
      [887, 787, 'M110'],
      [383, 808, '(Lecture)'],
      [643, 845, 'Th 5:20PM -'],
      [888, 845, 'Classroom'],
      [643, 880, '6:55PM'],
      [888, 880, '001'],
      [643, 921, 'Fr 2:40PM -'],
      [887, 921, 'Classroo'],
      [643, 956, '4:40PM'],
      [887, 956, 'Unit 002'],
    ],
    12,
    20,
    1011,
    1315,
  );
  expect(rows.map((r) => [r.course, r.start])).toEqual([
    ['CSE 101', '16:00'],
    ['CSE 101', '17:20'],
    ['CSE 101', '14:40'],
  ]);
  expect(rows[2]!.issues.has('guessedCourse')).toBe(true);
});

it('keeps a day joined to a dotted initial from shifting Instructor', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [250, 20, 'Instructor'],
    [510, 20, 'Time'],
    [810, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [180, 80, 'M'],
    [212, 80, 'W'],
    [230, 80, 'F. Jones'],
    [510, 80, '08:00 - 09:00'],
    [810, 80, 'Cowell Acad 113'],
    [30, 140, 'HIS 10'],
    [180, 140, 'M'],
    [212, 140, 'W'],
    [230, 140, 'F. Smith'],
    [510, 140, '10:00 - 11:00'],
    [810, 140, 'Merrill Acad 102'],
    [30, 260, 'ECON 113'],
    [180, 260, 'M'],
    [212, 260, 'W'],
    [258, 260, 'T Lee'],
    [510, 260, '14:00 - 15:00'],
    [810, 260, 'Cowell Acad 113'],
  ]);
  expect(rows[2]!.days).toEqual([0, 2]);
});
it('checks a final day grouped with a dotted initial', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [180, 20, 'Days'],
    [250, 20, 'Instructor'],
    [510, 20, 'Time'],
    [810, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [180, 80, 'M'],
    [212, 80, 'W'],
    [230, 80, 'F. Jones'],
    [510, 80, '08:00 - 09:00'],
    [810, 80, 'Cowell Acad 113'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('keeps a room number before a complete course code', () => {
  const rows = positioned(
    [
      [199, 20, 'Days & Times'],
      [735, 20, 'Location'],
      [1039, 20, 'Subject'],
      [1264, 20, 'Instructor'],
      [69, 80, 'F 12:40 PM - 02:10 PM'],
      [639, 80, 'Engineering 2192 WRIT2 Webb'],
    ],
    23,
    42,
  );
  expect(rows.map((r) => r.location)).toEqual(['Engineering 2192']);
});

it('lets a dotted name align Instructor beside a room number', () => {
  const rows = positioned(
    [
      [34, 20, 'Course'],
      [442, 20, 'Days/Times'],
      [719, 20, 'Room'],
      [892, 20, 'Instructor'],
      [975, 20, 'Units'],
      [34, 80, 'BIOL 20A'],
      [442, 80, 'Fr 1:20PM - 3:20PM'],
      [662, 80, 'Merrill Acad 102'],
      [845, 80, 'J. Smith'],
      [975, 80, '5.00'],
      [34, 150, 'CHEM 1A'],
      [442, 150, 'MoWe 5:20PM - 6:55PM'],
      [662, 150, 'Porter Acad 148'],
      [845, 150, 'D. Lee'],
      [975, 150, '5.00'],
    ],
    10,
  );
  expect(rows.map((r) => r.location)).toEqual(['Merrill Acad 102', 'Porter Acad 148']);
});
it('checks two numbered rooms that landed on one class', () => {
  const rows = positioned([
    [30, 20, 'Course'],
    [220, 20, 'Days'],
    [350, 20, 'Time'],
    [610, 20, 'Room'],
    [30, 80, 'CSE 30'],
    [220, 80, 'Mo'],
    [350, 80, '08:00 - 09:05'],
    [610, 80, 'Kresge Clrm 321 Phys Sci 114'],
  ]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it.each(['Meeting Days', 'Days of Week'])('reads the whole %s column beside a lab day', (heading) => {
  const rows = positioned([
    [20, 20, 'Course'],
    [190, 20, heading],
    [380, 20, 'Time'],
    [630, 20, 'Room'],
    [860, 20, 'Lab Day'],
    [20, 80, 'CSE 30'],
    [190, 80, 'MWF'],
    [380, 80, '08:00 - 09:05'],
    [630, 80, 'Oakes 222'],
    [860, 80, 'Tu'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2, 4]);
});

it('keeps a weekday in the title out of the Course Name column', () => {
  const rows = positioned([
    [30, 20, 'Course Name'],
    [200, 20, 'Title'],
    [460, 20, 'Days'],
    [600, 20, 'Time'],
    [850, 20, 'Room'],
    [30, 60, 'CSE 30'],
    [200, 60, 'Friday Seminar'],
    [460, 60, 'Mon Wed'],
    [600, 60, '8:00AM - 9:00AM'],
    [850, 60, 'Cowell Acad 113'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2]);
});

it('keeps both meetings beside the Weekly Schedule menu item', () => {
  const rows = positioned(
    [
      [20, 100, 'Weekly Schedule'],
      [340, 100, 'Class'],
      [620, 100, 'Days/Times'],
      [820, 100, 'Room'],
      [300, 134, 'CSE 30-01'],
      [620, 144, 'TuTh 9:50AM - 11:25AM'],
      [820, 144, 'Soc Sci 2 075'],
      [620, 186, 'Mo 9:20AM - 10:25AM'],
      [820, 186, 'J Baskin Engr 152'],
    ],
    8,
    16,
  );
  expect(rows.map((r) => r.start)).toEqual(['09:50', '09:20']);
});

it('excludes a dotted initial under Taught by', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [200, 20, 'Days'],
    [300, 20, 'Taught by'],
    [490, 20, 'Time'],
    [760, 20, 'Room'],
    [20, 80, 'CSE 30'],
    [200, 80, 'MWF'],
    [300, 80, 'T. Jones'],
    [490, 80, '08:00 - 09:05'],
    [760, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.days).toEqual([0, 2, 4]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(false);
});

it('asks about a day separated from another by a different column', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [160, 20, 'Title'],
    [410, 20, 'Days'],
    [600, 20, 'Time'],
    [870, 20, 'Room'],
    [20, 80, 'ART 20'],
    [160, 80, 'Drawing'],
    [298, 80, 'M'],
    [340, 80, '+'],
    [410, 80, 'W'],
    [600, 80, '08:00 - 09:05'],
    [870, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('asks when a wrapped clock is followed by days from the next meeting', () => {
  const rows = positioned(
    [
      [30, 20, 'Course'],
      [170, 20, 'Description'],
      [358, 20, 'Instructor'],
      [531, 20, 'Days/Times'],
      [830, 20, 'Location'],
      [30, 110, 'BIOL 20A'],
      [531, 140, 'MW'],
      [531, 167, '11:40 -'],
      [30, 194, 'ART 20'],
      [531, 194, '13:15'],
      [531, 224, 'F'],
      [531, 250, '08:00 -'],
      [531, 277, '09:00'],
      [531, 307, 'T'],
    ],
    11.36,
  );
  expect(rows.find((r) => r.course === 'ART 20')?.issues.has('guessedDays')).toBe(true);
});

it('keeps repeated weekday chips out of the Start column', () => {
  const rows = positioned(
    [
      [40, 38, 'Course Code'],
      [196, 38, 'Days'],
      [544, 38, 'Start'],
      [627, 38, 'End'],
      [747, 38, 'Units'],
      [965, 38, 'Where'],
      [40, 75, 'STAT 7'],
      [196, 75, 'Tuesday'],
      [296, 75, 'Thursday'],
      [522, 75, '8:00am'],
      [627, 75, '9:05am'],
      [965, 75, 'Cowell Acad 113'],
      [40, 110, 'CSE 101'],
      [196, 110, 'Monday'],
      [289, 110, 'Wednesday'],
      [511, 110, '10:00am'],
      [627, 110, '11:05am'],
      [965, 110, 'Oakes 222'],
      [40, 145, 'HIS 10'],
      [196, 145, 'Tuesday'],
      [296, 145, 'Thursday'],
      [502, 145, '12:00pm'],
      [627, 145, '1:05pm'],
      [965, 145, 'Oakes 222'],
    ],
    10,
  );
  expect(rows.map((r) => r.days)).toEqual([
    [1, 3],
    [0, 2],
    [1, 3],
  ]);
});

it('reads day boxes down a planner including a final Friday alone', () => {
  const rows = positioned([
    [40, 20, 'Mon'],
    [390, 20, 'Thu'],
    [40, 60, 'CSE 30'],
    [40, 90, '08:00 - 09:00'],
    [40, 120, 'Oakes 222'],
    [40, 210, 'Tue'],
    [390, 210, 'Wed'],
    [390, 250, 'HIS 10'],
    [390, 280, '10:00 - 11:00'],
    [390, 310, 'Oakes 222'],
    [40, 400, 'Fri'],
    [40, 440, 'ART 20'],
    [40, 470, '12:00 - 13:00'],
    [40, 500, 'Oakes 222'],
  ]);
  expect(rows.map((r) => [r.course, r.days])).toEqual([
    ['CSE 30', [0]],
    ['HIS 10', [2]],
    ['ART 20', [4]],
  ]);
});

it('ignores word breaks in an all-day banner when placing day boundaries', () => {
  const rows = positioned(
    [
      [180, 50, 'Mon'],
      [364, 50, 'Tue'],
      [548, 50, 'Wed'],
      [732, 50, 'Thu'],
      [916, 50, 'Fri'],
      [101, 100, 'Add/Drop/Swap deadline for all undergraduate students and for everyone on a waitlist'],
      [285, 200, 'CSE 30'],
      [285, 225, '9:50 – 11:25am'],
      [285, 250, 'Soc Sci 2 075'],
      [653, 200, 'CSE 30'],
      [653, 225, '9:50 – 11:25am'],
      [653, 250, 'Soc Sci 2 075'],
    ],
    8,
    18,
  );
  expect(rows.map((r) => r.days)).toEqual([[1, 3]]);
});

it('keeps the room number after a timed building and removes the comma', () => {
  const rows = positioned([
    [40, 20, 'Mon'],
    [460, 20, 'Tue'],
    [880, 20, 'Wed'],
    [40, 70, 'ART 20'],
    [40, 100, '1:20 - 4:50 PM, Soc Sci 1'],
    [40, 130, '110'],
    [460, 180, 'CSE 30'],
    [460, 210, '8:00AM - 9:05AM, J Baskin Engr 156'],
  ]);
  expect(rows.map((r) => r.location).sort()).toEqual(['J Baskin Engr 156', 'Soc Sci 1 110']);
});

it('checks a weekday discarded beside an unrecognized teacher heading', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [200, 20, 'Days'],
    [300, 20, 'Taught by'],
    [490, 20, 'Time'],
    [760, 20, 'Room'],
    [20, 80, 'CSE 30'],
    [200, 80, 'Mon'],
    [278, 80, 'Wed'],
    [315, 80, 'May Wong'],
    [490, 80, '08:00 - 09:05'],
    [760, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('keeps Course Name when Course qualifies Days', () => {
  const rows = positioned([
    [20, 20, 'Course Name'],
    [160, 20, 'Title'],
    [390, 20, 'Course Days'],
    [600, 20, 'Time'],
    [850, 20, 'Room'],
    [20, 80, 'ART 20'],
    [160, 80, 'Drawing'],
    [390, 80, 'Mon + Wed'],
    [600, 80, '08:00 - 09:05'],
    [850, 80, 'Oakes 222'],
  ]);
  expect(rows.map((r) => [r.course, r.days])).toEqual([['ART 20', [0, 2]]]);
});

it('protects the class day beside a section meeting day', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [190, 20, 'Class Meeting Days'],
    [400, 20, 'Meeting Time'],
    [650, 20, 'Room'],
    [900, 20, 'Section Meeting Day'],
    [20, 80, 'ART 20'],
    [190, 80, 'W'],
    [400, 80, '08:00 - 09:05'],
    [650, 80, 'Oakes 222'],
    [900, 80, 'Fri'],
  ]);
  expect(rows.map((r) => r.days)).toEqual([[2]]);
});

it('checks Lab Day beside Time', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [210, 20, 'Lab Day'],
    [420, 20, 'Time'],
    [700, 20, 'Room'],
    [20, 80, 'ART 20'],
    [210, 80, 'Wednesday'],
    [420, 80, '08:00 - 09:05'],
    [700, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('checks Days beside Study Time', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [210, 20, 'Days'],
    [420, 20, 'Study Time'],
    [700, 20, 'Room'],
    [20, 80, 'ART 20'],
    [210, 80, 'Wednesday'],
    [420, 80, '08:00 - 09:05'],
    [700, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it('keeps the first course beside Class Search below a heading', () => {
  const rows = positioned([
    [230, 20, 'Course'],
    [390, 20, 'Days'],
    [580, 20, 'Time'],
    [800, 20, 'Room'],
    [20, 46, 'Class Search'],
    [230, 46, 'CSE 30'],
    [390, 46, 'MW'],
    [580, 46, '08:00 - 09:05'],
    [800, 46, 'Oakes 222'],
    [230, 98, 'ART 20'],
    [390, 98, 'Tu'],
    [580, 98, '10:00 - 11:05'],
    [800, 98, 'Oakes 105'],
  ]);
  expect(rows.map((r) => r.course)).toEqual(['CSE 30', 'ART 20']);
});

it('checks a final weekday under another heading', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [190, 20, 'Days'],
    [320, 20, 'Final'],
    [520, 20, 'Time'],
    [780, 20, 'Room'],
    [20, 80, 'ART 20'],
    [190, 80, 'Mon'],
    [320, 80, 'Wed'],
    [520, 80, '08:00 - 09:05'],
    [780, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('checks mixed weekday styles within a single word', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [170, 20, 'Days'],
    [460, 20, 'Time'],
    [700, 20, 'Room'],
    [20, 80, 'ART 20'],
    [170, 80, 'Monday/Wed'],
    [460, 80, '08:00 - 09:05'],
    [700, 80, 'Oakes 222'],
  ]);
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('checks an incomplete room in a list', () => {
  const rows = positioned([[20, 20, 'ART 20 MW 08:00 - 09:05 Soc Sci 2']]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it('asks about a second complete time on a list line', () => {
  const rows = positioned([[20, 20, 'ART 20 MW 08:00 - 09:05 Oakes 222 10:00 - 11:05']]);
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it('ignores Enroll in the menu before a dropped status', () => {
  expect(courseStatus(['Enroll', 'Dropped'])).toBe('dropped');
});

it('reads a room behind a time with separate days', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [210, 20, 'Days'],
    [420, 20, 'Time'],
    [20, 80, 'ART 20'],
    [210, 80, 'Wednesday'],
    [420, 80, '08:00 - 09:05 Oakes 222'],
  ]);
  expect(rows[0]!.location).toBe('Oakes 222');
});

it('reads repeated T initials in order with a dated Friday', () => {
  const rows = positioned([
    [40, 20, 'M'],
    [390, 20, 'T'],
    [740, 20, 'W'],
    [390, 60, 'CSE 30'],
    [390, 90, '08:00 - 09:00'],
    [390, 120, 'Oakes 222'],
    [40, 210, 'T'],
    [390, 210, 'Friday, January 8'],
    [740, 210, 'S'],
    [40, 250, 'HIS 10'],
    [40, 280, '10:00 - 11:00'],
    [40, 310, 'Oakes 222'],
  ]);
  expect(rows.map((r) => r.days)).toEqual([[1], [3]]);
});

it('extends Monday below a Sunday box in the last column', () => {
  const rows = positioned([
    [40, 20, 'Mon'],
    [340, 20, 'Tue'],
    [640, 20, 'Wed'],
    [940, 20, 'Thu'],
    [1240, 20, 'Fri'],
    [1540, 20, 'Sat'],
    [1540, 60, 'CSE 30'],
    [1540, 90, '08:00 - 09:00'],
    [1540, 120, 'Oakes 222'],
    [1540, 210, 'Sun'],
    [40, 250, 'HIS 10'],
    [40, 280, '10:00 - 11:00'],
    [40, 310, 'Oakes 222'],
  ]);
  expect(rows.find((r) => r.course === 'HIS 10')?.days).toEqual([0]);
});

it('keeps consecutive classes in one day box', () => {
  const rows = positioned([
    [40, 20, 'Mon'],
    [520, 20, 'Tue'],
    [1000, 20, 'Wed'],
    [40, 70, 'ECON 113 8 – 9:35am Classroom Unit 002'],
    [40, 100, 'WRIT 2 11:40am – 1:15pm Oakes 105'],
    [520, 180, 'ART 20'],
    [520, 210, '10:00 - 11:00'],
    [520, 240, 'Oakes 222'],
  ]);
  expect(rows.find((r) => r.course === 'WRIT 2')?.days).toEqual([0]);
});

it('checks a missing day beside a title ending in M', () => {
  const rows = positioned(
    [
      [30, 30, 'Course Name'],
      [147, 30, 'Title'],
      [381, 30, 'Course Days'],
      [498, 30, 'Lecture Time'],
      [660, 30, 'Where'],
      [30, 66, 'PSYC 1'],
      [147, 66, 'Rhetoric and Inquiry'],
      [381, 66, 'Wed'],
      [498, 66, '11:40AM - 1:15PM'],
      [660, 66, 'J Baskin Engr 156'],
      [30, 102, 'BME 160'],
      [147, 102, 'Vitamin M'],
      [381, 102, 'Mon + Wed'],
      [498, 102, '9:50AM - 11:25AM'],
      [660, 102, 'Porter Acad 144'],
      [30, 138, 'CHEM 1B'],
      [147, 138, 'Programming Abstractions'],
      [381, 138, 'Fri'],
      [498, 138, '2:00PM - 5:00PM'],
      [660, 138, 'Classroom Unit 002'],
    ],
    9,
    20,
    880,
    234,
  );
  expect(rows.find((r) => r.course === 'BME 160')?.issues.has('guessedDays')).toBe(true);
});

it('checks a weekday beside a professor under Class Meeting Days', () => {
  const rows = positioned(
    [
      [30, 30, 'Course'],
      [94, 30, 'Class Meeting Days'],
      [266, 30, 'Prof'],
      [348, 30, 'Meeting Time'],
      [475, 30, 'Room'],
      [30, 66, 'ART 20'],
      [94, 66, 'W'],
      [266, 66, 'S. Moore'],
      [348, 66, '08:00 - 09:05'],
      [475, 66, 'Oakes 222'],
      [30, 102, 'CSE 30'],
      [94, 102, 'F'],
      [266, 102, 'M. Smith'],
      [348, 102, '10:00 - 11:05'],
      [475, 102, 'Merrill 102'],
    ],
    9,
    20,
    624,
    198,
  );
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('retains the first class with TBA days beside a menu', () => {
  const rows = positioned([
    [190, 20, 'Course'],
    [340, 20, 'Days'],
    [500, 20, 'Time'],
    [730, 20, 'Room'],
    [900, 44, 'Class Search'],
    [190, 44, 'ART 20'],
    [340, 44, 'TBA'],
    [500, 44, '08:00 - 09:05'],
    [730, 44, 'Oakes 222'],
    [190, 100, 'CSE 30'],
    [340, 100, 'Tue'],
    [500, 100, '12:00 - 13:05'],
    [730, 100, 'Oakes 105'],
  ]);
  expect(rows.some((r) => r.course === 'ART 20')).toBe(true);
});

it('checks an instructor initial that joined the class days', () => {
  const rows = positioned(
    [
      [30, 30, 'Course'],
      [102, 30, 'Lecturer'],
      [201, 30, 'Meeting Days'],
      [327, 30, 'Time'],
      [462, 30, 'Room'],
      [30, 66, 'ART 20'],
      [102, 66, 'Garcia, M'],
      [201, 66, 'F'],
      [327, 66, '08:00 - 09:05'],
      [462, 66, 'Oakes 222'],
      [30, 102, 'CSE 30'],
      [102, 102, 'Jones, T'],
      [201, 102, 'W'],
      [327, 102, '10:00 - 11:05'],
      [462, 102, 'Merrill 102'],
    ],
    9,
    20,
    619,
    198,
  );
  expect(rows[0]!.issues.has('guessedDays')).toBe(true);
});

it('asks about a room cut by a two-line exam column', () => {
  const rows = positioned(
    [
      [30, 30, 'Course'],
      [115.5, 30, 'Days'],
      [223.5, 30, 'Time'],
      [340.5, 30, 'Final'],
      [444, 30, 'Room'],
      [30, 66, 'ART 20'],
      [102, 66, 'Mon Wed'],
      [183, 66, '08:00 - 09:05'],
      [318, 66, 'Wed, Dec 9'],
      [435, 66, 'Cowell'],
      [340.5, 92, '4-7pm'],
      [426, 92, 'Acad 113'],
      [30, 128, 'CSE 30'],
      [102, 128, 'Tue Thu'],
      [183, 128, '10:00 - 11:05'],
      [318, 128, 'Tue, Dec 8'],
      [430.5, 128, 'Merrill'],
      [336, 154, '8-11am'],
      [426, 154, 'Acad 102'],
    ],
    9,
    20,
    556,
    250,
  );
  expect(rows[0]!.issues.has('unsureText')).toBe(true);
});

it('takes the room from Time before Days', () => {
  const rows = positioned([
    [20, 20, 'Course'],
    [210, 20, 'Time'],
    [620, 20, 'Days'],
    [20, 80, 'ART 20'],
    [210, 80, '08:00 - 09:05 Oakes 222'],
    [620, 80, 'Wednesday'],
  ]);
  expect(rows[0]!.location === 'Oakes 222').toBe(true);
});

it('keeps a Friday box beside a To Do heading', () => {
  const rows = positioned([
    [40, 20, 'Mon'],
    [390, 20, 'Tue'],
    [40, 60, 'CSE 30'],
    [40, 90, '08:00 - 09:00'],
    [40, 120, 'Oakes 222'],
    [40, 210, 'Wed'],
    [390, 210, 'Thu'],
    [390, 250, 'HIS 10'],
    [390, 280, '10:00 - 11:00'],
    [390, 310, 'Oakes 222'],
    [40, 400, 'Fri'],
    [390, 400, 'To Do'],
    [40, 440, 'ART 20'],
    [40, 470, '12:00 - 13:00'],
    [40, 500, 'Oakes 222'],
  ]);
  expect(rows.find((r) => r.course === 'ART 20')?.days).toEqual([4]);
});

type FullPhoto = {
  name: string;
  cells: [number, number, string][];
  width: number;
  height: number;
  page: [number, number];
  rows: string[];
  notes: string[];
};

type PhotoCase = {
  name: string;
  cells: [number, number, string][];
  width?: number;
  height?: number;
  expected: { course: string; days: number[]; start: string; end: string; room: string; issues: string[] };
};

function checkPhoto(photo: PhotoCase | FullPhoto) {
  const { cells, width = 8, height = 20 } = photo;
  const [w, h] = 'page' in photo ? photo.page : [2048, 1400];
  const result = readPhoto(cells, width, height, w, h);
  const rows = result.rows.map((row) => ({
    course: row.course,
    days: row.days,
    start: row.start ?? '',
    end: row.end ?? '',
    room: row.location ?? '',
    issues: [...row.issues].filter((issue) => issue !== 'noDates' && issue !== 'correctedText').sort(),
  }));
  if ('expected' in photo) {
    expect(rows).toContainEqual(photo.expected);
    return;
  }
  expect(rows.map((row) => [row.course, row.days.join(''), row.start, row.end, row.room, row.issues.join(',')].join('|'))).toEqual(photo.rows);
  expect(result.notes).toEqual(photo.notes);
}

it.each<PhotoCase>([
  {
    name: 'a code under Course before a meeting heading',
    cells: [
      [20, 20, 'Course Days/Times'],
      [260, 20, 'Class'],
      [490, 20, 'Time'],
      [20, 80, 'CSE 30'],
      [260, 80, 'ART 20'],
      [490, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'CSE 30', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'Class names the course beside Course Time',
    cells: [
      [20, 20, 'Class'],
      [250, 20, 'Course Time'],
      [780, 20, 'Room'],
      [20, 80, 'ART 20'],
      [250, 80, 'MW 08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [0, 2], start: '08:00', end: '09:05', room: '', issues: ['noRoom'] },
  },
  {
    name: 'Course Days/Room sits beside Course Name',
    cells: [
      [20, 20, 'Course Days/Room'],
      [260, 20, 'Course Name'],
      [490, 20, 'Time'],
      [700, 20, 'Room'],
      [20, 80, 'TuTh'],
      [260, 80, 'ART 20'],
      [490, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'Course qualifies a clock heading',
    cells: [
      [20, 20, 'Course Start'],
      [260, 20, 'Class'],
      [490, 20, 'Time'],
      [20, 80, 'TuTh'],
      [260, 80, 'ART 20'],
      [490, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'a course prefix does not add a subject column',
    cells: [
      [20, 20, 'Course Day/Room'],
      [275, 20, 'Class'],
      [480, 20, 'Time'],
      [750, 20, 'Room'],
      [20, 80, 'MW 08:00 - 09:05'],
      [275, 80, 'CSE 30'],
    ],
    expected: { course: 'CSE 30', days: [], start: '', end: '', room: '', issues: ['noDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'Section Meeting Days spans both modifiers',
    cells: [
      [20, 20, 'Course'],
      [345, 20, 'Section Meeting Days'],
      [20, 80, 'ART 20'],
      [345, 80, 'Fri'],
      [515, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [4], start: '08:00', end: '09:05', room: '', issues: ['noRoom'] },
  },
  {
    name: 'Fri sits under Meeting Room after Class',
    cells: [
      [20, 20, 'Course'],
      [170, 20, 'Days'],
      [345, 20, 'Class Meeting Room'],
      [515, 20, 'Time'],
      [20, 80, 'ART 20'],
      [385, 80, 'Fri'],
      [515, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: 'Fri', issues: ['noDays'] },
  },
  {
    name: 'Disc Day names a discussion',
    cells: [
      [20, 20, 'Course'],
      [345, 20, 'Disc Day'],
      [515, 20, 'Time'],
      [20, 80, 'ART 20'],
      [170, 80, 'MW'],
      [515, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [0, 2], start: '08:00', end: '09:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'Section Day beside the regular Days heading',
    cells: [
      [134.5, 30, 'Time'],
      [225.4, 30, 'Section'],
      [295, 30, 'Day'],
      [464.3, 30, 'Days'],
      [789.2, 30, 'Class'],
      [38.7, 96.1, '5:20'],
      [473, 96.1, 'Wed'],
      [789.2, 96.1, 'HIS'],
      [824.1, 96.1, '10'],
    ],
    width: 8.705969381146133,
    expected: { course: 'HIS 10', days: [2], start: '17:20', end: '', room: '', issues: ['noRoom', 'noTime'] },
  },
  {
    name: 'Class Lab Days names a lab beside Class',
    cells: [
      [20, 20, 'Class Lab Days'],
      [275, 20, 'Class'],
      [480, 20, 'Time'],
      [20, 80, 'Tue'],
      [275, 80, 'CSE 30'],
    ],
    expected: { course: 'CSE 30', days: [1], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a separate Time follows Disc Day',
    cells: [
      [20, 20, 'Course'],
      [345, 20, 'Disc Day'],
      [515, 20, 'Time'],
      [20, 80, 'ART 20'],
      [345, 80, 'Fri'],
      [515, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [4], start: '08:00', end: '09:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'a separate Time follows Lab Meeting Day',
    cells: [
      [20, 20, 'Course'],
      [345, 20, 'Lab Meeting Day'],
      [515, 20, 'Time'],
      [20, 80, 'ART 20'],
      [345, 80, 'Fri'],
      [515, 80, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [4], start: '08:00', end: '09:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'two competing weekday headings',
    cells: [
      [20, 20, 'Course Days'],
      [275, 20, 'Days'],
      [480, 20, 'Time'],
      [20, 80, 'ART 20'],
      [275, 80, 'Mon'],
    ],
    expected: { course: 'ART 20', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a course code shares the next line with Days',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [540, 20, 'Time'],
      [20, 45, 'ART 20'],
      [180, 45, 'Days'],
      [20, 120, 'CSE 30'],
      [180, 120, 'Mon'],
      [540, 120, '10:00 - 12:00'],
    ],
    expected: { course: 'CSE 30', days: [0], start: '10:00', end: '12:00', room: '', issues: ['guessedTime', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a clock and code close to the last heading',
    cells: [
      [20, 20, 'Course'],
      [540, 20, 'Time'],
      [800, 20, 'Room'],
      [20, 32, 'ART 20'],
      [540, 32, '08:00 - 09:05'],
      [20, 100, 'CSE 30'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a lecture hall number before Section',
    cells: [
      [180, 20, 'Section'],
      [400, 20, 'Course'],
      [580, 20, 'Days'],
      [20, 80, 'Kresge Acad 3201'],
      [400, 165, 'CSE 30'],
    ],
    expected: { course: 'CSE 30', days: [], start: '', end: '', room: '', issues: ['noDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a weekday beneath Met in Days Met',
    cells: [
      [30, 30, 'Course Name'],
      [188.6, 30, 'Days Met'],
      [374.3, 30, 'Time'],
      [30, 88.1, 'CHEM 1B'],
      [251.8, 158.7, 'T'],
      [324.7, 158.7, '3:20PM - 4:55PM'],
    ],
    width: 9.027268833480774,
    expected: { course: 'CHEM 1B', days: [1], start: '15:20', end: '16:55', room: '', issues: ['guessedCourse', 'noRoom'] },
  },
  {
    name: 'a weekday beneath a nearby units heading',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days Units'],
      [540, 20, 'Time'],
      [20, 80, 'ART 20'],
      [214, 80, 'Mon'],
    ],
    expected: { course: 'ART 20', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
  {
    name: 'Exam overlaps the Days Times heading',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days Times'],
      [240, 44, 'Exam'],
      [600, 44, 'Instructor'],
      [20, 120, 'CSE 30'],
      [260, 120, 'M'],
    ],
    expected: { course: 'CSE 30', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a surname ending in a comma before an initial',
    cells: [
      [20, 20, 'Course'],
      [150, 20, 'Instructor'],
      [300, 20, 'Meeting Days'],
      [20, 80, 'ART 20'],
      [233, 80, 'Garcia, M'],
    ],
    expected: { course: 'ART 20', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
  {
    name: 'an initial joined to a weekday',
    cells: [
      [20, 20, 'Course'],
      [150, 20, 'Instructor'],
      [300, 20, 'Meeting Days'],
      [20, 80, 'ART 20'],
      [219, 80, 'Garcia, W F'],
    ],
    expected: { course: 'ART 20', days: [2, 4], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a date too far away to explain a weekday',
    cells: [
      [30, 30, 'Class Name'],
      [180.3, 30, 'Time'],
      [306.4, 30, 'Day'],
      [38, 61, 'ECON 113'],
      [140, 92, '9:50AM-11:25AM'],
      [282.2, 92, 'Mon + Wed'],
      [392.3, 92, '3/18'],
    ],
    width: 9,
    expected: { course: 'ECON 113', days: [0], start: '09:50', end: '11:25', room: '', issues: ['guessedDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a sign connects days across columns',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [325, 20, 'Name'],
      [20, 80, 'ART 20'],
      [271, 80, 'M + W'],
    ],
    expected: { course: 'ART 20', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
  {
    name: 'a sign connects a letter to a weekday on its right',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Instructor'],
      [325, 20, 'Days'],
      [20, 80, 'ART 20'],
      [262, 80, 'M + W'],
    ],
    expected: { course: 'ART 20', days: [2], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a weekday list continues into unrelated text',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [325, 20, 'Name'],
      [20, 80, 'ART 20'],
      [190, 80, 'M • W Enrolled'],
    ],
    expected: { course: 'ART 20', days: [0], start: '', end: '', room: '', issues: ['guessedDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a placeholder room above another line',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [800, 20, 'Room'],
      [20, 80, 'ART 20'],
      [800, 80, 'TBA'],
      [800, 108, 'Study'],
      [20, 124, 'CSE 30'],
    ],
    expected: { course: 'ART 20', days: [], start: '', end: '', room: 'TBA', issues: ['noDays', 'noTime'] },
  },
  {
    name: 'a separate line too far below the room',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [800, 20, 'Room'],
      [20, 80, 'ART 20'],
      [800, 80, 'Oakes'],
      [800, 128, 'Study'],
      [20, 160, 'CSE 30'],
    ],
    expected: { course: 'ART 20', days: [], start: '', end: '', room: 'Oakes', issues: ['noDays', 'noTime'] },
  },
  {
    name: 'a new class directly below the room',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [800, 20, 'Room'],
      [20, 80, 'ART 20'],
      [800, 80, 'Oakes'],
      [20, 104, 'ART 25'],
      [800, 104, 'Study'],
    ],
    expected: { course: 'ART 20', days: [], start: '', end: '', room: 'Oakes', issues: ['noDays', 'noTime'] },
  },
  {
    name: 'a room number recovered from the next column',
    cells: [
      [20, 20, 'Course'],
      [180, 20, 'Days'],
      [800, 20, 'Room'],
      [20, 80, 'ART 20'],
      [800, 80, 'Oakes'],
      [800, 108, 'Study'],
      [20, 124, 'CSE 30'],
      [980, 20, 'Instructor'],
      [980, 80, '222 Jones'],
    ],
    expected: { course: 'ART 20', days: [], start: '', end: '', room: 'Oakes 222', issues: ['noDays', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a lone M before Lab and the actual meeting days',
    cells: [
      [20, 20, 'ART 20'],
      [20, 64, 'M Lab TuTh 08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [1, 3], start: '08:00', end: '09:05', room: '', issues: ['noRoom'] },
  },
  {
    name: 'Monday belongs to a date before the meeting',
    cells: [
      [20, 20, 'ART 20'],
      [20, 64, 'Mon 12/8 | TuTh 08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [1, 3], start: '08:00', end: '09:05', room: '', issues: ['noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'days above separate clock cells before the first heading',
    cells: [
      [20, 20, 'ART 20'],
      [210, 20, 'MW'],
      [420, 40, '08:00'],
      [20, 140, 'Course'],
      [210, 140, 'Days'],
      [420, 140, 'Start'],
      [620, 40, '09:05'],
    ],
    expected: { course: 'ART 20', days: [0, 2], start: '08:00', end: '09:05', room: '', issues: ['noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a course code beneath Class Days beside Class Search',
    cells: [
      [300, 20, 'ART 20 - Drawing'],
      [20, 95, 'Class Search'],
      [300, 95, 'Class Days'],
      [560, 95, 'Subject'],
      [780, 95, 'Time'],
      [300, 150, 'ART 20'],
      [560, 150, 'CSE 30'],
      [780, 150, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'ordinal dates on a second planner row',
    cells: [
      [457.3, 61.5, 'Monday 4th'],
      [746.4, 61.5, 'Tuesday 5th'],
      [155.7, 223.6, 'Thursday 7th'],
      [64, 256, 'CSE 30'],
      [64, 277.6, '3:20PM - 4:55PM'],
    ],
    width: 13.110185250656242,
    height: 16,
    expected: { course: 'CSE 30', days: [3], start: '15:20', end: '16:55', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'a course code beside a Sunday label',
    cells: [
      [20, 40, 'Mon 4'],
      [188.5, 40, 'Tue 5'],
      [20, 431.8, 'PHYS 5A'],
      [20, 452.8, '1:20 – 2:25pm'],
      [188.5, 431.8, 'ECON 113'],
      [862.5, 431.3, 'Sun 10'],
    ],
    width: 9.076291512966364,
    height: 16,
    expected: { course: 'PHYS 5A', days: [0], start: '13:20', end: '14:25', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'a study reminder containing another weekday',
    cells: [
      [60, 20, 'Mon'],
      [370, 20, 'Tue'],
      [60, 480, 'Fri'],
      [370, 480, 'Study Mon'],
      [60, 528, 'ART 20'],
      [60, 555, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'the full dated heading determines the column',
    cells: [
      [60, 20, 'Monday January 8'],
      [233, 20, 'Tuesday 1st'],
      [132, 68, 'ART 20'],
      [132, 95, '08:00 - 09:05'],
      [60, 250, 'Wednesday 1st'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'Monday repeated alone beneath the week',
    cells: [
      [321.8, 14, 'Mo'],
      [619.5, 14, 'Tu'],
      [619.5, 42.4, 'ECON 113 5:20 – 6:25pm'],
      [917.2, 42.4, 'MATH 19A 1:30 – 4:30pm'],
      [619.5, 99.1, 'Mon'],
    ],
    width: 8.564082913293104,
    height: 16,
    expected: { course: 'ECON 113', days: [1], start: '17:20', end: '18:25', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'Friday repeated after an earlier single label',
    cells: [
      [60, 20, 'Mon'],
      [370, 20, 'Tue'],
      [60, 68, 'ART 20'],
      [60, 95, '08:00 - 09:05'],
      [60, 480, 'Fri'],
      [60, 710, 'Friday'],
    ],
    expected: { course: 'ART 20', days: [0], start: '08:00', end: '09:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'Monday alone above a longer row with Monday',
    cells: [
      [60, 20, 'Mon'],
      [60, 68, 'ART 20'],
      [60, 95, '08:00 - 09:05'],
      [370, 68, 'CSE 30'],
      [370, 95, '10:00 - 11:05'],
      [60, 250, 'Tue'],
      [60, 480, 'Mon'],
      [370, 480, 'Wed'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom', 'unsureText'] },
  },
  {
    name: 'the second T alone means Thursday',
    cells: [
      [60, 20, 'M'],
      [370, 20, 'T'],
      [60, 480, 'T'],
      [60, 528, 'ART 20'],
      [60, 555, '08:00 - 09:05'],
    ],
    expected: { course: 'ART 20', days: [3], start: '08:00', end: '09:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'an initial S starts a Sunday week',
    cells: [
      [102.5, 14, 'S'],
      [474.7, 14, 'T'],
      [396.5, 45.5, 'CSE 30'],
      [396.5, 66.5, '9:20 – 10:25am'],
      [102.8, 339.5, 'T'],
    ],
    width: 9.334839241269604,
    height: 16,
    expected: { course: 'CSE 30', days: [1], start: '09:20', end: '10:25', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'Sunday precedes an ambiguous T',
    cells: [
      [133.5, 52.6, 'Su'],
      [653.2, 52.6, 'T'],
      [538.5, 78.9, 'CSE 101'],
      [538.5, 96.4, '8:30 AM – 12:00 PM'],
      [133.9, 254.2, 'Th'],
    ],
    width: 10.501918025869768,
    height: 16,
    expected: { course: 'CSE 101', days: [1], start: '08:30', end: '12:00', room: '', issues: ['noRoom'] },
  },
  {
    name: 'weekday initials increase down columns',
    cells: [
      [64, 61.5, 'M'],
      [492, 61.5, 'Th'],
      [64, 266.7, 'T'],
      [64, 299.1, 'ECON 113 11:40 AM – 1:15 PM'],
    ],
    width: 13.110473632203819,
    height: 16,
    expected: { course: 'ECON 113', days: [1], start: '11:40', end: '13:15', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'an out-of-order F beside Notes has no day',
    cells: [
      [370, 20, 'Tue'],
      [60, 250, 'F'],
      [370, 250, 'Notes'],
      [60, 298, 'HIS 10'],
      [60, 325, '12:00 - 13:05'],
      [60, 480, 'Wed'],
    ],
    expected: { course: 'HIS 10', days: [], start: '12:00', end: '13:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'an ambiguous T with no valid reading order',
    cells: [
      [60, 20, 'T'],
      [370, 20, 'F'],
      [60, 68, 'ART 20'],
      [60, 95, '08:00 - 09:05'],
      [60, 250, 'M'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'matching columns in repeated weekday headings',
    cells: [
      [392.9, 82, 'MON'],
      [582.1, 82, 'TUE'],
      [33.8, 182.7, 'S'],
      [60.8, 182.7, 'M'],
      [321, 393, 'PHIL 11: Personal Identity'],
      [321, 408, '1:30 – 3:05pm'],
      [695.9, 393, 'PHIL 11: Personal Identity'],
    ],
    width: 6,
    height: 16,
    expected: { course: 'PHIL 11', days: [0], start: '13:30', end: '15:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
  {
    name: 'repeated Monday with conflicting column headings',
    cells: [
      [60, 20, 'Mon'],
      [370, 20, 'Tue'],
      [60, 68, 'ART 20'],
      [60, 95, '08:00 - 09:05'],
      [60, 480, 'Mon'],
      [370, 480, 'Fri'],
    ],
    expected: { course: 'ART 20', days: [], start: '08:00', end: '09:05', room: '', issues: ['noDays', 'noRoom'] },
  },
  {
    name: 'a repeated calendar heading in the same columns',
    cells: [
      [392.9, 82, 'MON'],
      [1518.7, 82, 'SUN'],
      [33.8, 182.7, 'S'],
      [321, 393, 'PHIL 11: Personal Identity'],
      [321, 408, '1:30 – 3:05pm'],
      [695.9, 393, 'PHIL 11: Personal Identity'],
    ],
    width: 6,
    height: 16,
    expected: { course: 'PHIL 11', days: [0], start: '13:30', end: '15:05', room: '', issues: ['guessedDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a class repeated under an empty heading',
    cells: [
      [60, 20, 'Mon'],
      [370, 20, 'Tue'],
      [370, 68, 'CSE 30'],
      [370, 95, '10:00 - 11:05'],
      [370, 122, 'Oakes 222'],
      [60, 480, 'Fri'],
      [370, 528, 'CSE 30'],
      [370, 555, '10:00 - 11:05'],
      [370, 582, 'Oakes 222'],
    ],
    expected: { course: 'CSE 30', days: [1], start: '10:00', end: '11:05', room: 'Oakes 222', issues: ['guessedDays', 'guessedTime'] },
  },
  {
    name: 'a short row leaves an unnamed box',
    cells: [
      [60, 20, 'Mon'],
      [370, 20, 'Tue'],
      [60, 480, 'Fri'],
      [370, 528, 'CSE 30'],
      [370, 555, '10:00 - 11:05'],
    ],
    expected: { course: 'CSE 30', days: [], start: '10:00', end: '11:05', room: '', issues: ['guessedTime', 'noDays', 'noRoom'] },
  },
  {
    name: 'Sunday below a full row leaves other columns alone',
    cells: [
      [20, 40, 'Monday'],
      [239.8, 40, 'Tuesday'],
      [459.7, 40, 'Wednesday'],
      [679.5, 40, 'Thursday'],
      [899.3, 40, 'Friday'],
      [239.8, 477.1, 'WRIT 2'],
      [239.8, 498.1, '2:00 – 6:00 PM'],
      [1119.2, 216.4, 'Sunday'],
    ],
    width: 8.30195908241639,
    height: 16,
    expected: { course: 'WRIT 2', days: [1], start: '14:00', end: '18:00', room: '', issues: ['noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'dated headings above left-aligned class blocks',
    cells: [
      [64, 52.6, 'Mon 1/4'],
      [257.2, 52.6, 'Tue 1/5'],
      [64, 78.9, 'ASTR 3'],
      [64, 96.4, '9:20 – 10:25am'],
      [64, 254.2, 'Thu 1/7'],
      [60, 526, 'To do'],
    ],
    height: 16,
    expected: { course: 'ASTR 3', days: [0], start: '09:20', end: '10:25', room: '', issues: ['guessedDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'crowded columns retain classes without days',
    cells: [
      [30, 20, 'Mon'],
      [180, 20, 'Tue'],
      [30, 70, 'ART 20'],
      [30, 100, '08:00 - 09:05'],
      [30, 130, 'Oakes 222'],
      [30, 230, 'Wed'],
      [90, 280, 'HIS 10'],
      [90, 310, '10:00 - 11:05'],
      [90, 340, 'Oakes 105'],
      [30, 470, 'CSE 30'],
      [30, 500, '12:00 - 13:05'],
      [30, 600, 'SomethingLongerThanTwoColumnsCombined'],
      [180, 470, 'STAT 7'],
      [180, 500, '14:00 - 15:05'],
    ],
    expected: { course: 'CSE 30', days: [], start: '12:00', end: '13:05', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a table with the heading Course Number and an online class',
    cells: [
      [20, 20, 'Course Number'],
      [180, 20, 'Days'],
      [280, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'WRIT 2'],
      [500, 60, 'Online'],
      [20, 100, 'CSE 30'],
      [180, 100, 'MWF'],
      [280, 100, '9:20 AM - 10:25 AM'],
      [500, 100, 'Oakes 105'],
      [20, 140, 'HIS 10'],
      [180, 140, 'TuTh'],
      [280, 140, '11:40 AM - 1:15 PM'],
      [500, 140, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['WRIT 2||||Online|noDays,noTime', 'CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'class numbers with letters in them, in a list without a column of courses',
    cells: [
      [20, 20, 'CSE 30 - Programming Abstractions'],
      [20, 60, 'Class Nbr'],
      [140, 60, 'Section'],
      [260, 60, 'Component'],
      [380, 60, 'Days & Times'],
      [640, 60, 'Room'],
      [20, 100, 'S4B7'],
      [140, 100, '01'],
      [260, 100, 'Lecture'],
      [380, 100, 'MWF 9:20AM - 10:25AM'],
      [640, 100, 'Oakes 105'],
      [20, 140, 'S4B8'],
      [140, 140, '01A'],
      [260, 140, 'Discussion'],
      [380, 140, 'Tu 1:20PM - 2:25PM'],
      [640, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|1|13:20|14:25|ISB 221|'],
    notes: [],
  },
  {
    name: 'room numbers in a column of their own that look like class numbers',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Days'],
      [230, 20, 'Time'],
      [450, 20, 'Building'],
      [620, 20, 'Number'],
      [20, 60, 'CSE 30'],
      [140, 60, 'MWF'],
      [230, 60, '9:20 AM - 10:25 AM'],
      [450, 60, 'Oakes Acad'],
      [620, 60, '105'],
      [20, 100, 'HIS 10'],
      [140, 100, 'TuTh'],
      [230, 100, '11:40 AM - 1:15 PM'],
      [450, 100, 'Kresge Acad'],
      [620, 100, '3201'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes Acad 105|', 'HIS 10|13|11:40|13:15|Kresge Acad 3201|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a course number under a sign',
    cells: [
      [34, 25, 'Subject'],
      [110, 25, '#'],
      [141, 25, 'Days'],
      [196, 25, 'Time'],
      [372, 25, 'Room'],
      [34, 57, 'HAVC'],
      [110, 57, '10'],
      [141, 57, 'TBA'],
      [196, 57, 'TBA'],
      [372, 57, 'Online'],
      [34, 89, 'SOCY'],
      [110, 89, '1'],
      [141, 89, 'TuTh'],
      [196, 89, '1:30 PM - 3:05 PM'],
      [372, 89, 'Soc Sci 2 075'],
    ],
    width: 9.5,
    height: 21,
    page: [540, 155],
    rows: ['HAVC 10||||Online|noDays,noTime', 'SOCY 1|13|13:30|15:05|Soc Sci 2 075|'],
    notes: [],
  },
  {
    name: 'a course number far from its subject under a heading #',
    cells: [
      [104, 33.1, 'Course'],
      [343.5, 33.1, '#'],
      [539.1, 33.1, 'Days'],
      [949.6, 33.1, 'Location'],
      [108.5, 80.3, 'HAVC'],
      [337.9, 80.3, '10'],
      [958.5, 80.3, 'Online'],
    ],
    width: 10.79,
    height: 21,
    page: [1122, 208],
    rows: ['HAVC 10||||Online|noDays,noTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'times without minutes under Class Time',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Class Time'],
      [300, 20, 'Days'],
      [400, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [140, 60, '10 AM - 11 AM'],
      [300, 60, 'MWF'],
      [400, 60, 'Oakes 105'],
      [20, 100, 'HIS 10'],
      [140, 100, '1 PM - 2 PM'],
      [300, 100, 'TuTh'],
      [400, 100, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|10:00|11:00|Oakes 105|', 'HIS 10|13|13:00|14:00|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'a subject and its number under Course and Class',
    cells: [
      [33.7, 26.3, 'Course'],
      [104.2, 26.3, 'Class'],
      [160.2, 26.3, 'Days'],
      [385.6, 26.3, 'Room'],
      [33.7, 80.7, 'HAVC'],
      [104.2, 80.7, '10'],
      [385.6, 80.7, 'Online'],
    ],
    width: 10.69,
    height: 15,
    page: [567, 155],
    rows: ['HAVC 10||||Online|noDays,noTime'],
    notes: [],
  },
  {
    name: 'a subject and its number under two headings',
    cells: [
      [32.8, 23.1, 'Course'],
      [103.3, 23.1, 'Class'],
      [159.3, 23.1, 'Location'],
      [320.9, 23.1, 'Days'],
      [373.6, 23.1, 'Time'],
      [32.8, 50.3, 'MATH'],
      [103.3, 50.3, '19A'],
      [159.3, 50.3, 'Thim Lecture 003'],
      [320.9, 50.3, 'F'],
      [373.6, 50.3, '8:00 AM - 9:05 AM'],
      [32.8, 77.5, 'WRIT'],
      [103.3, 77.5, '2'],
      [159.3, 77.5, 'Oakes Acad 105'],
      [320.9, 77.5, 'MW'],
      [373.6, 77.5, '5:20 PM - 6:55 PM'],
      [32.8, 104.7, 'SOCY'],
      [103.3, 104.7, '1'],
      [159.3, 104.7, 'Soc Sci 2 075'],
      [320.9, 104.7, 'TuTh'],
      [373.6, 104.7, '1:30 PM - 3:05 PM'],
      [32.8, 131.9, 'HAVC'],
      [103.3, 131.9, '10'],
      [159.3, 131.9, 'Online'],
      [320.9, 131.9, 'TBA'],
      [373.6, 131.9, 'TBA'],
    ],
    width: 10.7,
    height: 21,
    page: [600, 212],
    rows: [
      'MATH 19A|4|08:00|09:05|Thim Lecture 003|',
      'WRIT 2|02|17:20|18:55|Oakes Acad 105|',
      'SOCY 1|13|13:30|15:05|Soc Sci 2 075|',
      'HAVC 10||||Online|noDays,noTime',
    ],
    notes: [],
  },
  {
    name: 'a subject under Subject and its number under Course',
    cells: [
      [33.2, 24.8, 'Subject'],
      [108.7, 24.8, 'Course'],
      [181.9, 24.8, 'Room'],
      [340.8, 24.8, 'Days'],
      [397.3, 24.8, 'Time'],
      [33.2, 56.4, 'CSE'],
      [108.7, 56.4, '30'],
      [181.9, 56.4, 'Kresge Clrm 327'],
      [340.8, 56.4, 'MWF'],
      [397.3, 56.4, '9:20 AM - 10:25 AM'],
      [33.2, 88, 'HAVC'],
      [108.7, 88, '10'],
      [181.9, 88, 'Online'],
      [340.8, 88, 'TBA'],
      [397.3, 88, 'TBA'],
    ],
    width: 11.48,
    height: 22,
    page: [637, 170],
    rows: ['CSE 30|024|09:20|10:25|Kresge Clrm 327|', 'HAVC 10||||Online|noDays,noTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a word of another column beside the room',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [420, 20, 'Location'],
      [620, 20, 'Campus'],
      [20, 60, 'CSE 30'],
      [120, 60, 'MWF'],
      [220, 60, '9:20 AM - 10:25 AM'],
      [420, 60, 'Oakes 105'],
      [620, 60, 'Main'],
      [20, 100, 'HIS 10'],
      [120, 100, 'TuTh'],
      [220, 100, '11:40 AM - 1:15 PM'],
      [420, 100, 'Kresge Clrm 327'],
      [620, 100, 'Main'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'the final exam beside the room',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [420, 20, 'Location'],
      [620, 20, 'Final'],
      [20, 60, 'CSE 30'],
      [120, 60, 'MWF'],
      [220, 60, '9:20 AM - 10:25 AM'],
      [420, 60, 'Oakes 105'],
      [620, 60, 'ISB 221 12/9 4:00 PM'],
      [20, 100, 'HIS 10'],
      [120, 100, 'TuTh'],
      [220, 100, '11:40 AM - 1:15 PM'],
      [420, 100, 'Kresge Clrm 327'],
      [620, 100, 'ISB 221 12/7 8:00 AM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'a long room that reaches below the next heading',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [420, 20, 'Location'],
      [600, 20, 'Final'],
      [20, 60, 'CSE 30'],
      [120, 60, 'MWF'],
      [220, 60, '9:20 AM - 10:25 AM'],
      [420, 60, 'Humanities Lecture Hall 206'],
      [20, 100, 'HIS 10'],
      [120, 100, 'TuTh'],
      [220, 100, '11:40 AM - 1:15 PM'],
      [420, 100, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Humanities Lecture Hall 206|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'room numbers under a heading that the reader does not know',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [420, 20, 'Building'],
      [560, 20, 'Rm/#'],
      [20, 60, 'CSE 30'],
      [120, 60, 'MWF'],
      [220, 60, '9:20 AM - 10:25 AM'],
      [420, 60, 'Oakes'],
      [560, 60, '105'],
      [20, 100, 'HIS 10'],
      [120, 100, 'TuTh'],
      [220, 100, '11:40 AM - 1:15 PM'],
      [420, 100, 'Kresge Clrm'],
      [560, 100, '327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a course number beside a column of prerequisites',
    cells: [
      [20, 20, 'Department'],
      [140, 20, 'Course Number'],
      [280, 20, 'Prereqs'],
      [380, 20, 'Days'],
      [460, 20, 'Time'],
      [660, 20, 'Location'],
      [20, 60, 'CSE'],
      [140, 60, '30'],
      [280, 60, 'CSE 20'],
      [380, 60, 'MWF'],
      [460, 60, '9:20 AM - 10:25 AM'],
      [660, 60, 'Oakes 105'],
      [20, 100, 'MATH'],
      [140, 100, '19A'],
      [280, 100, 'MATH 3'],
      [380, 100, 'TuTh'],
      [460, 100, '11:40 AM - 1:15 PM'],
      [660, 100, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'MATH 19A|13|11:40|13:15|Kresge Clrm 327|'],
    notes: ["Couldn't read everything about CSE 20, MATH 3."],
  },
  {
    name: 'a course at the right of another course',
    cells: [
      [20, 20, 'ANTH 2'],
      [240, 20, 'BME 160'],
      [440, 100, 'MWF 5:20 PM - 6:25 PM'],
      [440, 126, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['ANTH 2|024|17:20|18:25|Oakes 105|'],
    notes: ["Couldn't read everything about BME 160."],
  },
  {
    name: 'a table that the reader can only read as a list',
    cells: [
      [50, 33, 'Dept'],
      [127.4, 33, 'Course'],
      [243.8, 33, 'Location'],
      [371.9, 33, 'Days'],
      [507.1, 33, 'Time'],
      [42.8, 81, 'SOCY'],
      [154.1, 81, '1'],
      [219.9, 81, 'Soc Sci 2 075'],
      [371.3, 81, 'TuTh'],
      [446, 81, '1:30 PM - 3:05 PM'],
      [43.3, 129, 'HAVC'],
      [148.6, 129, '10'],
      [252.7, 129, 'Online'],
      [375.2, 129, 'TBA'],
      [509.9, 129, 'TBA'],
    ],
    width: 11.17,
    height: 22,
    page: [675, 211],
    rows: ['SOCY 1|13|13:30|15:05|HAVC 10 Online TBA TBA|'],
    notes: ["Couldn't read everything about HAVC 10."],
  },
  {
    name: 'a clock that starts like a course of AM',
    cells: [
      [20, 20, 'AM 11:30'],
      [20, 80, 'CSE 30'],
      [20, 106, 'MWF 9:20 AM - 10:25 AM'],
      [20, 132, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
  {
    name: 'a course without days and times',
    cells: [
      [20, 20, 'CSE 30'],
      [20, 46, 'MWF 9:20 AM - 10:25 AM'],
      [20, 72, 'Oakes 105'],
      [20, 140, 'ART 20'],
      [20, 166, 'To be announced'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: ["Couldn't read everything about ART 20."],
  },
  {
    name: 'the hours of a calendar',
    cells: [
      [20, 20, '8 AM 9 AM 10 AM 11 AM'],
      [20, 80, 'CSE 30'],
      [20, 106, 'MWF 9:20 AM - 10:25 AM'],
      [20, 132, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['||08:00|09:00|CSE 30|noCourse,noDays,unsureText', '|024|09:20|10:25|Oakes 105|noCourse'],
    notes: ["Couldn't read everything about CSE 30."],
  },
  {
    name: 'a page with courses but without a class',
    cells: [
      [20, 20, 'CSE 101'],
      [20, 60, 'HIS 10'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: [],
    notes: [],
  },
  {
    name: 'a list of courses above the table',
    cells: [
      [20, 20, 'MATH 11A'],
      [20, 60, 'CSE 30'],
      [20, 140, 'Course'],
      [180, 140, 'Days'],
      [280, 140, 'Time'],
      [500, 140, 'Location'],
      [20, 180, 'CSE 30'],
      [180, 180, 'MWF'],
      [280, 180, '9:20 AM - 10:25 AM'],
      [500, 180, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
  {
    name: 'the prerequisites of a course in a table',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [440, 20, 'Location'],
      [640, 20, 'Prereqs'],
      [20, 60, 'CSE 30'],
      [120, 60, 'MWF'],
      [220, 60, '9:20 AM - 10:25 AM'],
      [440, 60, 'Oakes 105'],
      [640, 60, 'CSE 20'],
      [20, 100, 'HIS 10'],
      [120, 100, 'TuTh'],
      [220, 100, '11:40 AM - 1:15 PM'],
      [440, 100, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'words with a number that are no course',
    cells: [
      [20, 20, 'ROOM 105'],
      [20, 80, 'CSE 30'],
      [20, 106, 'MWF 9:20 AM - 10:25 AM'],
      [20, 132, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
  {
    name: 'a section number that looks like a course',
    cells: [
      [20, 20, 'HIS 01'],
      [20, 80, 'CSE 30'],
      [20, 106, 'MWF 9:20 AM - 10:25 AM'],
      [20, 132, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
  {
    name: 'a waitlisted course that another note names',
    cells: [
      [20, 20, 'CHEM 1A - General Chemistry'],
      [20, 50, 'Waitlisted'],
      [20, 90, 'Class Nbr'],
      [140, 90, 'Section'],
      [260, 90, 'Days & Times'],
      [520, 90, 'Room'],
      [20, 130, '34270'],
      [140, 130, '01'],
      [260, 130, 'MWF 9:20AM - 10:25AM'],
      [520, 130, 'Oakes 105'],
      [20, 200, 'HIS 10A - U.S. History to 1877'],
      [20, 230, 'Enrolled'],
      [20, 270, 'Class Nbr'],
      [140, 270, 'Section'],
      [260, 270, 'Days & Times'],
      [520, 270, 'Room'],
      [20, 310, '34271'],
      [140, 310, '01'],
      [260, 310, 'TuTh 11:40AM - 1:15PM'],
      [520, 310, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10A|13|11:40|13:15|Kresge Clrm 327|'],
    notes: ['Skipped CHEM 1A (waitlisted).'],
  },
  {
    name: 'a course inside a sentence',
    cells: [
      [20, 20, 'Homework for CSE 101'],
      [20, 80, 'CSE 30'],
      [20, 106, 'MWF 9:20 AM - 10:25 AM'],
      [20, 132, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'courses below their times in the same row',
    cells: [
      [30, 20, 'Class'],
      [146.4, 20, 'Title'],
      [384.3, 20, 'Teacher'],
      [517.3, 20, 'Days'],
      [613.5, 20, 'Time'],
      [801.8, 20, 'Units'],
      [883, 20, 'Location'],
      [146.4, 58.3, 'Data Structures and'],
      [384.3, 58.3, 'Staff'],
      [517.3, 58.3, 'Mon Wed'],
      [613.5, 58.3, '08:00 - 09:00'],
      [883, 58.3, 'Science 2'],
      [801.8, 70.5, '5'],
      [30, 82.7, 'ANTH 2'],
      [146.4, 82.7, 'Algorithms'],
      [146.4, 116.5, 'Modern Physics for'],
      [384.3, 116.5, 'Mo Salah'],
      [517.3, 116.5, 'Mon Wed'],
      [613.5, 116.5, '13:00 - 14:00'],
      [883, 116.5, 'Oakes 222'],
      [801.8, 128.8, '5'],
      [30, 141, 'PHYS 5A'],
      [146.4, 141, 'Engineers'],
    ],
    width: 11.06,
    height: 20,
    page: [1042, 221],
    rows: ['ANTH 2|02|08:00|09:00|Science 2|', 'PHYS 5A|02|13:00|14:00|Oakes 222|'],
    notes: [],
  },
  {
    name: 'an online class with empty cells after the second meeting of another class',
    cells: [
      [33.2, 24.8, 'Course'],
      [130.9, 24.8, 'Days'],
      [187.4, 24.8, 'Time'],
      [374.1, 24.8, 'Location'],
      [547.4, 24.8, 'Notes'],
      [33.2, 56.4, 'CSE 30'],
      [130.9, 56.4, 'MWF'],
      [187.4, 56.4, '9:20 AM - 10:25 AM'],
      [374.1, 56.4, 'ISB 221'],
      [547.4, 56.4, 'Bring laptop'],
      [33.2, 88, 'PSYC 1'],
      [130.9, 88, 'M'],
      [187.4, 88, '3:20 PM - 4:55 PM'],
      [374.1, 88, 'Phys Sci 114'],
      [130.9, 119.6, 'F'],
      [187.4, 119.6, '1:20 PM - 2:25 PM'],
      [374.1, 119.6, 'ISB 221'],
      [33.2, 151.2, 'CHEM 1A'],
      [547.4, 151.2, 'Asynchronous online'],
      [33.2, 182.8, 'HIS 10'],
      [130.9, 182.8, 'TuTh'],
      [187.4, 182.8, '5:20 PM - 6:55 PM'],
      [374.1, 182.8, 'Kresge Acad 3201'],
    ],
    width: 10.57,
    height: 22,
    page: [795, 264],
    rows: [
      'CSE 30|024|09:20|10:25|ISB 221|',
      'PSYC 1|0|15:20|16:55|Phys Sci 114|',
      'PSYC 1|4|13:20|14:25|ISB 221|guessedCourse',
      'CHEM 1A|||||noDays,noRoom,noTime',
      'HIS 10|13|17:20|18:55|Kresge Acad 3201|',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a subject under Course and its number far away under Number',
    cells: [
      [106.6, 33.5, 'Course'],
      [321.3, 33.5, 'Number'],
      [552.6, 33.5, 'Time'],
      [770.1, 33.5, 'Days'],
      [984.2, 33.5, 'Room'],
      [43.8, 81.5, 'HAVC'],
      [261.8, 81.5, '10'],
      [479.8, 81.5, 'TBA'],
      [697.8, 81.5, 'TBA'],
      [915.8, 81.5, 'Online'],
      [43.8, 129.5, 'CSE'],
      [261.8, 129.5, '30'],
      [479.8, 129.5, '9:20 AM - 10:25 AM'],
      [697.8, 129.5, 'MWF'],
      [915.8, 129.5, 'Kresge Clrm 327'],
      [43.8, 177.5, 'MATH'],
      [261.8, 177.5, '19A'],
      [479.8, 177.5, '8:00 AM - 9:05 AM'],
      [697.8, 177.5, 'F'],
      [915.8, 177.5, 'Thim Lecture 003'],
    ],
    width: 11,
    height: 21,
    page: [1131, 258],
    rows: ['HAVC 10||||Online|noDays,noTime', 'CSE 30|024|09:20|10:25|Kresge Clrm 327|', 'MATH 19A|4|08:00|09:05|Thim Lecture 003|'],
    notes: [],
  },
  {
    name: 'a class whose room column stands left of the days',
    cells: [
      [10.4, 23.5, 'Edit a Class'],
      [1082, 45.3, 'Room'],
      [675.5, 45.5, 'Delete'],
      [896.2, 45.7, 'Days/Times'],
      [751.1, 46.1, 'Class'],
      [751.8, 100, 'SOCY 1-01'],
      [1082.7, 124.7, 'TBA'],
    ],
    width: 11.35,
    height: 24,
    page: [1580, 1065],
    rows: ['SOCY 1||||TBA|noDays,noTime'],
    notes: [],
  },
  {
    name: 'times on two lines around the course',
    cells: [
      [30, 20, 'Course'],
      [170.4, 20, 'Instructor'],
      [291.1, 20, 'Days/Times'],
      [487.9, 20, 'Room'],
      [291.1, 57.5, 'TuTh'],
      [482.8, 57.5, 'Crown'],
      [30, 81.5, 'POLI 20'],
      [170.4, 81.5, 'Staff'],
      [291.1, 81.5, '9:20 AM -'],
      [462.6, 81.5, 'Classroom'],
      [291.1, 105.6, '10:25 AM'],
      [493, 105.6, '208'],
      [291.1, 139.1, 'MoWe'],
      [447.4, 139.1, 'Merrill Acad'],
      [30, 151.1, 'MATH 19A'],
      [170.4, 151.1, 'Staff'],
      [291.1, 163.1, 'TBA'],
      [493, 163.1, '102'],
    ],
    width: 10.13,
    height: 20,
    page: [628, 243],
    rows: ['POLI 20|13|09:20|10:25|Crown Classroom 208|', 'MATH 19A|02|||Merrill Acad 102|noTime'],
    notes: [],
  },
  {
    name: 'the row numbers of a spreadsheet before the courses',
    cells: [
      [20, 40, '1'],
      [50.3, 40, 'Class'],
      [128.1, 40, 'Days'],
      [274.6, 40, 'Time'],
      [496.1, 40, 'Room'],
      [20, 67, '2'],
      [44.1, 67, 'WRIT 2'],
      [128.1, 67, 'MWF'],
      [187.1, 67, '9:20 AM - 10:25 AM'],
      [421.1, 67, 'ISB 221'],
      [20, 94, '3'],
      [44.1, 94, 'CSE 30'],
      [20, 121, '4'],
      [44.1, 121, 'ECON 1'],
      [128.1, 121, 'TuTh'],
      [187.1, 121, '11:40 AM - 1:15 PM'],
      [421.1, 121, 'Kresge Acad 3201'],
      [20, 148, '5'],
      [44.1, 148, 'PSYC 1'],
      [128.1, 148, 'MW'],
      [187.1, 148, '3:20 PM - 4:55 PM'],
      [421.1, 148, 'Phys Sci 114'],
    ],
    width: 12.5,
    height: 20,
    page: [1000, 400],
    rows: [
      'WRIT 2|024|09:20|10:25|ISB 221|',
      'CSE 30|||||noDays,noRoom,noTime',
      'ECON 1|13|11:40|13:15|Kresge Acad 3201|',
      'PSYC 1|02|15:20|16:55|Phys Sci 114|',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'the rows of a table above the headings of the next one',
    cells: [
      [70.5, 121, 'STAT 5'],
      [197.5, 121, 'TBA'],
      [270.5, 121, 'TBA'],
      [349, 121, 'Online'],
      [28.8, 171, 'Winter 2027'],
      [42.8, 224, 'Course Name'],
      [195.2, 224, 'Days'],
      [336.6, 224, 'Time'],
      [513, 224, 'Location'],
      [75.5, 272, 'AM 10'],
      [200.2, 272, 'MW'],
      [275.4, 272, '1:30 PM - 3:05 PM'],
      [475.7, 272, 'Kresge Clrm 327'],
      [70.6, 320, 'WRIT 2'],
      [194.1, 320, 'MWF'],
      [269.9, 320, '9:20 AM - 10:25 AM'],
      [478.5, 320, 'Porter Acad 144'],
      [67.8, 368, 'SOCY 1'],
      [200.2, 368, 'MW'],
      [275.4, 368, '1:30 PM - 3:05 PM'],
      [475.7, 368, 'Kresge Clrm 327'],
    ],
    width: 10.88,
    height: 22,
    page: [688, 450],
    rows: ['AM 10|02|13:30|15:05|Kresge Clrm 327|', 'WRIT 2|024|09:20|10:25|Porter Acad 144|', 'SOCY 1|02|13:30|15:05|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'a list with a padded title beside a menu',
    cells: [
      [430, 27, '2027 Winter Quarter | Undergraduate | UC Santa Cruz'],
      [56, 71, 'Class Schedule'],
      [440, 107, 'SOCY'],
      [504, 107, '1 - Intro to Sociology'],
      [56, 139, 'Class Search'],
      [436, 157, 'Status'],
      [667, 157, 'Units'],
      [899, 157, 'Grading'],
      [1130, 157, 'Grade'],
      [1361, 157, 'General Education'],
      [1593, 157, 'Deadlines'],
      [436, 196, 'Enrolled'],
      [667, 196, '5.00'],
      [899, 196, 'Graded'],
      [1361, 196, 'IH'],
      [56, 207, 'Browse Course Catalog'],
      [449, 234, 'Class'],
      [552, 250, 'Section'],
      [664, 250, 'Component'],
      [844, 250, 'Days & Times'],
      [1104, 250, 'Room'],
      [1364, 250, 'Instructor'],
      [1584, 250, 'Start/End Date'],
      [461, 266, 'Nbr'],
      [56, 275, 'Enrollment: Add Classes'],
      [436, 305, '20263'],
      [540, 305, '01'],
      [664, 305, 'Lecture'],
      [844, 305, 'MoWe 5:00PM -'],
      [1104, 305, 'Media Theater M110'],
      [1364, 305, 'Staff'],
      [1584, 305, '01/04/2027 -'],
      [844, 337, '6:45PM'],
      [1584, 337, '03/12/2027'],
      [56, 343, 'Enrollment: Swap Classes'],
      [436, 376, '20264'],
      [540, 376, '01A'],
      [664, 376, 'Discussion'],
      [844, 376, 'Mo 8:00AM - 9:10AM'],
      [1104, 376, 'Oakes Acad 105'],
      [1364, 376, 'Staff'],
      [1584, 376, '01/04/2027 -'],
      [1584, 408, '03/12/2027'],
      [56, 411, 'Enrollment: Drop Classes'],
      [440, 472, 'WRIT'],
      [504, 472, '2 - Rhetoric & Inquiry'],
      [56, 479, 'Enrollment: Edit a Class'],
      [436, 522, 'Status'],
      [667, 522, 'Units'],
      [899, 522, 'Grading'],
      [1130, 522, 'Grade'],
      [1361, 522, 'General Education'],
      [1593, 522, 'Deadlines'],
      [56, 547, 'Enrollment Dates'],
      [436, 561, 'Enrolled'],
      [667, 561, '5.00'],
      [899, 561, 'Graded'],
      [1361, 561, 'IH'],
      [449, 599, 'Class'],
      [56, 615, 'Enrollment Shopping Cart'],
      [552, 615, 'Section'],
      [664, 615, 'Component'],
      [844, 615, 'Days & Times'],
      [1104, 615, 'Room'],
      [1364, 615, 'Instructor'],
      [1584, 615, 'Start/End Date'],
      [461, 632, 'Nbr'],
      [436, 670, '30263'],
      [540, 670, '01'],
      [664, 670, 'Seminar'],
      [844, 670, 'TuTh 9:50AM -'],
      [1104, 670, 'Soc Sci 2 075'],
      [1364, 670, 'Staff'],
      [1584, 670, '01/04/2027 -'],
      [56, 683, 'Weekly Schedule'],
      [844, 702, '11:25AM'],
      [1584, 702, '03/12/2027'],
      [440, 767, 'CRWN'],
      [504, 767, '1 - Ethics & Technology'],
      [436, 817, 'Status'],
      [667, 817, 'Units'],
      [899, 817, 'Grading'],
      [1130, 817, 'Grade'],
      [1361, 817, 'General Education'],
      [1593, 817, 'Deadlines'],
      [436, 855, 'Enrolled'],
      [667, 855, '5.00'],
      [899, 855, 'Graded'],
      [1361, 855, 'IH'],
      [449, 894, 'Class'],
      [552, 910, 'Section'],
      [664, 910, 'Component'],
      [844, 910, 'Days & Times'],
      [1104, 910, 'Room'],
      [1364, 910, 'Instructor'],
      [1584, 910, 'Start/End Date'],
      [461, 926, 'Nbr'],
      [436, 964, '40263'],
      [540, 964, '01'],
      [664, 964, 'Lecture'],
      [844, 964, 'MoWeFr 1:20PM -'],
      [1104, 964, 'Crown Clrm 208'],
      [1364, 964, 'Staff'],
      [1584, 964, '01/04/2027 -'],
      [844, 997, '2:25PM'],
      [1584, 997, '03/12/2027'],
    ],
    width: 9.5,
    height: 21,
    page: [1796, 1066],
    rows: [
      'SOCY 1|02|17:00|18:45|Media Theater M110|',
      'SOCY 1|0|08:00|09:10|Oakes Acad 105|',
      'WRIT 2|13|09:50|11:25|Soc Sci 2 075|',
      'CRWN 1|024|13:20|14:25|Crown Clrm 208|',
    ],
    notes: [],
  },
  {
    name: 'two tables below each other, with an online class in the first',
    cells: [
      [28.8, 20, 'Fall 2026'],
      [61.5, 65, 'Course Name'],
      [289.2, 65, 'Days'],
      [478.5, 65, 'Time'],
      [651.8, 65, 'Location'],
      [94.3, 96, 'AM 10'],
      [28.8, 146, 'Winter 2027'],
      [61.5, 191, 'Course Name'],
      [289.2, 191, 'Days'],
      [478.5, 191, 'Time'],
      [651.8, 191, 'Location'],
      [80.9, 223, 'PHYS 5A'],
      [294.2, 223, 'MW'],
      [417.4, 223, '8:00 AM - 9:05 AM'],
      [617.3, 223, 'Porter Acad 144'],
      [78.7, 254, 'CHEM 1B'],
      [288.1, 254, 'MWF'],
      [417.4, 254, '1:30 PM - 3:05 PM'],
      [654, 254, 'ISB 221'],
    ],
    width: 6.5,
    height: 22,
    page: [826, 322],
    rows: ['AM 10|||||noDays,noRoom,noTime', 'PHYS 5A|02|08:00|09:05|Porter Acad 144|', 'CHEM 1B|024|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a swap page that starts at a class, with other columns',
    cells: [
      [327, 3, 'Classroom Unit'],
      [24, 3, 'CSE 16-01'],
      [221, 3, 'MoWe 5:20PM -'],
      [119, 3, 'Applied Discrete'],
      [418, 11, 'Staff'],
      [529, 11, '5.00'],
      [327, 18, '002'],
      [221, 18, '6:55PM'],
      [25, 18, '(46736)'],
      [119, 18, 'Math (Lecture)'],
      [43, 58, 'With this class'],
      [452, 88, 'Closed'],
      [353, 88, 'Open'],
      [138, 117, 'Description'],
      [240, 118, 'Days/Times'],
      [55, 118, 'Class'],
      [355, 118, 'Room'],
      [441, 118, 'Instructor'],
      [556, 118, 'Status'],
      [521, 118, 'Units'],
      [120, 135, 'Intro Physics Lab I'],
      [25, 135, 'PHYS 5L-01'],
      [222, 136, 'MoWe 5:20PM -'],
      [418, 136, 'A. Smith,'],
      [328, 143, 'Merrill Acad 102'],
      [529, 143, '5.00'],
      [120, 150, '(Lecture)'],
      [418, 150, 'Staff'],
      [222, 151, '6:55PM'],
      [25, 151, '(59411)'],
      [402, 179, 'CANCEL PREVIOUS FINISH'],
    ],
    width: 4.5,
    height: 8,
    page: [615, 215],
    rows: ['CSE 16|02|17:20|18:55|Classroom Unit 002|', 'PHYS 5L|02|17:20|18:55|Merrill Acad 102|'],
    notes: [],
  },
  {
    name: 'a swap page that starts at the first class',
    cells: [
      [204, 3, 'Intro Prob Theory'],
      [388, 3, 'MoWeFr 8:00AM -'],
      [36, 4, 'STAT 131-01'],
      [750, 16, 'Staff'],
      [931, 17, '5.00'],
      [589, 17, 'TBA'],
      [205, 29, '(Lecture)'],
      [36, 29, '(28649)'],
      [388, 30, '9:05AM'],
      [60, 94, 'With this class'],
      [526, 142, 'Open'],
      [675, 142, 'Closed'],
      [428, 191, 'Days/Times'],
      [238, 191, 'Description'],
      [981, 191, 'Status'],
      [918, 191, 'Units'],
      [784, 192, 'Instructor'],
      [89, 192, 'Class'],
      [636, 192, 'Room'],
      [205, 222, 'Intro'],
      [388, 235, 'MoWeFr 9:20AM -'],
      [589, 235, 'Classroom Unit'],
      [36, 235, 'ECON 1-01'],
      [751, 248, 'Staff'],
      [931, 249, '5.00'],
      [204, 249, 'Microeconomics'],
      [35, 261, '(64777)'],
      [388, 261, '10:25AM'],
      [589, 262, '002'],
      [205, 274, '(Lecture)'],
      [204, 306, 'Intro'],
      [589, 318, 'Baskin Paint'],
      [36, 319, 'ECON 1-01A'],
      [205, 332, 'Microeconomics'],
      [750, 332, 'Staff'],
      [388, 332, 'Th 1:20PM - 2:25PM'],
      [36, 344, '(24562)'],
      [589, 345, 'E102'],
      [204, 358, '(Discussion)'],
      [601, 406, 'CANCEL PREVIOUS FINISH'],
    ],
    width: 8,
    height: 21,
    page: [1078, 466],
    rows: ['STAT 131|024|08:00|09:05|TBA|', 'ECON 1|024|09:20|10:25|Classroom Unit 002|', 'ECON 1|3|13:20|14:25|Baskin Paint E102|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a dropped course with a heading on two lines',
    cells: [
      [20, 20, 'CSE 30 - Programming Abstractions'],
      [640, 60, 'Dropped'],
      [20, 60, 'Class'],
      [20, 80, 'Nbr'],
      [140, 80, 'Section'],
      [260, 80, 'Days & Times'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: [],
    notes: ['Skipped CSE 30 (dropped).'],
  },
  {
    name: 'the heading Wait List Total beside the other headings',
    cells: [
      [20, 20, 'ECE 101 - Circuits'],
      [20, 50, 'Class Nbr'],
      [140, 50, 'Section'],
      [260, 50, 'Days & Times'],
      [500, 50, 'Room'],
      [700, 50, 'Wait List Total'],
      [20, 78, '34270'],
      [140, 78, '01'],
      [260, 78, 'MoWe 5:20PM - 6:55PM'],
      [500, 78, 'Media Theater M110'],
      [700, 78, '0'],
    ],
    width: 8,
    height: 20,
    page: [1100, 130],
    rows: ['ECE 101|02|17:20|18:55|Media Theater M110|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'headings that start with the course',
    cells: [
      [20, 20, 'CSE 30'],
      [140, 20, 'Section'],
      [240, 20, 'Days'],
      [340, 20, 'Time'],
      [540, 20, 'Room'],
      [20, 60, 'LEC'],
      [140, 60, '01'],
      [240, 60, 'MWF'],
      [340, 60, '9:20 AM - 10:25 AM'],
      [540, 60, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 200],
    rows: ['|024|09:20|10:25|Oakes 105|noCourse'],
    notes: ["Couldn't read everything about CSE 30."],
  },
  {
    name: 'a class with the words Section, Days and Room',
    cells: [
      [20, 60, 'ART 20'],
      [140, 60, 'Section 1'],
      [240, 60, 'Days TBA'],
      [340, 60, '9:20 AM - 10:25 AM'],
      [560, 60, 'Room 105'],
      [140, 100, '02'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['ART 20||09:20|10:25|Room 105|noDays'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'names of days with a remark in brackets',
    cells: [
      [60, 40, 'Monday (WFH)'],
      [330, 40, 'Tuesday (WFH)'],
      [600, 40, 'Wednesday (WFH)'],
      [60, 460, 'Thursday (WFH)'],
      [330, 460, 'Friday (WFH)'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with the word Classes',
    cells: [
      [60, 40, 'Monday Classes'],
      [330, 40, 'Tuesday Classes'],
      [600, 40, 'Wednesday Classes'],
      [60, 460, 'Thursday Classes'],
      [330, 460, 'Friday Classes'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with the word Day',
    cells: [
      [60, 40, 'Monday Day'],
      [330, 40, 'Tuesday Day'],
      [600, 40, 'Wednesday Day'],
      [60, 460, 'Thursday Day'],
      [330, 460, 'Friday Day'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with a date after a slash',
    cells: [
      [60, 40, 'Mon/4'],
      [330, 40, 'Tue/5'],
      [600, 40, 'Wed/6'],
      [60, 460, 'Thu/7'],
      [330, 460, 'Fri/8'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with other signs',
    cells: [
      [60, 40, 'Monday!'],
      [330, 40, 'Tuesday!'],
      [600, 40, 'Wednesday!'],
      [60, 460, 'Thursday!'],
      [330, 460, 'Friday!'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'a note with a date in a line of names',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [60, 460, 'Thursday'],
      [330, 460, 'Friday'],
      [600, 460, 'Essay due 1/9'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'days of office hours below the classes',
    cells: [
      [60, 40, 'Mon'],
      [330, 40, 'Tue'],
      [600, 40, 'Wed'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 300, 'Mon'],
      [330, 300, 'Fri'],
      [600, 300, '3:20 PM office hours'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with the word Schedule',
    cells: [
      [60, 40, 'Monday Schedule'],
      [330, 40, 'Tuesday Schedule'],
      [600, 40, 'Wednesday Schedule'],
      [60, 460, 'Thursday Schedule'],
      [330, 460, 'Friday Schedule'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'the word Today before the name of a day',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Today, Tuesday'],
      [600, 40, 'Wednesday'],
      [60, 460, 'Thursday'],
      [330, 460, 'Friday'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'one column for Saturday and Sunday',
    cells: [
      [30, 89.9, 'Monday (4)'],
      [30, 174.8, 'PSYC 1 LEC'],
      [30, 191, '2:40 – 3:45 PM'],
      [30, 207.2, 'Thimann Lecture 003'],
      [30, 257.1, 'Wednesday (6)'],
      [30, 283.6, 'PSYC 1 LEC'],
      [30, 299.8, '2:40 – 3:45 PM'],
      [30, 316, 'Thimann Lecture 003'],
      [30, 400.9, 'Friday (8)'],
      [30, 427.5, 'PSYC 1 LEC'],
      [30, 443.7, '2:40 – 3:45 PM'],
      [30, 459.9, 'Thimann Lecture 003'],
      [350, 400.9, 'Sat/Sun'],
    ],
    width: 6.53,
    height: 13,
    page: [489, 647],
    rows: ['PSYC 1|024|14:40|15:45|Thimann Lecture 003|'],
    notes: [],
  },
  {
    name: 'a weekend note below a week of five days',
    cells: [
      [64, 70, 'Monday'],
      [256.8, 70, 'Tuesday'],
      [449.7, 70, 'Wednesday'],
      [642.6, 70, 'Thursday'],
      [835.4, 70, 'Friday'],
      [450.7, 601, 'ANTH 2'],
      [65, 675.7, 'MUSC 80'],
      [65, 691.3, '5:20PM - 8:20PM'],
      [65, 706.9, 'Kresge Clrm 325'],
      [65, 387.6, 'Sat & Sun'],
    ],
    width: 6.32,
    height: 12,
    page: [1321, 831],
    rows: ['MUSC 80|0|17:20|20:20|Kresge Clrm 325|', 'ANTH 2|2||||noRoom,noTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a name that stands for two days',
    cells: [
      [60, 40, 'Mon'],
      [330, 40, 'Tue'],
      [600, 40, 'Wed'],
      [60, 460, 'TuTh'],
      [330, 460, 'Fri'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays', 'ART 20||13:20|14:25|ISB 221|noDays'],
    notes: [],
  },
  {
    name: 'a single letter below the name of a day',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 90, 'W'],
      [60, 130, 'CSE 30'],
      [60, 156, '9:20 AM - 10:25 AM'],
      [60, 182, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'another day below, with a remark behind its name',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [60, 460, 'Thursday'],
      [330, 460, 'Friday WFH'],
      [600, 460, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'the same day named again below',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 300, 'Monday'],
      [60, 340, 'CSE 30'],
      [60, 366, '9:20 AM - 10:25 AM'],
      [60, 392, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'the name of another day inside a week of six days',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [870, 40, 'Thursday'],
      [1140, 40, 'Friday'],
      [60, 700, 'Saturday'],
      [60, 300, 'Tuesday'],
      [60, 340, 'CSE 30'],
      [60, 366, '9:20 AM - 10:25 AM'],
      [60, 392, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays'],
    notes: [],
  },
  {
    name: 'another day below, in a planner of three rows',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 460, 'Wednesday'],
      [330, 460, 'Thursday'],
      [60, 510, 'CSE 30'],
      [60, 536, '9:20 AM - 10:25 AM'],
      [60, 562, 'Oakes 105'],
      [330, 510, 'HIS 10'],
      [330, 536, '11:40 AM - 1:15 PM'],
      [330, 562, 'Kresge Clrm 327'],
      [60, 880, 'Friday'],
      [330, 880, 'CSE 101 lab 3'],
      [60, 930, 'ART 20'],
      [60, 956, '1:20 PM - 2:25 PM'],
      [60, 982, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: [
      'CSE 30|02|09:20|10:25|Oakes 105|guessedDays',
      'HIS 10|13|11:40|13:15|Kresge Clrm 327|',
      'ART 20||13:20|14:25|ISB 221|noDays',
      'CSE 101|3||||noRoom,noTime',
    ],
    notes: [],
  },
  {
    name: 'the name of another day inside a week of five days',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [870, 40, 'Thursday'],
      [1140, 40, 'Friday'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [1140, 90, 'ART 20'],
      [1140, 116, '1:20 PM - 2:25 PM'],
      [1140, 142, 'ISB 221'],
      [60, 200, 'Tuesday'],
      [60, 240, 'ART 20'],
      [60, 266, '1:20 PM - 2:25 PM'],
      [60, 292, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'ART 20|04|13:20|14:25|ISB 221|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'long dates that leave no gap between two names',
    cells: [
      [60, 40, 'Monday, January 4'],
      [216, 40, 'Tuesday, January 5'],
      [388, 40, 'Wednesday, January 6'],
      [60, 400, 'Thursday, January 7'],
      [240, 400, 'Friday, January 8'],
      [412, 400, 'Notes'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [216, 90, 'HIS 10'],
      [216, 116, '11:40 AM - 1:15 PM'],
      [216, 142, 'Kresge Clrm 327'],
      [388, 90, 'CSE 30'],
      [388, 116, '9:20 AM - 10:25 AM'],
      [388, 142, 'Oakes 105'],
      [60, 450, 'HIS 10'],
      [60, 476, '11:40 AM - 1:15 PM'],
      [60, 502, 'Kresge Clrm 327'],
      [240, 450, 'ART 20'],
      [240, 476, '1:20 PM - 2:25 PM'],
      [240, 502, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|13|11:40|13:15|Kresge Clrm 327|guessedDays', 'ART 20|4|13:20|14:25|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'days of a quiz below the classes',
    cells: [
      [60, 40, 'Mon'],
      [330, 40, 'Tue'],
      [600, 40, 'Wed'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 300, 'Mon'],
      [330, 300, 'Fri'],
      [600, 300, 'CSE 30 quiz 2'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays', 'CSE 30|2||||guessedDays,noRoom,noTime'],
    notes: [],
  },
  {
    name: 'another day below, in a planner of several rows',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [600, 40, 'Wednesday'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [60, 460, 'Thursday'],
      [330, 460, 'Friday'],
      [600, 460, 'CSE 101 lab 3'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
      [330, 510, 'ART 20'],
      [330, 536, '1:20 PM - 2:25 PM'],
      [330, 562, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: [
      'CSE 30|02|09:20|10:25|Oakes 105|guessedDays',
      'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays',
      'ART 20||13:20|14:25|ISB 221|noDays',
      'CSE 101|2||||guessedDays,noRoom,noTime',
    ],
    notes: [],
  },
  {
    name: 'another day below, in a planner of one row',
    cells: [
      [60, 40, 'Monday'],
      [330, 40, 'Tuesday'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [60, 460, 'Thursday'],
      [330, 460, 'CSE 101 lab 3'],
      [60, 510, 'HIS 10'],
      [60, 536, '11:40 AM - 1:15 PM'],
      [60, 562, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays', 'CSE 101|1||||guessedDays,noRoom,noTime'],
    notes: [],
  },
  {
    name: 'a class in the column of Friday without its name',
    cells: [
      [60, 40, 'Mon'],
      [330, 40, 'Tue'],
      [600, 40, 'Wed'],
      [870, 40, 'Thu'],
      [60, 90, 'CSE 30'],
      [60, 116, '9:20 AM - 10:25 AM'],
      [60, 142, 'Oakes 105'],
      [330, 90, 'HIS 10'],
      [330, 116, '11:40 AM - 1:15 PM'],
      [330, 142, 'Kresge Clrm 327'],
      [600, 90, 'CSE 30'],
      [600, 116, '9:20 AM - 10:25 AM'],
      [600, 142, 'Oakes 105'],
      [1140, 90, 'ART 20'],
      [1140, 116, '1:20 PM - 2:25 PM'],
      [1140, 142, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|11:40|13:15|Kresge Clrm 327|guessedDays', 'ART 20|4|13:20|14:25|ISB 221|unsureText'],
    notes: [],
  },
  {
    name: 'a view of three days',
    cells: [
      [60, 40, 'Tue'],
      [330, 40, 'Wed'],
      [600, 40, 'Thu'],
      [60, 90, 'HIS 10'],
      [60, 116, '11:40 AM - 1:15 PM'],
      [60, 142, 'Kresge Clrm 327'],
      [330, 90, 'CSE 30'],
      [330, 116, '9:20 AM - 10:25 AM'],
      [330, 142, 'Oakes 105'],
      [600, 90, 'HIS 10'],
      [600, 116, '11:40 AM - 1:15 PM'],
      [600, 142, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|13|11:40|13:15|Kresge Clrm 327|guessedDays', 'CSE 30|2|09:20|10:25|Oakes 105|guessedDays'],
    notes: [],
  },
  {
    name: 'two days that are not beside each other',
    cells: [
      [60, 40, 'Tue'],
      [600, 40, 'Thu'],
      [60, 90, 'HIS 10'],
      [60, 116, '11:40 AM - 1:15 PM'],
      [60, 142, 'Kresge Clrm 327'],
      [600, 90, 'HIS 10'],
      [600, 116, '11:40 AM - 1:15 PM'],
      [600, 142, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|13|11:40|13:15|Kresge Clrm 327|'],
    notes: [],
  },
  {
    name: 'a view of the whole week with classes on two days',
    cells: [
      [60, 16, 'MONDAY'],
      [291.6, 16, 'TUESDAY'],
      [523.2, 16, 'WEDNESDAY'],
      [754.8, 16, 'THURSDAY'],
      [986.4, 16, 'FRIDAY'],
      [291.6, 43.3, 'BME 160 Research Programming'],
      [291.6, 62.9, '9am – 12pm'],
      [291.6, 82.4, 'Porter Acad 144'],
      [754.8, 43.3, 'ART 20 Introduction to Drawing'],
    ],
    width: 7.11,
    height: 13,
    page: [1247, 155],
    rows: ['BME 160|1|09:00|12:00|Porter Acad 144|', 'ART 20|3||||noRoom,noTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a numbered project beside a lone Sunday below a planner',
    cells: [
      [20, 40, 'Mon'],
      [190, 40, 'Tue'],
      [20, 100, 'PHYS 5A'],
      [20, 130, '1:20 – 2:25pm'],
      [500, 220, 'Project 2'],
      [20, 220, 'Sun'],
    ],
    expected: { course: 'PHYS 5A', days: [], start: '13:20', end: '14:25', room: '', issues: ['noDays', 'noRoom'] },
  },
])('$name', checkPhoto);

it.each<PhotoCase>([
  {
    name: 'a subject and number split under a narrow Course Number heading',
    cells: [
      [20, 20, 'Course'],
      [80, 20, 'Number'],
      [210, 20, 'Days'],
      [20, 80, 'CSE'],
      [80, 80, '30'],
    ],
    height: 21,
    expected: { course: 'CSE 30', days: [], start: '', end: '', room: '', issues: ['noDays', 'noRoom', 'noTime'] },
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'AM 10:30 under the heading Section, which is no course',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Section'],
      [260, 20, 'Days'],
      [360, 20, 'Time'],
      [560, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [140, 60, '01'],
      [260, 60, 'MWF'],
      [360, 60, '9:20 AM - 10:25 AM'],
      [560, 60, 'Oakes 105'],
      [140, 100, 'AM 10:30'],
      [260, 100, 'TuTh'],
      [360, 100, '1:30 PM - 3:05 PM'],
      [560, 100, 'ISB 221'],
      [20, 140, 'HIS 10'],
      [140, 140, '02'],
      [260, 140, 'MW'],
      [360, 140, '3:20 PM - 4:55 PM'],
      [560, 140, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|guessedCourse,unsureText', 'HIS 10|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'a course code under a heading Section that is far right of the heading Class',
    cells: [
      [20, 20, 'Class'],
      [200, 20, 'Section'],
      [320, 20, 'Days'],
      [420, 20, 'Time'],
      [620, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [200, 60, 'LEC 01'],
      [320, 60, 'MWF'],
      [420, 60, '9:20 AM - 10:25 AM'],
      [620, 60, 'Oakes 105'],
      [200, 100, 'ART 20'],
      [320, 100, 'TuTh'],
      [420, 100, '1:30 PM - 3:05 PM'],
      [620, 100, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|guessedCourse'],
    notes: [],
  },
  {
    name: 'LEC 2 under the heading Section, which is no course',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Section'],
      [260, 20, 'Days'],
      [360, 20, 'Time'],
      [560, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [140, 60, '01'],
      [260, 60, 'MWF'],
      [360, 60, '9:20 AM - 10:25 AM'],
      [560, 60, 'Oakes 105'],
      [140, 100, 'LEC 2'],
      [260, 100, 'TuTh'],
      [360, 100, '1:30 PM - 3:05 PM'],
      [560, 100, 'ISB 221'],
      [20, 140, 'HIS 10'],
      [140, 140, '02'],
      [260, 140, 'MW'],
      [360, 140, '3:20 PM - 4:55 PM'],
      [560, 140, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|guessedCourse', 'HIS 10|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'a short course below the word Section of Class & Section, behind row numbers',
    cells: [
      [4, 20, '1'],
      [4, 60, '2'],
      [4, 100, '3'],
      [4, 140, '4'],
      [60, 20, 'Class & Section'],
      [244, 20, 'Days'],
      [394, 20, 'Time'],
      [568, 20, 'Location'],
      [96, 60, 'HIS 10'],
      [100, 100, 'LIT 1'],
      [248, 100, 'MWF'],
      [338, 100, '9:20 AM - 10:25 AM'],
      [564, 100, 'Oakes 105'],
      [88, 140, 'MATH 19A'],
      [244, 140, 'TuTh'],
      [342, 140, '1:30 PM - 3:05 PM'],
      [572, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'LIT 1|024|09:20|10:25|Oakes 105|', 'MATH 19A|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a course code on the second line of a title, under the heading Title',
    cells: [
      [20, 20, 'Course'],
      [110, 20, 'Title'],
      [280, 20, 'Days'],
      [360, 20, 'Time'],
      [560, 20, 'Location'],
      [20, 80, 'CSE 30L'],
      [110, 80, 'Lab for'],
      [280, 80, 'MWF'],
      [360, 80, '9:20 AM - 10:25 AM'],
      [560, 80, 'Oakes 105'],
      [20, 140, 'HIS 10'],
      [110, 140, 'World'],
      [280, 140, 'TuTh'],
      [360, 140, '1:30 PM - 3:05 PM'],
      [560, 140, 'ISB 221'],
      [110, 102, 'CSE 30'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30L|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a short course under the heading Section, in a row with no cell under Class',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Section'],
      [260, 20, 'Days'],
      [360, 20, 'Time'],
      [560, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [140, 60, '01'],
      [260, 60, 'MWF'],
      [360, 60, '9:20 AM - 10:25 AM'],
      [560, 60, 'Oakes 105'],
      [140, 100, 'ART 1A'],
      [260, 100, 'TuTh'],
      [360, 100, '1:30 PM - 3:05 PM'],
      [560, 100, 'ISB 221'],
      [20, 140, 'HIS 10'],
      [140, 140, '02'],
      [260, 140, 'MW'],
      [360, 140, '3:20 PM - 4:55 PM'],
      [560, 140, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'ART 1A|13|13:30|15:05|ISB 221|', 'HIS 10|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'a subject under Section and a number under Units, which are no course together',
    cells: [
      [20, 20, 'Class'],
      [130, 20, 'Section'],
      [230, 20, 'Units'],
      [330, 20, 'Days'],
      [420, 20, 'Time'],
      [620, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [130, 60, '01'],
      [230, 60, '5'],
      [330, 60, 'MWF'],
      [420, 60, '9:20 AM - 10:25 AM'],
      [620, 60, 'Oakes 105'],
      [130, 100, 'ART'],
      [230, 100, '20'],
      [330, 100, 'TuTh'],
      [420, 100, '1:30 PM - 3:05 PM'],
      [620, 100, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|guessedCourse'],
    notes: [],
  },
  {
    name: 'HIS 01 under the heading Section, with a number that starts with 0',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Section'],
      [260, 20, 'Days'],
      [360, 20, 'Time'],
      [560, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [140, 60, '01'],
      [260, 60, 'MWF'],
      [360, 60, '9:20 AM - 10:25 AM'],
      [560, 60, 'Oakes 105'],
      [140, 100, 'HIS 01'],
      [260, 100, 'TuTh'],
      [360, 100, '1:30 PM - 3:05 PM'],
      [560, 100, 'ISB 221'],
      [20, 140, 'HIS 10'],
      [140, 140, '02'],
      [260, 140, 'MW'],
      [360, 140, '3:20 PM - 4:55 PM'],
      [560, 140, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|guessedCourse', 'HIS 10|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'the heading Format between the course and the time',
    cells: [
      [20, 20, 'Course'],
      [130, 20, 'Format'],
      [180, 20, 'Time'],
      [400, 20, 'Days'],
      [480, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [130, 60, 'LEC'],
      [180, 60, '9:20 AM - 10:25 AM'],
      [400, 60, 'MWF'],
      [480, 60, 'Oakes 105'],
      [20, 100, 'HIS 10'],
      [130, 100, 'SEM'],
      [180, 100, '1:30 PM - 3:05 PM'],
      [400, 100, 'TuTh'],
      [480, 100, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'days of the final exams under the heading Final',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Time'],
      [420, 20, 'Location'],
      [590, 20, 'Final'],
      [20, 60, 'CSE 30'],
      [140, 60, 'MWF 9:20 AM - 10:25 AM'],
      [420, 60, 'Oakes 105'],
      [590, 60, 'Mon'],
      [20, 100, 'HIS 10'],
      [140, 100, 'TuTh 1:30 PM - 3:05 PM'],
      [420, 100, 'ISB 221'],
      [590, 100, 'Tue'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a single W under the heading Notes, in a table with the heading Days',
    cells: [
      [90.1, 70.2, 'Course'],
      [213.3, 70.2, 'Days'],
      [501.2, 70.2, 'Location'],
      [666.2, 70.2, 'Notes'],
      [86, 97.4, 'POLI 20'],
      [197.4, 97.4, 'Tue, Thu'],
      [304.8, 97.4, '5:20PM - 8:25PM'],
      [479.2, 97.4, 'Soc Sci 1 110'],
      [681.6, 124.6, 'W'],
      [304.8, 70.2, 'Time'],
    ],
    width: 9.4,
    height: 15,
    page: [773, 203],
    rows: ['POLI 20|13|17:20|20:25|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'names such as M. Staff under the heading TA, which start like a day',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Time'],
      [410, 20, 'Room'],
      [580, 20, 'TA'],
      [20, 60, 'CSE 30'],
      [140, 60, 'MWF 9:20 AM - 10:25 AM'],
      [410, 60, 'Oakes 105'],
      [580, 60, 'M. Staff'],
      [20, 100, 'HIS 10'],
      [140, 100, 'TuTh 1:30 PM - 3:05 PM'],
      [410, 100, 'ISB 221'],
      [580, 100, 'F. Staff'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'days of office hours under the heading OH, in a table with no days',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Location'],
      [310, 20, 'Time'],
      [520, 20, 'OH'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Oakes 105'],
      [310, 60, '9:20 AM - 10:25 AM'],
      [520, 60, 'Mon'],
      [20, 100, 'HIS 10'],
      [140, 100, 'ISB 221'],
      [310, 100, '1:30 PM - 3:05 PM'],
      [520, 100, 'Tue'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30||09:20|10:25|Oakes 105|noDays', 'HIS 10||13:30|15:05|ISB 221|noDays'],
    notes: [],
  },
  {
    name: 'one cell MW among other notes under the heading Notes',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Room'],
      [320, 20, 'Time'],
      [530, 20, 'Weekdays'],
      [650, 20, 'Notes'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Oakes 105'],
      [320, 60, '9:20 AM - 10:25 AM'],
      [530, 60, 'MWF'],
      [650, 60, 'laptop'],
      [20, 100, 'HIS 10'],
      [140, 100, 'ISB 221'],
      [320, 100, '1:30 PM - 3:05 PM'],
      [530, 100, 'TuTh'],
      [650, 100, 'brushes'],
      [20, 140, 'ART 20'],
      [140, 140, 'Soc Sci 1 110'],
      [320, 140, '3:20 PM - 4:55 PM'],
      [650, 140, 'MW'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'ART 20||15:20|16:55|Soc Sci 1 110|noDays'],
    notes: [],
  },
  {
    name: 'times of reminders under the heading Reminder, in a table with the heading Schedule',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Schedule'],
      [500, 20, 'Location'],
      [700, 20, 'Reminder'],
      [20, 60, 'CSE 30'],
      [200, 60, 'MWF 9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [700, 60, '9:00 AM'],
      [20, 100, 'HIS 10'],
      [200, 100, 'TuTh 1:30 PM - 3:05 PM'],
      [500, 100, 'ISB 221'],
      [700, 100, '1:10 PM'],
      [20, 140, 'ART 20'],
      [200, 140, 'MW 3:20 PM - 4:55 PM'],
      [500, 140, 'Soc Sci 1 110'],
      [700, 140, '3:00 PM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'ART 20|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'times of reminders under the heading Reminder, in a table with the headings Start and End',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Days'],
      [220, 20, 'Start'],
      [340, 20, 'End'],
      [500, 20, 'Location'],
      [700, 20, 'Reminder'],
      [20, 60, 'CSE 30'],
      [140, 60, 'MWF'],
      [220, 60, '9:20 AM'],
      [340, 60, '10:25 AM'],
      [500, 60, 'Oakes 105'],
      [700, 60, '9:00 AM'],
      [20, 100, 'HIS 10'],
      [140, 100, 'TuTh'],
      [220, 100, '1:30 PM'],
      [340, 100, '3:05 PM'],
      [500, 100, 'ISB 221'],
      [700, 100, '1:10 PM'],
      [20, 140, 'ART 20'],
      [140, 140, 'MW'],
      [220, 140, '3:20 PM'],
      [340, 140, '4:55 PM'],
      [500, 140, 'Soc Sci 1 110'],
      [700, 140, '3:00 PM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'ART 20|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'days under the heading Weekdays, with TBA in one row',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Room'],
      [320, 20, 'Time'],
      [530, 20, 'Weekdays'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Oakes 105'],
      [320, 60, '9:20 AM - 10:25 AM'],
      [530, 60, 'MWF'],
      [20, 100, 'HIS 10'],
      [140, 100, 'ISB 221'],
      [320, 100, '1:30 PM - 3:05 PM'],
      [530, 100, 'TuTh'],
      [20, 140, 'WRIT 2'],
      [140, 140, 'Online'],
      [320, 140, 'TBA'],
      [530, 140, 'TBA'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'WRIT 2||||Online|noDays,noTime'],
    notes: [],
  },
  {
    name: 'days under the heading Weekdays, right of the room',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Room'],
      [320, 20, 'Time'],
      [530, 20, 'Weekdays'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Oakes 105'],
      [320, 60, '9:20 AM - 10:25 AM'],
      [530, 60, 'MWF'],
      [20, 100, 'HIS 10'],
      [140, 100, 'ISB 221'],
      [320, 100, '1:30 PM - 3:05 PM'],
      [530, 100, 'TuTh'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a table with no class numbers, with its lines close together',
    cells: [
      [138, 25, 'Course'],
      [380, 25, 'Days'],
      [470, 25, 'Time'],
      [680, 25, 'Location'],
      [33, 57, 'CSE 30 - Python Programming'],
      [380, 57, 'MWF'],
      [470, 57, '9:20 AM - 10:25 AM'],
      [680, 57, 'ISB 221'],
      [58, 89, 'HIS 10 - World History'],
      [68, 121, 'MATH 19A - Calculus I'],
      [380, 121, 'TuTh'],
      [470, 121, '1:30 PM - 3:05 PM'],
      [680, 121, 'Oakes 105'],
      [58, 153, 'LIT 1 - Literary Topics'],
      [380, 153, 'MW'],
      [470, 153, '3:20 PM - 4:55 PM'],
      [680, 153, 'Kresge 327'],
    ],
    width: 10,
    height: 22,
    page: [830, 260],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|', 'HIS 10|||||noDays,noRoom,noTime', 'MATH 19A|13|13:30|15:05|Oakes 105|', 'LIT 1|02|15:20|16:55|Kresge 327|'],
    notes: [],
  },
  {
    name: 'course codes with a colon behind them, one with no class number',
    cells: [
      [20, 20, 'Class Number'],
      [160, 20, 'Course'],
      [320, 20, 'Days'],
      [420, 20, 'Time'],
      [620, 20, 'Location'],
      [160, 60, 'LIT 1:'],
      [20, 100, '20263'],
      [160, 100, 'CSE 30:'],
      [320, 100, 'MWF'],
      [420, 100, '9:20 AM - 10:25 AM'],
      [620, 100, 'Oakes 105'],
      [20, 140, '20264'],
      [160, 140, 'HIS 10:'],
      [320, 140, 'TuTh'],
      [420, 140, '1:30 PM - 3:05 PM'],
      [620, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['LIT 1|||||noDays,noRoom,noTime', 'CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'as many lines with a course as lines with a class number',
    cells: [
      [20, 20, 'Course'],
      [130, 20, 'Class Number'],
      [280, 20, 'Days'],
      [360, 20, 'Time'],
      [570, 20, 'Location'],
      [20, 60, 'HIS 10'],
      [20, 100, 'CSE 30'],
      [130, 100, '12345'],
      [280, 100, 'MWF'],
      [360, 100, '9:20 AM - 10:25 AM'],
      [570, 100, 'Oakes 105'],
      [20, 140, 'ART'],
      [130, 140, '23456'],
      [280, 140, 'TuTh'],
      [360, 140, '1:30 PM - 3:05 PM'],
      [570, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'CSE 30|024|09:20|10:25|Oakes 105|', '|13|13:30|15:05|ISB 221|noCourse'],
    notes: [],
  },
  {
    name: 'an online class with no class number above the classes that have one',
    cells: [
      [20, 20, 'Class Number'],
      [170, 20, 'Course'],
      [290, 20, 'Days'],
      [370, 20, 'Time'],
      [580, 20, 'Location'],
      [170, 60, 'HIS 10'],
      [20, 100, '12345'],
      [170, 100, 'CSE 30'],
      [290, 100, 'MWF'],
      [370, 100, '9:20 AM - 10:25 AM'],
      [580, 100, 'Oakes 105'],
      [20, 140, '23456'],
      [170, 140, 'ART 20'],
      [290, 140, 'TuTh'],
      [370, 140, '1:30 PM - 3:05 PM'],
      [580, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'CSE 30|024|09:20|10:25|Oakes 105|', 'ART 20|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'two courses close together, the upper one with a room on its line',
    cells: [
      [436, 49, 'Days'],
      [26, 49.8, 'Class'],
      [216, 49.8, 'Course'],
      [26, 84.9, 'Number'],
      [956, 133.2, 'Baskin Engr 152'],
      [216, 134, 'CSE 30'],
      [26, 183.1, '30263'],
      [216, 183.1, 'MATH 19A'],
      [436, 183.1, 'TuTh'],
      [626, 183.1, '11:40 AM - 1:15 PM'],
      [956, 183.1, 'Classroom Unit 002'],
      [626, 49.8, 'Time'],
      [956, 49.8, 'Location'],
    ],
    width: 13.8,
    height: 28,
    page: [1244, 319],
    rows: ['CSE 30||||Baskin Engr 152|noDays,noTime', 'MATH 19A|13|11:40|13:15|Classroom Unit 002|'],
    notes: [],
  },
  {
    name: 'two course codes close together above one class number',
    cells: [
      [436, 49, 'Days'],
      [26, 49.8, 'Class #'],
      [216, 49.8, 'Course'],
      [216, 98.9, 'CSE 30'],
      [956, 133.2, 'Baskin Engr 152'],
      [26, 134, '20263'],
      [216, 134, 'CSE 30L'],
      [436, 134, 'MWF'],
      [626, 134, '9:20 AM - 10:25 AM'],
      [626, 49.8, 'Time'],
      [956, 49.8, 'Location'],
    ],
    width: 13.7,
    height: 28,
    page: [1244, 319],
    rows: ['CSE 30|||||noDays,noRoom,noTime', 'CSE 30L|024|09:20|10:25|Baskin Engr 152|guessedCourse'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a class with no meeting above a line of office hours',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [200, 60, 'MWF'],
      [300, 60, '9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [20, 100, 'HIS 10'],
      [20, 156, 'CSE 30 office hours: Mon 2:00 PM - 3:00 PM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|||||noDays,noRoom,noTime', 'CSE 30|0|14:00|15:00||noRoom'],
    notes: [],
  },
  {
    name: 'a line with a day and a clock between two classes',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Days'],
      [280, 20, 'Time'],
      [490, 20, 'Location'],
      [20, 90, 'CSE 30'],
      [140, 90, 'Monday'],
      [280, 90, '9:20 AM - 10:25 AM'],
      [490, 90, 'Oakes 105'],
      [20, 160, 'MATH 19A'],
      [140, 160, 'Thursday'],
      [280, 160, '1:30 PM - 3:05 PM'],
      [490, 160, 'ISB 221'],
      [140, 134, 'Mon 9:00 AM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|', 'MATH 19A|3|13:30|15:05|ISB 221|'],
    notes: ['Couldn\'t read a row starting "Mon 9:00 AM".'],
  },
  {
    name: 'days on two lines, with the first line above the row of the class',
    cells: [
      [31.8, 22.6, 'Course'],
      [177.8, 22.6, 'Days'],
      [549.8, 22.6, 'Location'],
      [31.8, 104.2, 'CSE 30'],
      [177.8, 77, 'Wednesday,'],
      [31.8, 158.6, 'MATH 19A'],
      [177.8, 131.4, 'Tuesday,'],
      [177.8, 158.6, 'Thursday'],
      [323.8, 158.6, '11:40 AM - 1:15 PM'],
      [549.8, 158.6, 'Kresge Acad 3201'],
      [323.8, 22.6, 'Time'],
    ],
    width: 10.54,
    height: 22,
    page: [776, 322],
    rows: ['CSE 30|2||||guessedDays,noRoom,noTime', 'MATH 19A|3|11:40|13:15|Kresge Acad 3201|guessedDays'],
    notes: ['Couldn\'t read a row starting "Tuesday,".'],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a line with a clock above a web address',
    cells: [
      [20, 20, 'LIT 1'],
      [200, 20, 'section at 3:20 PM'],
      [20, 50, 'canvas.ucsc.edu'],
      [20, 100, 'CSE 30  MWF 9:20 AM - 10:25 AM  Oakes 105'],
      [20, 130, 'HIS 10  TuTh 1:30 PM - 3:05 PM  ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: ["Couldn't read everything about LIT 1."],
  },
  {
    name: 'the mail address of the instructor above the table',
    cells: [
      [24, 27.7, 'CSE 30: Programming Abstractions'],
      [800, 27.7, 'Sam Slug'],
      [800, 75.7, 'sslug@ucsc.edu'],
      [26, 151.7, 'Section'],
      [196, 151.7, 'Days'],
      [666, 151.7, 'Room'],
      [26, 204.8, '01'],
      [196, 204.8, 'MWF'],
      [366, 204.8, '9:20 AM - 10:25 AM'],
      [666, 204.8, 'Baskin Engr 152'],
      [366, 151.7, 'Time'],
    ],
    width: 13.3,
    height: 19,
    page: [1070, 337],
    rows: ['CSE 30|024|09:20|10:25|Baskin Engr 152|'],
    notes: [],
  },
  {
    name: 'a class with no time above a web address, in a list',
    cells: [
      [20, 20, 'My fall classes'],
      [20, 60, 'CSE 30 MWF 9:20 AM - 10:25 AM Oakes 105'],
      [20, 100, 'HIS 10 online'],
      [20, 140, 'cse30.ucsc.edu'],
      [20, 180, 'ART 20 TuTh 1:30 PM - 3:05 PM ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'ART 20|13|13:30|15:05|ISB 221|'],
    notes: ["Couldn't read everything about HIS 10."],
  },
  {
    name: 'a browser tab with the title of a homework above the address',
    cells: [
      [60, 12, 'MyUCSC'],
      [280, 12, 'ECON 11A HW 3'],
      [120, 48, 'my.ucsc.edu/psc/csprd/EMPLOYEE/SA/c/SSR_STUDENT'],
      [300, 140, 'CSE 30 - Programming'],
      [300, 180, 'Class Nbr'],
      [410, 180, 'Section'],
      [510, 180, 'Component'],
      [630, 180, 'Days & Times'],
      [860, 180, 'Room'],
      [300, 212, '12345'],
      [410, 212, '01'],
      [510, 212, 'Lecture'],
      [630, 212, 'MoWeFr 9:20AM - 10:25AM'],
      [860, 212, 'Oakes Acad 105'],
      [300, 280, 'HIS 10 - World History'],
      [300, 320, 'Class Nbr'],
      [410, 320, 'Section'],
      [510, 320, 'Component'],
      [630, 320, 'Days & Times'],
      [860, 320, 'Room'],
      [300, 352, '23456'],
      [410, 352, '02'],
      [510, 352, 'Lecture'],
      [630, 352, 'TuTh 1:30PM - 3:05PM'],
      [860, 352, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['CSE 30|024|09:20|10:25|Oakes Acad 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a meeting between two classes that is not nearer to the class below it',
    cells: [
      [20, 20, 'Course'],
      [160, 20, 'Title'],
      [340, 20, 'Days'],
      [440, 20, 'Time'],
      [640, 20, 'Instructor'],
      [20, 60, 'HIS 10'],
      [160, 60, 'U.S. History'],
      [340, 60, 'MWF'],
      [440, 60, '9:20 AM - 10:25 AM'],
      [640, 60, 'Smith'],
      [340, 104, 'Tu'],
      [440, 104, '1:30 PM - 2:35 PM'],
      [640, 104, 'Staff'],
      [20, 140, 'CHEM 1A'],
      [160, 140, 'General Chemistry'],
      [640, 140, 'Binder'],
      [20, 180, 'LIT 1'],
      [160, 180, 'Reading'],
      [340, 180, 'TuTh'],
      [440, 180, '3:20 PM - 4:55 PM'],
      [640, 180, 'Lee'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|024|09:20|10:25||noRoom', 'HIS 10|1|13:30|14:35||guessedCourse,noRoom', 'CHEM 1A|||||noDays,noRoom,noTime', 'LIT 1|13|15:20|16:55||noRoom'],
    notes: [],
  },
  {
    name: 'a meeting that is nearer to the class below it, in a table with no rooms',
    cells: [
      [20, 20, 'Course'],
      [160, 20, 'Title'],
      [340, 20, 'Days'],
      [440, 20, 'Time'],
      [640, 20, 'Instructor'],
      [20, 60, 'HIS 10'],
      [160, 60, 'U.S. History'],
      [340, 60, 'MWF'],
      [440, 60, '9:20 AM - 10:25 AM'],
      [640, 60, 'Smith'],
      [340, 108, 'Tu'],
      [440, 108, '1:30 PM - 2:35 PM'],
      [640, 108, 'Staff'],
      [20, 140, 'CHEM 1A'],
      [160, 140, 'General Chemistry'],
      [640, 140, 'Binder'],
      [20, 180, 'LIT 1'],
      [160, 180, 'Reading'],
      [340, 180, 'TuTh'],
      [440, 180, '3:20 PM - 4:55 PM'],
      [640, 180, 'Lee'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|024|09:20|10:25||noRoom', 'CHEM 1A|1|13:30|14:35||noRoom', 'LIT 1|13|15:20|16:55||noRoom'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'grades W and F under the heading Grade, in a table with the heading Schedule',
    cells: [
      [40, 35, 'Course'],
      [156, 35, 'Schedule'],
      [465, 35, 'Room'],
      [660, 35, 'Grade'],
      [40, 80, 'CSE 30'],
      [156, 80, 'MWF 9:20 AM - 10:25 AM'],
      [465, 80, 'ISB 221'],
      [679, 80, 'W'],
      [40, 125, 'MATH 19A'],
      [156, 125, 'TuTh 11:40 AM - 1:15 PM'],
      [465, 125, 'Kresge Acad 3201'],
      [679, 125, 'F'],
      [40, 170, 'LIT 1'],
      [156, 170, 'MW 3:20 PM - 4:55 PM'],
      [465, 170, 'Soc Sci 1 110'],
      [679, 170, 'W'],
      [40, 215, 'HAVC 10'],
      [156, 215, 'F 8:00 AM - 9:05 AM'],
      [465, 215, 'Porter Acad 144'],
      [679, 215, 'W'],
    ],
    width: 10,
    height: 15,
    page: [760, 285],
    rows: [
      'CSE 30|024|09:20|10:25|ISB 221|',
      'MATH 19A|13|11:40|13:15|Kresge Acad 3201|',
      'LIT 1|02|15:20|16:55|Soc Sci 1 110|',
      'HAVC 10|4|08:00|09:05|Porter Acad 144|',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'start and end times under the headings Begins and Ends',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Location'],
      [320, 20, 'Days'],
      [400, 20, 'Begins'],
      [510, 20, 'Ends'],
      [20, 60, 'CSE 30'],
      [140, 60, 'Oakes 105'],
      [320, 60, 'MWF'],
      [400, 60, '9:20 AM'],
      [510, 60, '10:25 AM'],
      [20, 100, 'HIS 10'],
      [140, 100, 'ISB 221'],
      [320, 100, 'TuTh'],
      [400, 100, '1:30 PM'],
      [510, 100, '3:05 PM'],
      [20, 140, 'ART 20'],
      [140, 140, 'Soc Sci 1 110'],
      [320, 140, 'MW'],
      [400, 140, '3:20 PM'],
      [510, 140, '4:55 PM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'ART 20|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'days, time and room in one cell, on lines above and below the line of the class',
    cells: [
      [20, 20, 'Class'],
      [140, 20, 'Section'],
      [240, 20, 'Day(s) & Location(s)'],
      [480, 20, 'Instructor'],
      [20, 74, 'CSE 30'],
      [140, 74, '01'],
      [240, 62, 'MWF 9:20 AM - 10:25 AM'],
      [240, 86, 'Oakes 105'],
      [480, 74, 'Staff'],
      [20, 144, 'HIS 10'],
      [140, 144, '01'],
      [240, 120, 'TuTh 1:30 PM - 3:05 PM'],
      [240, 144, 'ISB'],
      [240, 168, '221'],
      [480, 144, 'Staff'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a second meeting near the next class, in a table with the heading Room',
    cells: [
      [454, 77.9, 'Days/Times'],
      [282, 78.5, 'Class'],
      [704, 78.5, 'Room'],
      [282, 132.9, 'MATH 11A-01'],
      [454, 132.9, 'MoWeFr 9:20AM -'],
      [454, 235.7, 'We 1:20PM - 2:25PM'],
      [704, 235.7, 'Oakes 105'],
      [282, 290.1, 'ART 125-02'],
    ],
    width: 12.9,
    height: 23,
    page: [1245, 422],
    rows: ['MATH 11A|024|09:20|||noRoom,noTime', 'MATH 11A|2|13:20|14:25|Oakes 105|guessedCourse', 'ART 125|||||noDays,noRoom,noTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'courses under the heading Dept / Course',
    cells: [
      [20, 20, 'Dept / Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'HIS 10'],
      [20, 100, 'LIT 1'],
      [200, 100, 'MWF'],
      [300, 100, '9:20 AM - 10:25 AM'],
      [500, 100, 'Oakes 105'],
      [20, 140, 'MATH 19A'],
      [200, 140, 'TuTh'],
      [300, 140, '1:30 PM - 3:05 PM'],
      [500, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'LIT 1|024|09:20|10:25|Oakes 105|', 'MATH 19A|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a course far left of the table that does not reach the heading Course',
    cells: [
      [356, 90, 'Course'],
      [544, 90, 'Days'],
      [914, 90, 'Room'],
      [260, 120, 'CSE 30'],
      [520, 120, 'MWF'],
      [620, 120, '9:20 AM - 10:25 AM'],
      [840, 120, 'Oakes 105'],
      [260, 150, 'WRIT 2'],
      [16, 116, 'MATH 19A'],
    ],
    width: 8,
    height: 18,
    page: [1028, 258],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'WRIT 2|||||noDays,noRoom,noTime'],
    notes: [],
  },
  {
    name: 'courses that start left of the heading My Class',
    cells: [
      [68, 20, 'My Class'],
      [224, 20, 'Days'],
      [374, 20, 'Time'],
      [548, 20, 'Location'],
      [20, 60, 'HIS 10'],
      [20, 100, 'LIT 1'],
      [200, 100, 'MWF'],
      [300, 100, '9:20 AM - 10:25 AM'],
      [500, 100, 'Oakes 105'],
      [20, 140, 'MATH 19A'],
      [200, 140, 'TuTh'],
      [300, 140, '1:30 PM - 3:05 PM'],
      [500, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'LIT 1|024|09:20|10:25|Oakes 105|', 'MATH 19A|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'old courses under the heading Replaces, left of the heading Course',
    cells: [
      [38, 20, 'Replaces'],
      [181, 20, 'Course'],
      [324, 20, 'Days'],
      [474, 20, 'Time'],
      [648, 20, 'Location'],
      [46, 60, 'CSE 12'],
      [181, 60, 'CSE 30'],
      [328, 60, 'MWF'],
      [418, 60, '9:20 AM - 10:25 AM'],
      [644, 60, 'Oakes 105'],
      [50, 100, 'HIS 2'],
      [181, 100, 'HIS 10'],
      [324, 100, 'TuTh'],
      [422, 100, '1:30 PM - 3:05 PM'],
      [652, 100, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a title in capitals on three lines, with the word ART',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'HAVC 10'],
      [200, 60, 'MWF'],
      [300, 60, '9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [20, 86, 'INTRO TO'],
      [20, 112, 'ART'],
      [20, 138, 'HISTORY'],
      [20, 190, 'CSE 30'],
      [200, 190, 'TuTh'],
      [300, 190, '1:30 PM - 3:05 PM'],
      [500, 190, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HAVC 10|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'LEC above 01 below each course',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [200, 60, 'MWF'],
      [300, 60, '9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [20, 86, 'LEC'],
      [20, 112, '01'],
      [20, 160, 'HIS 10'],
      [20, 186, 'LEC'],
      [20, 212, '02'],
      [200, 160, 'TuTh'],
      [300, 160, '1:30 PM - 3:05 PM'],
      [500, 160, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'course codes on two lines of a narrow column, with the number on the line of the time',
    cells: [
      [20, 20, 'Course'],
      [120, 20, 'Days'],
      [220, 20, 'Time'],
      [420, 20, 'Location'],
      [20, 60, 'MATH'],
      [20, 86, '19A'],
      [120, 86, 'MWF'],
      [220, 86, '9:20 AM - 10:25 AM'],
      [420, 86, 'Oakes 105'],
      [20, 130, 'CHEM'],
      [20, 156, '1B'],
      [120, 156, 'TuTh'],
      [220, 156, '1:30 PM - 3:05 PM'],
      [420, 156, 'ISB 221'],
      [20, 200, 'LIT 1'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['MATH 19A|024|09:20|10:25|Oakes 105|', 'CHEM 1B|13|13:30|15:05|ISB 221|', 'LIT 1|||||noDays,noRoom,noTime'],
    notes: [],
  },
  {
    name: 'the word ART on the line of a meeting, below its course and above a row number',
    cells: [
      [44, 20, 'Course'],
      [240, 20, 'Days'],
      [340, 20, 'Time'],
      [540, 20, 'Location'],
      [20, 60, '1'],
      [44, 60, 'HAVC 10'],
      [44, 86, 'ART'],
      [240, 86, 'MWF'],
      [340, 86, '9:20 AM - 10:25 AM'],
      [540, 86, 'Oakes 105'],
      [20, 122, '2'],
      [44, 122, 'CSE 30'],
      [240, 122, 'TuTh'],
      [340, 122, '1:30 PM - 3:05 PM'],
      [540, 122, 'ISB 221'],
      [20, 158, '3'],
      [44, 158, 'HIS 10'],
      [240, 158, 'MW'],
      [340, 158, '3:20 PM - 4:55 PM'],
      [540, 158, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [900, 300],
    rows: ['HAVC 10|024|09:20|10:25|Oakes 105|', 'CSE 30|13|13:30|15:05|ISB 221|', 'HIS 10|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a bookmark with a course below the address of the browser',
    cells: [
      [60, 12, 'MyUCSC'],
      [400, 12, 'Inbox'],
      [120, 48, 'my.ucsc.edu/psc/csprd'],
      [40, 80, 'CSE 101 Notes'],
      [260, 80, 'Canvas'],
      [400, 80, 'Gmail'],
      [40, 130, 'Class Nbr'],
      [150, 130, 'Section'],
      [250, 130, 'Component'],
      [370, 130, 'Days & Times'],
      [600, 130, 'Room'],
      [40, 162, '12345'],
      [150, 162, '01'],
      [250, 162, 'Lecture'],
      [370, 162, 'MoWeFr 9:20AM - 10:25AM'],
      [600, 162, 'Oakes Acad 105'],
      [40, 220, 'HIS 10 - World History'],
      [40, 260, 'Class Nbr'],
      [150, 260, 'Section'],
      [250, 260, 'Component'],
      [370, 260, 'Days & Times'],
      [600, 260, 'Room'],
      [40, 292, '23456'],
      [150, 292, '02'],
      [250, 292, 'Lecture'],
      [370, 292, 'TuTh 1:30PM - 3:05PM'],
      [600, 292, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['|024|09:20|10:25|Oakes Acad 105|noCourse', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: ["Couldn't read everything about CSE 101."],
  },
  {
    name: 'titles in the centre above each table, alone on their lines',
    cells: [
      [420, 60, 'CSE 30 - Programming'],
      [100, 100, 'Class Nbr'],
      [210, 100, 'Section'],
      [310, 100, 'Component'],
      [430, 100, 'Days & Times'],
      [660, 100, 'Room'],
      [100, 132, '12345'],
      [210, 132, '01'],
      [310, 132, 'Lecture'],
      [430, 132, 'MoWeFr 9:20AM - 10:25AM'],
      [660, 132, 'Oakes Acad 105'],
      [420, 200, 'HIS 10 - World History'],
      [100, 240, 'Class Nbr'],
      [210, 240, 'Section'],
      [310, 240, 'Component'],
      [430, 240, 'Days & Times'],
      [660, 240, 'Room'],
      [100, 272, '23456'],
      [210, 272, '02'],
      [310, 272, 'Lecture'],
      [430, 272, 'TuTh 1:30PM - 3:05PM'],
      [660, 272, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['CSE 30|024|09:20|10:25|Oakes Acad 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a title far right of the table, on a line with other words',
    cells: [
      [60, 60, 'MyUCSC'],
      [480, 60, 'CSE 101 - Google Docs'],
      [200, 120, 'Class Nbr'],
      [310, 120, 'Section'],
      [410, 120, 'Component'],
      [530, 120, 'Days & Times'],
      [760, 120, 'Room'],
      [200, 152, '12345'],
      [310, 152, '01'],
      [410, 152, 'Lecture'],
      [530, 152, 'MoWeFr 9:20AM - 10:25AM'],
      [760, 152, 'Oakes Acad 105'],
      [200, 220, 'HIS 10 - World History'],
      [200, 260, 'Class Nbr'],
      [310, 260, 'Section'],
      [410, 260, 'Component'],
      [530, 260, 'Days & Times'],
      [760, 260, 'Room'],
      [200, 292, '23456'],
      [310, 292, '02'],
      [410, 292, 'Lecture'],
      [530, 292, 'TuTh 1:30PM - 3:05PM'],
      [760, 292, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['|024|09:20|10:25|Oakes Acad 105|noCourse', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: ["Couldn't read everything about CSE 101."],
  },
  {
    name: 'a list with the menu of the enrollment page beside it',
    cells: [
      [440, 162.8, 'CSE 30 - Prog Abs: Python'],
      [556, 212.8, 'Days & Times'],
      [436, 213.5, 'Section'],
      [876, 213.5, 'Room'],
      [1136, 213.5, 'Instructor'],
      [876, 251.2, 'J Baskin Engr 152'],
      [556, 251.9, 'MoWeFr 9:20AM - 10:25AM'],
      [1136, 251.9, 'Staff'],
      [56, 314.8, 'Enrollment: Drop Classes'],
      [440, 324.3, 'MATH 19A - Calculus'],
      [556, 373.6, 'Days & Times'],
      [436, 374.3, 'Section'],
      [876, 374.3, 'Room'],
      [56, 383.5, 'Enrollment: Edit a Class'],
    ],
    width: 12.2,
    height: 25,
    page: [1305, 673],
    rows: ['CSE 30|024|09:20|10:25|J Baskin Engr 152|', 'CSE 30|||||noDays,noRoom,noTime'],
    notes: ["Couldn't read everything about MATH 19A."],
  },
  {
    name: 'a browser tab with a course directly above the first column',
    cells: [
      [200, 12, 'CSE 101 - Google Docs'],
      [460, 12, 'MyUCSC'],
      [120, 48, 'my.ucsc.edu/psc/csprd/EMPLOYEE/SA/c/SSR_STUDENT'],
      [200, 120, 'Class Nbr'],
      [310, 120, 'Section'],
      [410, 120, 'Component'],
      [530, 120, 'Days & Times'],
      [760, 120, 'Room'],
      [200, 152, '12345'],
      [310, 152, '01'],
      [410, 152, 'Lecture'],
      [530, 152, 'MoWeFr 9:20AM - 10:25AM'],
      [760, 152, 'Oakes Acad 105'],
      [200, 220, 'HIS 10 - World History'],
      [200, 260, 'Class Nbr'],
      [310, 260, 'Section'],
      [410, 260, 'Component'],
      [530, 260, 'Days & Times'],
      [760, 260, 'Room'],
      [200, 292, '23456'],
      [310, 292, '02'],
      [410, 292, 'Lecture'],
      [530, 292, 'TuTh 1:30PM - 3:05PM'],
      [760, 292, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['|024|09:20|10:25|Oakes Acad 105|noCourse', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a title behind a word of the menu, at the left edge of the table',
    cells: [
      [20, 60, 'Enroll'],
      [20, 100, 'Class Schedule'],
      [20, 140, 'Academics'],
      [260, 60, 'CSE 30 - Programming'],
      [260, 100, 'Class Nbr'],
      [370, 100, 'Component'],
      [490, 100, 'Days & Times'],
      [720, 100, 'Room'],
      [260, 132, '12345'],
      [370, 132, 'Lecture'],
      [490, 132, 'MoWeFr 9:20AM - 10:25AM'],
      [720, 132, 'Oakes Acad 105'],
    ],
    width: 8,
    height: 20,
    page: [1200, 700],
    rows: ['CSE 30|024|09:20|10:25|Oakes Acad 105|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a list with no section column beside the menu of the enrollment page',
    cells: [
      [440, 336.3, 'MATH 19A - Calculus'],
      [436, 386.3, 'Days & Times'],
      [756, 386.3, 'Room'],
      [56, 387.1, 'Enrollment: Edit a Class'],
      [56, 523.1, 'Enrollment Shopping Cart'],
      [440, 529.5, 'HIS 10 - US History'],
      [436, 617.9, 'TuTh 3:20PM - 4:55PM'],
      [756, 617.9, 'Humanities 1 202'],
    ],
    width: 12.2,
    height: 23,
    page: [1504, 732],
    rows: ['HIS 10|13|15:20|16:55|Humanities 1 202|'],
    notes: ["Couldn't read everything about MATH 19A."],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a class with its meeting above the first headings',
    cells: [
      [22, 16, 'LIT 1-01'],
      [222, 16, 'TuTh 9:50AM'],
      [222, 160.7, 'Description'],
      [462, 160.7, 'Days/Times'],
      [22, 161.4, 'Class'],
      [22, 211.9, 'BIOL 20A-01'],
    ],
    width: 11.2,
    height: 23,
    page: [1172, 518],
    rows: ['BIOL 20A|||||noDays,noRoom,noTime'],
    notes: ["Couldn't read everything about LIT 1."],
  },
  {
    name: 'a day and a clock left of a course above the headings',
    cells: [
      [20, 20, 'Mon 9:00 AM'],
      [200, 20, 'LIT 1 quiz'],
      [20, 70, 'Course'],
      [200, 70, 'Days'],
      [300, 70, 'Time'],
      [500, 70, 'Location'],
      [20, 110, 'CSE 30'],
      [200, 110, 'MWF'],
      [300, 110, '9:20 AM - 10:25 AM'],
      [500, 110, 'Oakes 105'],
      [20, 150, 'HIS 10'],
      [200, 150, 'TuTh'],
      [300, 150, '1:30 PM - 3:05 PM'],
      [500, 150, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'courses and a clock with no days above the headings',
    cells: [
      [24, 23.8, 'CSE 30'],
      [240, 23.8, '9:20 AM'],
      [600, 23.8, 'HIS 10'],
      [226, 147, 'Days'],
      [26, 147.8, 'Course'],
      [696, 147.8, 'Location'],
      [26, 200.9, 'CSE 30'],
    ],
    width: 13.5,
    height: 28,
    page: [1174, 341],
    rows: ['CSE 30|||||noDays,noRoom,noTime'],
    notes: [],
  },
  {
    name: 'a course above the headings and a meeting on a line further down',
    cells: [
      [20, 20, 'CSE 101 study group'],
      [300, 110, 'Office hours: Mon 2:00 PM'],
      [20, 170, 'Course'],
      [200, 170, 'Days'],
      [300, 170, 'Time'],
      [500, 170, 'Location'],
      [20, 210, 'CSE 30'],
      [200, 210, 'MWF'],
      [300, 210, '9:20 AM - 10:25 AM'],
      [500, 210, 'Oakes 105'],
      [20, 250, 'HIS 10'],
      [200, 250, 'TuTh'],
      [300, 250, '1:30 PM - 3:05 PM'],
      [500, 250, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a sentence with a course and a day above the headings',
    cells: [
      [20, 20, 'LIT 1 is not offered on Friday'],
      [20, 70, 'Course'],
      [200, 70, 'Days'],
      [300, 70, 'Time'],
      [500, 70, 'Location'],
      [20, 110, 'CSE 30'],
      [200, 110, 'MWF'],
      [300, 110, '9:20 AM - 10:25 AM'],
      [500, 110, 'Oakes 105'],
      [20, 150, 'HIS 10'],
      [200, 150, 'TuTh'],
      [300, 150, '1:30 PM - 3:05 PM'],
      [500, 150, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'two classes above the first headings, one of them with a meeting',
    cells: [
      [22, 7.7, 'CSE 30-01'],
      [22, 88, 'LIT 1-01'],
      [222, 88, 'TuTh 9:50AM'],
      [222, 232.7, 'Description'],
      [462, 232.7, 'Days/Times'],
      [22, 233.4, 'Class'],
      [22, 283.9, 'BIOL 20A-01'],
    ],
    width: 11.1,
    height: 23,
    page: [1172, 590],
    rows: ['BIOL 20A|||||noDays,noRoom,noTime'],
    notes: ["Couldn't read everything about CSE 30, LIT 1."],
  },
  {
    name: 'a class above the headings with a wide gap in its code',
    cells: [
      [20, 20, 'LIT'],
      [58, 20, '1-01'],
      [160, 20, 'TuTh 9:50AM'],
      [160, 46, '- 11:25AM'],
      [340, 20, 'Humanities 1 202'],
      [20, 100, 'Class'],
      [160, 100, 'Description'],
      [340, 100, 'Days/Times'],
      [580, 100, 'Room'],
      [20, 140, 'HIS 10-01'],
      [160, 140, 'World History'],
      [340, 140, 'MoWe 1:20PM - 2:55PM'],
      [580, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [900, 300],
    rows: ['HIS 10|02|13:20|14:55|ISB 221|'],
    notes: ["Couldn't read everything about LIT 1."],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'the word LAB in capitals on the line of a meeting, below a class',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [200, 60, 'MWF'],
      [300, 60, '9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [20, 100, 'CHEM 1A'],
      [20, 156, 'LAB'],
      [200, 156, 'TuTh'],
      [300, 156, '1:30 PM - 3:05 PM'],
      [500, 156, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'CHEM 1A|||||noDays,noRoom,noTime', '|13|13:30|15:05|ISB 221|noCourse'],
    notes: [],
  },
  {
    name: 'the time of a class far below its code, on the last line of its name',
    cells: [
      [33.7, 26.3, 'Course'],
      [259.7, 26.3, 'Section'],
      [365.7, 26.3, 'Days'],
      [33.7, 107.9, 'ECON 1: Introductory'],
      [365.7, 135.1, 'MWF'],
      [491.7, 135.1, '10:40 AM - 11:45 AM'],
      [33.7, 162.3, 'WRIT 2: Rhetoric and'],
      [365.7, 189.5, 'TuTh'],
      [491.7, 189.5, '5:20 PM - 6:55 PM'],
      [717.7, 189.5, 'Oakes 105'],
      [33.7, 216.7, 'MATH 19A: Calculus for'],
      [33.7, 271.1, 'and Mathematics'],
      [365.7, 271.1, 'TuTh'],
      [491.7, 271.1, '11:40 AM - 1:15 PM'],
    ],
    width: 9.7,
    height: 15,
    page: [951, 404],
    rows: ['ECON 1|024|10:40|11:45||noRoom', 'WRIT 2|13|17:20|18:55|Oakes 105|', 'MATH 19A|13|11:40|13:15||noRoom'],
    notes: [],
  },
  {
    name: 'a line with a word and days below a class that has its meeting',
    cells: [
      [40.2, 32.6, 'Course'],
      [213, 32.6, 'Days'],
      [385.8, 32.6, 'Time'],
      [558.6, 32.6, 'Location'],
      [40.2, 311.4, 'HAVC 10'],
      [213, 311.4, 'F'],
      [385.8, 311.4, '8:00 AM - 9:05'],
      [558.6, 311.4, 'Porter Acad 144'],
      [40.2, 388.6, 'Work'],
      [213, 388.6, 'MWF'],
    ],
    width: 11,
    height: 22,
    page: [765, 500],
    rows: ['HAVC 10|4|08:00|09:05|Porter Acad 144|'],
    notes: ['Couldn\'t read a row starting "Work MWF".'],
  },
  {
    name: 'long course names on two and three lines, with the time on the last line',
    cells: [
      [20, 20, 'Course'],
      [260, 20, 'Days'],
      [340, 20, 'Time'],
      [540, 20, 'Location'],
      [20, 48, 'CSE 30 Programming'],
      [20, 76, 'Abstractions: Python'],
      [260, 76, 'MWF'],
      [340, 76, '9:20 AM - 10:25 AM'],
      [540, 76, 'ISB 221'],
      [20, 104, 'MATH 19A Calculus for'],
      [20, 132, 'Science, Engineering,'],
      [20, 160, 'and Mathematics'],
      [260, 160, 'TuTh'],
      [340, 160, '11:40 AM - 1:15 PM'],
      [540, 160, 'Kresge Acad 3201'],
      [20, 188, 'LIT 1 Literary'],
      [20, 216, 'Interpretation'],
      [260, 216, 'MW'],
      [340, 216, '3:20 PM - 4:55 PM'],
      [540, 216, 'Soc Sci 1 110'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|', 'MATH 19A|13|11:40|13:15|Kresge Acad 3201|', 'LIT 1|02|15:20|16:55|Soc Sci 1 110|'],
    notes: [],
  },
  {
    name: 'a line of office hours with a clock below a class with no meeting',
    cells: [
      [20, 20, 'Course'],
      [200, 20, 'Days'],
      [300, 20, 'Time'],
      [500, 20, 'Location'],
      [20, 60, 'CSE 30'],
      [200, 60, 'MWF'],
      [300, 60, '9:20 AM - 10:25 AM'],
      [500, 60, 'Oakes 105'],
      [20, 100, 'HIS 10'],
      [20, 156, 'Office hours: Mon 2:00 PM - 3:00 PM'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|||||noDays,noRoom,noTime', '|0|14:00|15:00||noCourse,noRoom'],
    notes: [],
  },
  {
    name: 'a word below another heading on the line of a meeting, below a class',
    cells: [
      [20, 20, 'Course'],
      [140, 20, 'Grading'],
      [240, 20, 'Days & Times'],
      [440, 20, 'Room'],
      [20, 60, 'HAVC 10'],
      [140, 60, 'Letter'],
      [240, 60, 'N/A'],
      [440, 60, 'TBA'],
      [20, 88, 'ECON'],
      [20, 116, '113'],
      [140, 116, 'Letter'],
      [240, 116, 'M 8:00AM-9:00AM'],
      [440, 116, 'Cowell 131'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['HAVC 10||||TBA|noDays,noTime', '|0|08:00|09:00|Cowell 131|noCourse'],
    notes: [],
  },
  {
    name: 'a class with no meeting above a class with its meeting on its own line',
    cells: [
      [136, 20, 'Course'],
      [344, 20, 'Days'],
      [494, 20, 'Time'],
      [668, 20, 'Location'],
      [80, 60, 'CSE 30 - Programming'],
      [348, 60, 'MWF'],
      [438, 60, '9:20 AM - 10:25 AM'],
      [664, 60, 'Oakes 105'],
      [72, 100, 'HIS 10 - World History'],
      [88, 140, 'LIT 1 - Literature'],
      [344, 140, 'TuTh'],
      [442, 140, '1:30 PM - 3:05 PM'],
      [672, 140, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [2048, 1400],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|||||noDays,noRoom,noTime', 'LIT 1|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a name on three lines above a name on two lines, each with the time on its last line',
    cells: [
      [20, 20, 'Course'],
      [260, 20, 'Days'],
      [340, 20, 'Time'],
      [540, 20, 'Location'],
      [20, 43, 'CSE 30 Programming'],
      [20, 61, 'Abstractions: Python'],
      [20, 79, 'for Engineers'],
      [260, 79, 'MWF'],
      [340, 79, '9:20 AM - 10:25 AM'],
      [540, 79, 'ISB 221'],
      [20, 102, 'MATH 19A Calculus for'],
      [20, 120, 'Science, Engineering,'],
      [260, 120, 'TuTh'],
      [340, 120, '11:40 AM - 1:15 PM'],
      [540, 120, 'Kresge Acad 3201'],
    ],
    width: 8,
    height: 20,
    page: [900, 163],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|', 'MATH 19A|13|11:40|13:15|Kresge Acad 3201|'],
    notes: [],
  },
  {
    name: 'a time alone on a line between two classes',
    cells: [
      [92.8, 33, 'Class'],
      [270.8, 33, 'Email'],
      [451, 33, 'Days'],
      [792, 33, 'Location'],
      [87.2, 81, 'HIS 10'],
      [83.3, 143, 'CSE 30'],
      [216.1, 143, 'sslug@ucsc.edu'],
      [449.9, 143, 'MWF'],
      [580.6, 129, '9:20 AM - 10:25'],
      [794.2, 143, 'ISB 221'],
    ],
    width: 10.9,
    height: 22,
    page: [954, 391],
    rows: ['HIS 10|||||noDays,noRoom,noTime', 'CSE 30|024|09:20|10:25|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a list of courses left of a table with one class',
    cells: [
      [276, 60, 'Course Name'],
      [424, 60, 'Days'],
      [794, 60, 'Room'],
      [288, 132, 'MATH 19A'],
      [424, 132, 'TuTh'],
      [528, 132, '11:40 AM - 1:15 PM'],
      [746, 132, 'Kresge Acad 3201'],
      [16, 90, 'CSE 30'],
      [16, 138, 'WRIT 2'],
    ],
    width: 8,
    height: 18,
    page: [934, 246],
    rows: ['MATH 19A|13|11:40|13:15|Kresge Acad 3201|'],
    notes: [],
  },
  {
    name: 'a course left of a table whose lines with a time start with a course',
    cells: [
      [280, 60, 'Class'],
      [424, 60, 'Days'],
      [584, 60, 'Time'],
      [778, 60, 'Location'],
      [220, 96, 'MATH 19A'],
      [500, 96, '11:40 AM - 1:15 PM'],
      [220, 132, 'CSE 30'],
      [400, 132, 'MWF'],
      [500, 132, '9:20 AM - 10:25 AM'],
      [720, 132, 'Oakes 105'],
      [16, 92, 'MATH 19A'],
    ],
    width: 8,
    height: 18,
    page: [908, 298],
    rows: ['MATH 19A||11:40|13:15||noDays,noRoom', 'CSE 30|024|09:20|10:25|Oakes 105|'],
    notes: [],
  },
  {
    name: 'a course left of a table with a second meeting of a class',
    cells: [
      [280, 60, 'Class'],
      [424, 60, 'Days'],
      [584, 60, 'Time'],
      [778, 60, 'Location'],
      [220, 96, 'MATH 19A'],
      [500, 96, '11:40 AM - 1:15 PM'],
      [220, 132, 'CSE 30'],
      [400, 132, 'MWF'],
      [500, 132, '9:20 AM - 10:25 AM'],
      [720, 132, 'Oakes 105'],
      [500, 168, '5:20 PM - 6:55 PM'],
      [720, 168, 'ISB 221'],
      [16, 92, 'MATH 19A'],
    ],
    width: 8,
    height: 18,
    page: [908, 298],
    rows: ['MATH 19A||11:40|13:15||noDays,noRoom', 'CSE 30|024|09:20|10:25|Oakes 105|', 'CSE 30||17:20|18:55|ISB 221|guessedCourse,noDays'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a block with a course right of a strip of hours',
    cells: [
      [32.7, 209, '8 AM'],
      [32.7, 257, '9 AM'],
      [27.1, 305, '10 AM'],
      [71, 217, 'MUSC 80'],
      [71, 232, '8 – 11am'],
      [71, 247, 'Merrill Acad 102'],
    ],
    width: 6.1,
    height: 11,
    page: [475, 855],
    rows: ['MUSC 80||08:00|11:00|Merrill Acad 102|noDays'],
    notes: [],
  },
  {
    name: 'a planner whose first day has times on two lines, which look like a strip of hours',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'ART 20'],
      [40, 86, '8:30 AM -'],
      [40, 112, '12:00 PM'],
      [40, 138, 'Oakes 105'],
      [40, 180, 'CHEM 1M'],
      [40, 206, '1:00 PM -'],
      [40, 232, '4:00 PM'],
      [40, 258, 'ISB 221'],
      [40, 300, 'HIS 10'],
      [40, 326, '6:00 PM -'],
      [40, 352, '9:00 PM'],
      [40, 378, 'Soc Sci 1 110'],
      [320, 60, 'CSE 30'],
      [320, 86, '9:50 AM -'],
      [320, 112, '11:25 AM'],
      [320, 138, 'Oakes 105'],
      [600, 60, 'ART 20'],
      [600, 86, '8:30 AM -'],
      [600, 112, '12:00 PM'],
      [600, 138, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 420],
    rows: [
      'ART 20|02|08:30|12:00|Oakes 105|guessedDays',
      'CHEM 1M|0|13:00|16:00|ISB 221|guessedDays',
      'HIS 10|0|18:00|21:00|Soc Sci 1 110|guessedDays',
      'CSE 30|1|09:50|11:25|Oakes 105|guessedDays',
    ],
    notes: [],
  },
  {
    name: 'a title with a course high above a strip of hours',
    cells: [
      [38, 10, 'CHEM 1C HW 3'],
      [32.7, 209, '8 AM'],
      [32.7, 257, '9 AM'],
      [27.1, 305, '10 AM'],
      [71, 217, 'MUSC 80'],
      [71, 232, '8 – 11am'],
      [71, 247, 'Merrill Acad 102'],
    ],
    width: 6.1,
    height: 11,
    page: [475, 855],
    rows: ['HW 3|||||guessedCourse,noDays,noRoom,noTime', 'MUSC 80||08:00|11:00|Merrill Acad 102|noDays'],
    notes: ["Couldn't read everything about CHEM 1C."],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'names of days close together above narrow columns',
    cells: [
      [40, 20, 'Monday'],
      [110, 20, 'Tuesday'],
      [40, 50, 'CSE 30'],
      [40, 76, '9:20-10:25'],
      [40, 102, 'ISB 221'],
      [110, 50, 'HIS 10'],
      [110, 76, '1:30-3:05'],
      [110, 102, 'Oakes 105'],
      [40, 150, 'Wednesday'],
      [110, 150, 'Thursday'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20-10:25'],
      [40, 232, 'ISB 221'],
      [110, 180, 'HIS 10'],
      [110, 206, '1:30-3:05'],
      [110, 232, 'Oakes 105'],
      [40, 280, 'Friday'],
      [40, 310, 'CSE 30'],
      [40, 336, '9:20-10:25'],
      [40, 362, 'ISB 221'],
    ],
    width: 6,
    height: 20,
    page: [300, 420],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|guessedTime', 'HIS 10|13|13:30|15:05|Oakes 105|guessedTime'],
    notes: [],
  },
  {
    name: 'a note with two names of days side by side, in a block',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 50, 'CSE 30'],
      [40, 76, '9:20-10:25'],
      [40, 102, 'ISB 221'],
      [320, 50, 'HIS 10'],
      [320, 76, '1:30-3:05'],
      [320, 102, 'Oakes 105'],
      [600, 50, 'CSE 30'],
      [600, 76, '9:20-10:25'],
      [600, 102, 'ISB 221'],
      [40, 180, 'Thursday'],
      [320, 180, 'Friday'],
      [40, 210, 'HIS 10'],
      [40, 236, '1:30-3:05'],
      [40, 262, 'Oakes 105'],
      [320, 210, 'CSE 30'],
      [320, 236, '9:20-10:25'],
      [320, 262, 'ISB 221'],
      [320, 288, 'due Monday Tuesday'],
    ],
    width: 8,
    height: 20,
    page: [900, 420],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|guessedTime', 'HIS 10|13|13:30|15:05|Oakes 105|guessedTime'],
    notes: [],
  },
  {
    name: 'names of days with ordinal dates, such as Monday 4th',
    cells: [
      [40, 20, 'Monday 4th'],
      [180, 20, 'Tuesday 5th'],
      [40, 50, 'CSE 30'],
      [40, 76, '9:20-10:25'],
      [40, 102, 'ISB 221'],
      [180, 50, 'HIS 10'],
      [180, 76, '1:30-3:05'],
      [180, 102, 'Oakes 105'],
      [40, 150, 'Wednesday 6th'],
      [128, 150, 'Thursday 7th'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20-10:25'],
      [40, 232, 'ISB 221'],
      [128, 180, 'HIS 10'],
      [128, 206, '1:30-3:05'],
      [128, 232, 'Oakes 105'],
      [40, 280, 'Friday 8th'],
      [40, 310, 'CSE 30'],
      [40, 336, '9:20-10:25'],
      [40, 362, 'ISB 221'],
    ],
    width: 6,
    height: 20,
    page: [420, 420],
    rows: ['CSE 30|02|09:20|10:25|ISB 221|guessedDays,guessedTime', 'HIS 10|13|13:30|15:05|Oakes 105|guessedDays,guessedTime'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a second line of names that is only the letter F, with blocks below it in each column',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [40, 138, 'F'],
      [40, 200, 'HIS 10'],
      [40, 226, '1:30 - 3:05 PM'],
      [40, 252, 'ISB 221'],
      [320, 60, 'ART 20'],
      [320, 86, '3:20 - 4:55 PM'],
      [320, 112, 'Kresge Clrm 327'],
      [320, 200, 'CSE 30'],
      [320, 226, '9:20 - 10:25 AM'],
      [320, 252, 'Oakes 105'],
      [600, 60, 'HIS 10'],
      [600, 86, '1:30 - 3:05 PM'],
      [600, 112, 'ISB 221'],
      [600, 200, 'ART 20'],
      [600, 226, '3:20 - 4:55 PM'],
      [600, 252, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|0|09:20|10:25|Oakes 105|guessedDays', 'ART 20|1|15:20|16:55|Kresge Clrm 327|guessedDays', 'HIS 10|24|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a block that ends on the level of the names of the next days in the other columns',
    cells: [
      [20, 20, 'Monday'],
      [240, 20, 'Tuesday'],
      [460, 20, 'Wednesday'],
      [20, 60, 'CSE 30'],
      [20, 86, '9:20 - 10:25 AM'],
      [20, 112, 'Oakes 105'],
      [240, 60, 'HIS 10'],
      [240, 86, '1:30 - 3:05 PM'],
      [240, 112, 'ISB 221'],
      [460, 60, 'CSE 30'],
      [460, 86, '9:20 - 10:25 AM'],
      [460, 112, 'Oakes 105'],
      [460, 170, 'ART 20'],
      [460, 196, '3:20 - 4:55 PM'],
      [460, 226, 'Kresge Clrm 327'],
      [20, 212, 'Thursday'],
      [240, 212, 'Friday'],
      [20, 252, 'HIS 10'],
      [20, 278, '1:30 - 3:05 PM'],
      [20, 304, 'ISB 221'],
      [240, 252, 'CSE 30'],
      [240, 278, '9:20 - 10:25 AM'],
      [240, 304, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [700, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|', 'ART 20|2|15:20|16:55|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'a second line of names under the first two columns, with blocks only below them',
    cells: [
      [20, 20, 'Monday'],
      [240, 20, 'Tuesday'],
      [460, 20, 'Wednesday'],
      [20, 60, 'CSE 30'],
      [20, 86, '9:20 - 10:25 AM'],
      [20, 112, 'Oakes 105'],
      [240, 60, 'HIS 10'],
      [240, 86, '1:30 - 3:05 PM'],
      [240, 112, 'ISB 221'],
      [460, 60, 'CSE 30'],
      [460, 86, '9:20 - 10:25 AM'],
      [460, 112, 'Oakes 105'],
      [20, 212, 'Thursday'],
      [240, 212, 'Friday'],
      [20, 226, 'HIS 10'],
      [20, 252, '1:30 - 3:05 PM'],
      [20, 278, 'ISB 221'],
      [240, 226, 'CSE 30'],
      [240, 252, '9:20 - 10:25 AM'],
      [240, 278, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [700, 460],
    rows: [
      'CSE 30|02|09:20|10:25|Oakes 105|guessedDays',
      'HIS 10|1|13:30|15:05|ISB 221|guessedDays',
      '|3|13:30|15:05|ISB 221|noCourse',
      '|4|09:20|10:25|Oakes 105|noCourse',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'the instructors F. Diaz and T. Kim in the blocks of a planner',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [40, 138, 'F. Diaz'],
      [40, 200, 'HIS 10'],
      [40, 226, '1:30 - 3:05 PM'],
      [40, 252, 'ISB 221'],
      [320, 60, 'ART 20'],
      [320, 86, '3:20 - 4:55 PM'],
      [320, 112, 'Kresge Clrm 327'],
      [320, 138, 'T. Kim'],
      [320, 200, 'CSE 30'],
      [320, 226, '9:20 - 10:25 AM'],
      [320, 252, 'Oakes 105'],
      [600, 60, 'HIS 10'],
      [600, 86, '1:30 - 3:05 PM'],
      [600, 112, 'ISB 221'],
      [600, 200, 'ART 20'],
      [600, 226, '3:20 - 4:55 PM'],
      [600, 252, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|01|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|02|13:30|15:05|ISB 221|guessedDays', 'ART 20|12|15:20|16:55|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'the instructor Mo Chen in each block of a planner',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [40, 138, 'Mo Chen'],
      [40, 200, 'HIS 10'],
      [40, 226, '1:30 - 3:05 PM'],
      [40, 252, 'ISB 221'],
      [320, 60, 'ART 20'],
      [320, 86, '3:20 - 4:55 PM'],
      [320, 112, 'Kresge Clrm 327'],
      [320, 138, 'Mo Chen'],
      [320, 200, 'CSE 30'],
      [320, 226, '9:20 - 10:25 AM'],
      [320, 252, 'Oakes 105'],
      [600, 60, 'HIS 10'],
      [600, 86, '1:30 - 3:05 PM'],
      [600, 112, 'ISB 221'],
      [600, 138, 'Mo Chen'],
      [600, 200, 'ART 20'],
      [600, 226, '3:20 - 4:55 PM'],
      [600, 252, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|01|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|02|13:30|15:05|ISB 221|guessedDays', 'ART 20|12|15:20|16:55|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'a short name with a remark, We - WFH, below the first names',
    cells: [
      [40, 20, 'Mo'],
      [340, 20, 'Tu'],
      [40, 50, 'CSE 30'],
      [40, 76, '9:20 - 10:25 AM'],
      [40, 102, 'Oakes 105'],
      [340, 50, 'HIS 10'],
      [340, 76, '1:30 - 3:05 PM'],
      [340, 102, 'ISB 221'],
      [40, 150, 'We - WFH'],
      [340, 180, 'Th'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20 - 10:25 AM'],
      [40, 232, 'Oakes 105'],
      [340, 210, 'HIS 10'],
      [340, 236, '1:30 - 3:05 PM'],
      [340, 262, 'ISB 221'],
      [40, 280, 'Fr'],
      [40, 310, 'CSE 30'],
      [40, 336, '9:20 - 10:25 AM'],
      [40, 362, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [700, 600],
    rows: ['CSE 30|04|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|1|13:30|15:05|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'names of days with two capital letters, such as MO and TU',
    cells: [
      [40, 20, 'MO'],
      [40, 50, 'CSE 30'],
      [40, 76, '9:20-10:25'],
      [40, 102, 'ISB 221'],
      [40, 150, 'WE'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20-10:25'],
      [40, 232, 'ISB 221'],
      [40, 280, 'FR'],
      [40, 310, 'CSE 30'],
      [40, 336, '9:20-10:25'],
      [40, 362, 'ISB 221'],
      [340, 20, 'TU'],
      [340, 50, 'ART 20'],
      [340, 76, '8:00-11:00'],
      [340, 102, 'Kresge 327'],
      [340, 128, 'HIS 10'],
      [340, 154, '1:30-3:05'],
      [340, 180, 'Oakes 105'],
      [340, 228, 'TH'],
      [340, 258, 'HIS 10'],
      [340, 284, '1:30-3:05'],
      [340, 310, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [700, 600],
    rows: [
      'CSE 30|0|09:20|10:25|ISB 221|guessedDays,guessedTime',
      'ART 20|1|08:00|11:00|Kresge 327|guessedDays,guessedTime',
      'HIS 10|1|13:30|15:05|Oakes 105|guessedDays,guessedTime',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a course code on two lines of a narrow block, beside another block',
    cells: [
      [40, 20, 'Mon'],
      [200, 20, 'Tue'],
      [360, 20, 'Wed'],
      [520, 20, 'Thu'],
      [680, 20, 'Fri'],
      [40, 60, 'MATH 19A'],
      [40, 86, '9:20-10:25'],
      [40, 112, 'ISB 221'],
      [360, 60, 'MATH 19A'],
      [360, 86, '9:20-10:25'],
      [360, 112, 'ISB 221'],
      [680, 60, 'MATH'],
      [680, 86, '19A'],
      [760, 60, 'ART 20'],
      [760, 86, '9:20-10:25'],
      [200, 60, 'HIS 10'],
      [200, 86, '8:00-9:35'],
      [200, 112, 'Oakes 105'],
      [520, 60, 'HIS 10'],
      [520, 86, '8:00-9:35'],
      [520, 112, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['MATH 19A|02|09:20|10:25|ISB 221|guessedDays,guessedTime', 'HIS 10|13|08:00|09:35|Oakes 105|guessedTime', 'MATH 19A|4||||noRoom,noTime'],
    notes: ["Couldn't read everything about ART 20."],
  },
  {
    name: 'LEC above 01 and ISB above 221 in the blocks of a week',
    cells: [
      [40, 20, 'Mon'],
      [200, 20, 'Tue'],
      [360, 20, 'Wed'],
      [520, 20, 'Thu'],
      [680, 20, 'Fri'],
      [40, 60, 'CSE 30'],
      [40, 86, 'LEC'],
      [40, 112, '01'],
      [40, 138, '9:20-10:25'],
      [40, 164, 'ISB'],
      [40, 190, '221'],
      [360, 60, 'CSE 30'],
      [360, 86, 'LEC'],
      [360, 112, '01'],
      [360, 138, '9:20-10:25'],
      [360, 164, 'ISB'],
      [360, 190, '221'],
      [680, 60, 'CSE 30'],
      [680, 86, 'LEC'],
      [680, 112, '01'],
      [680, 138, '9:20-10:25'],
      [680, 164, 'ISB'],
      [680, 190, '221'],
      [200, 60, 'HIS 10'],
      [200, 86, '8:00-9:35'],
      [200, 112, 'Oakes 105'],
      [520, 60, 'HIS 10'],
      [520, 86, '8:00-9:35'],
      [520, 112, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|ISB 221|guessedTime', 'HIS 10|13|08:00|09:35|Oakes 105|guessedTime'],
    notes: [],
  },
  {
    name: 'CSE above 30-01 in a narrow block',
    cells: [
      [40, 20, 'Mon'],
      [200, 20, 'Tue'],
      [360, 20, 'Wed'],
      [520, 20, 'Thu'],
      [680, 20, 'Fri'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [360, 60, 'CSE 30'],
      [360, 86, '9:20 - 10:25 AM'],
      [360, 112, 'Oakes 105'],
      [680, 60, 'CSE'],
      [680, 86, '30-01'],
      [680, 112, '9:20 -'],
      [680, 138, '10:25'],
      [680, 164, 'AM'],
      [760, 47, 'ART 20'],
      [760, 73, '9:00 -'],
      [760, 99, '11:00'],
      [760, 125, 'AM'],
      [200, 60, 'HIS 10'],
      [200, 86, '1:30 - 3:05 PM'],
      [200, 112, 'ISB 221'],
      [520, 60, 'HIS 10'],
      [520, 86, '1:30 - 3:05 PM'],
      [520, 112, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: [
      'CSE 30|02|09:20|10:25|Oakes 105|guessedDays',
      'HIS 10|13|13:30|15:05|ISB 221|',
      'ART 20|4|09:00|11:00||guessedTime,noRoom',
      '|4|09:20|10:25||guessedTime,noCourse,noRoom',
    ],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'Friday quiz twice on a line with no plain name',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [40, 138, 'Friday quiz'],
      [320, 60, 'HIS 10'],
      [320, 86, '1:30 - 3:05 PM'],
      [320, 112, 'ISB 221'],
      [600, 60, 'CSE 30'],
      [600, 86, '9:20 - 10:25 AM'],
      [600, 112, 'Oakes 105'],
      [600, 138, 'Friday quiz'],
      [40, 200, 'ART 20'],
      [40, 226, '3:20 - 4:55 PM'],
      [40, 252, 'Kresge Clrm 327'],
      [320, 200, 'ART 20'],
      [320, 226, '3:20 - 4:55 PM'],
      [320, 252, 'Kresge Clrm 327'],
      [600, 200, 'HIS 10'],
      [600, 226, '1:30 - 3:05 PM'],
      [600, 252, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|02|09:20|10:25|Oakes 105|guessedDays', 'ART 20|1|15:20|16:55|Kresge Clrm 327|guessedDays', 'HIS 10|1|13:30|15:05|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'the note We need milk beside the names of days',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [320, 60, 'HIS 10'],
      [320, 86, '1:30 - 3:05 PM'],
      [320, 112, 'ISB 221'],
      [600, 60, 'CSE 30'],
      [600, 86, '9:20 - 10:25 AM'],
      [600, 112, 'Oakes 105'],
      [40, 200, 'Thursday'],
      [320, 200, 'Friday'],
      [600, 200, 'We need milk'],
      [40, 240, 'HIS 10'],
      [40, 266, '1:30 - 3:05 PM'],
      [40, 292, 'ISB 221'],
      [320, 240, 'CSE 30'],
      [320, 266, '9:20 - 10:25 AM'],
      [320, 292, 'Oakes 105'],
      [600, 240, 'eggs'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a name with a remark, Tuesday - Holiday, between plain names',
    cells: [
      [40, 20, 'Monday'],
      [320, 20, 'Tuesday - Holiday'],
      [600, 20, 'Wednesday'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [320, 60, 'HIS 10'],
      [320, 86, '1:30 - 3:05 PM'],
      [320, 112, 'ISB 221'],
      [600, 60, 'CSE 30'],
      [600, 86, '9:20 - 10:25 AM'],
      [600, 112, 'Oakes 105'],
      [40, 200, 'Thursday'],
      [320, 200, 'Friday'],
      [40, 240, 'HIS 10'],
      [40, 266, '1:30 - 3:05 PM'],
      [40, 292, 'ISB 221'],
      [320, 240, 'CSE 30'],
      [320, 266, '9:20 - 10:25 AM'],
      [320, 292, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a short name with a remark, We - WFH, beside short names',
    cells: [
      [40, 20, 'Mo'],
      [320, 20, 'Tu'],
      [600, 20, 'We - WFH'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [320, 60, 'HIS 10'],
      [320, 86, '1:30 - 3:05 PM'],
      [320, 112, 'ISB 221'],
      [600, 60, 'CSE 30'],
      [600, 86, '9:20 - 10:25 AM'],
      [600, 112, 'Oakes 105'],
      [40, 200, 'Th'],
      [320, 200, 'Fr'],
      [40, 240, 'HIS 10'],
      [40, 266, '1:30 - 3:05 PM'],
      [40, 292, 'ISB 221'],
      [320, 240, 'CSE 30'],
      [320, 266, '9:20 - 10:25 AM'],
      [320, 292, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'the course AM 10 in a week with times that end in AM',
    cells: [
      [68, 20, 'Mon'],
      [228, 20, 'Tue'],
      [388, 20, 'Wed'],
      [548, 20, 'Thu'],
      [708, 20, 'Fri'],
      [56, 60, 'CSE 30'],
      [52, 86, '9:20 AM'],
      [40, 112, '- 10:25 AM'],
      [44, 138, 'Oakes 105'],
      [376, 60, 'CSE 30'],
      [372, 86, '9:20 AM'],
      [360, 112, '- 10:25 AM'],
      [364, 138, 'Oakes 105'],
      [696, 60, 'CSE 30'],
      [692, 86, '9:20 AM'],
      [680, 112, '- 10:25 AM'],
      [684, 138, 'Oakes 105'],
      [220, 60, 'AM 10'],
      [212, 86, '1:30 PM'],
      [204, 112, '- 3:05 PM'],
      [212, 138, 'ISB 221'],
      [540, 60, 'AM 10'],
      [532, 86, '1:30 PM'],
      [524, 112, '- 3:05 PM'],
      [532, 138, 'ISB 221'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'AM 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'two narrow blocks in the column of Friday that both give a row',
    cells: [
      [40, 20, 'Mon'],
      [200, 20, 'Tue'],
      [360, 20, 'Wed'],
      [520, 20, 'Thu'],
      [680, 20, 'Fri'],
      [40, 60, 'CSE 30'],
      [40, 86, '9:20 - 10:25 AM'],
      [40, 112, 'Oakes 105'],
      [360, 60, 'CSE 30'],
      [360, 86, '9:20 - 10:25 AM'],
      [360, 112, 'Oakes 105'],
      [200, 60, 'HIS 10'],
      [200, 86, '1:30 - 3:05 PM'],
      [200, 112, 'ISB 221'],
      [520, 60, 'HIS 10'],
      [520, 86, '1:30 - 3:05 PM'],
      [520, 112, 'ISB 221'],
      [680, 60, 'CSE 30-01'],
      [680, 86, '9:20 -'],
      [680, 112, '10:25 AM'],
      [764, 73, 'ART 20'],
      [764, 99, '9:00 -'],
      [764, 125, '11:00 AM'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: [
      'CSE 30|02|09:20|10:25|Oakes 105|guessedDays',
      'HIS 10|13|13:30|15:05|ISB 221|',
      'CSE 30|4|09:20|10:25||guessedDays,noRoom',
      'ART 20|4|09:00|11:00||noRoom',
    ],
    notes: [],
  },
  {
    name: 'a course code on two lines of a narrow column, beside full blocks',
    cells: [
      [309.4, 82, 'Tue 5'],
      [487.2, 82, 'Wed 6'],
      [853, 82, 'Fri 8'],
      [64, 383, 'MATH'],
      [64, 399.3, '19A-01'],
      [150, 379.3, '10:20 –'],
      [244, 383, 'MATH 19A-01'],
      [244, 399.3, '10:40 – 11:45am'],
      [244, 415.5, 'Cowell Acad 113'],
      [424, 383, 'MATH 19A-01'],
      [424, 399.3, '10:40 – 11:45am'],
      [424, 415.5, 'Cowell Acad 113'],
      [784, 383, 'MATH 19A-01'],
      [784, 399.3, '10:40 – 11:45am'],
      [784, 415.5, 'Cowell Acad 113'],
    ],
    width: 6.8,
    height: 14,
    page: [941, 945],
    rows: ['MATH 19A|124|10:40|11:45|Cowell Acad 113|guessedDays', 'MATH 10||10:40|11:45||noDays,noRoom,unsureText'],
    notes: [],
  },
  {
    name: 'a class that gives no row in the column of a second day',
    cells: [
      [249.4, 82, 'Tue 5'],
      [673, 82, 'Fri 8'],
      [204, 601.3, 'ART 20-01'],
      [204, 615.1, '1:20 PM - 4:50 PM'],
      [204, 628.8, 'Humanities Lecture 206'],
      [550, 601.3, 'ART 20-01'],
      [484, 601.3, 'WRIT 2-01'],
    ],
    width: 6,
    height: 12,
    page: [759, 920],
    rows: ['ART 20|1|13:20|16:50|Humanities Lecture 206|guessedDays', 'WRIT 2|3||||noRoom,noTime,unsureText'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a caption with a course above the names of the days',
    cells: [
      [40, 20, 'CSE 30 study plan'],
      [40, 80, 'Monday'],
      [320, 80, 'Tuesday'],
      [600, 80, 'Wednesday'],
      [40, 120, 'CSE 30'],
      [40, 146, '9:20 - 10:25 AM'],
      [40, 172, 'Oakes 105'],
      [320, 120, 'HIS 10'],
      [320, 146, '1:30 - 3:05 PM'],
      [320, 172, 'ISB 221'],
      [600, 120, 'CSE 30'],
      [600, 146, '9:20 - 10:25 AM'],
      [600, 172, 'Oakes 105'],
      [40, 240, 'Thursday'],
      [320, 240, 'Friday'],
      [40, 280, 'HIS 10'],
      [40, 306, '1:30 - 3:05 PM'],
      [40, 332, 'ISB 221'],
      [320, 280, 'CSE 30'],
      [320, 306, '9:20 - 10:25 AM'],
      [320, 332, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [900, 460],
    rows: ['CSE 30|024|09:20|10:25|Oakes 105|', 'HIS 10|13|13:30|15:05|ISB 221|'],
    notes: [],
  },
  {
    name: 'a planner cut below its first names, with one class above the next names',
    cells: [
      [10, 65.5, 'CRWN 1'],
      [10, 83.7, '1:20 – 4:50 PM'],
      [10, 101.9, 'Porter Acad 144'],
      [10, 231.1, 'Wednesday'],
      [10, 334.7, 'CRWN 1'],
      [10, 352.9, '1:20 – 4:50 PM'],
      [10, 371.1, 'Porter Acad 144'],
      [220, 231.1, 'Thursday'],
      [10, 427.4, 'Friday'],
    ],
    width: 6.6,
    height: 14,
    page: [385, 568],
    rows: ['CRWN 1|2|13:20|16:50|Porter Acad 144|guessedDays'],
    notes: [],
  },
  {
    name: 'times and rooms with no course above the first line of names',
    cells: [
      [40, 20, '9:20 - 10:25 AM'],
      [40, 46, 'Oakes 105'],
      [360, 20, '1:30 - 3:05 PM'],
      [360, 46, 'ISB 221'],
      [40, 140, 'Wednesday'],
      [360, 140, 'Thursday'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20 - 10:25 AM'],
      [40, 232, 'Oakes 105'],
      [360, 180, 'HIS 10'],
      [360, 206, '1:30 - 3:05 PM'],
      [360, 232, 'ISB 221'],
      [40, 300, 'Friday'],
      [40, 340, 'ART 20'],
      [40, 366, '3:20 - 4:55 PM'],
      [40, 392, 'Kresge Clrm 327'],
    ],
    width: 8,
    height: 20,
    page: [700, 600],
    rows: ['CSE 30|2|09:20|10:25|Oakes 105|guessedDays', 'HIS 10|3|13:30|15:05|ISB 221|guessedDays', 'ART 20|4|15:20|16:55|Kresge Clrm 327|guessedDays'],
    notes: [],
  },
  {
    name: 'two classes above the first line of names of a cut planner',
    cells: [
      [40, 20, 'CSE 30'],
      [40, 46, '9:20 - 10:25 AM'],
      [40, 72, 'Oakes 105'],
      [360, 20, 'ART 20'],
      [360, 46, '3:20 - 4:55 PM'],
      [360, 72, 'Kresge Clrm 327'],
      [40, 140, 'Wednesday'],
      [360, 140, 'Thursday'],
      [40, 180, 'CSE 30'],
      [40, 206, '9:20 - 10:25 AM'],
      [40, 232, 'Oakes 105'],
      [360, 180, 'HIS 10'],
      [360, 206, '1:30 - 3:05 PM'],
      [360, 232, 'ISB 221'],
      [40, 300, 'Friday'],
      [40, 340, 'CSE 30'],
      [40, 366, '9:20 - 10:25 AM'],
      [40, 392, 'Oakes 105'],
    ],
    width: 8,
    height: 20,
    page: [700, 600],
    rows: ['CSE 30|24|09:20|10:25|Oakes 105|guessedDays', 'ART 20||15:20|16:55|Kresge Clrm 327|noDays,unsureText', 'HIS 10|3|13:30|15:05|ISB 221|guessedDays'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'an all-day entry with the name of a class',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Friday'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [145, 132, '8:00AM - 9:05AM'],
      [151, 148, 'Soc Sci 2 075'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [305, 132, '8:00AM - 9:05AM'],
      [311, 148, 'Soc Sci 2 075'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [465, 132, '8:00AM - 9:05AM'],
      [471, 148, 'Soc Sci 2 075'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [625, 132, '8:00AM - 9:05AM'],
      [631, 148, 'Soc Sci 2 075'],
      [797, 100, 'SPAN 1 - 01'],
      [809, 116, 'Lecture'],
      [785, 132, '8:00AM - 9:05AM'],
      [791, 148, 'Soc Sci 2 075'],
      [157, 180, 'CSE 30 - 01'],
      [169, 196, 'Lecture'],
      [142, 212, '9:20AM - 10:25AM'],
      [133, 228, 'Thimann Lecture 003'],
      [477, 180, 'CSE 30 - 01'],
      [489, 196, 'Lecture'],
      [462, 212, '9:20AM - 10:25AM'],
      [453, 228, 'Thimann Lecture 003'],
      [797, 180, 'CSE 30 - 01'],
      [809, 196, 'Lecture'],
      [782, 212, '9:20AM - 10:25AM'],
      [773, 228, 'Thimann Lecture 003'],
      [317, 260, 'WRIT 2 - 01'],
      [329, 276, 'Lecture'],
      [305, 292, '1:30PM - 3:05PM'],
      [305, 308, 'Cowell Acad 113'],
      [637, 260, 'WRIT 2 - 01'],
      [649, 276, 'Lecture'],
      [625, 292, '1:30PM - 3:05PM'],
      [625, 308, 'Cowell Acad 113'],
      [276, 66, 'CSE 30 HW due'],
    ],
    width: 6,
    height: 12,
    page: [910, 360],
    rows: [
      'SPAN 1|01234|08:00|09:05|Soc Sci 2 075|',
      'CSE 30|024|09:20|10:25|Thimann Lecture 003|',
      'CSE 30|1||||noRoom,noTime',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|',
    ],
    notes: [],
  },
  {
    name: 'a week cut between two classes side by side on Friday',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Fri'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [166, 132, '8-9:05am'],
      [163, 148, 'Oakes 105'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [326, 132, '8-9:05am'],
      [323, 148, 'Oakes 105'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [486, 132, '8-9:05am'],
      [483, 148, 'Oakes 105'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [646, 132, '8-9:05am'],
      [643, 148, 'Oakes 105'],
      [317, 180, 'HIS 10 - 01'],
      [329, 196, 'Lecture'],
      [314, 212, '9:50-11:25am'],
      [329, 228, 'ISB 221'],
      [637, 180, 'HIS 10 - 01'],
      [649, 196, 'Lecture'],
      [634, 212, '9:50-11:25am'],
      [649, 228, 'ISB 221'],
      [756, 100, 'BME 160'],
      [756, 116, '8-9:05am'],
      [756, 132, 'ISB 221'],
    ],
    width: 6,
    height: 12,
    page: [832, 360],
    rows: ['SPAN 1|0123|08:00|09:05|Oakes 105|guessedDays', 'HIS 10|13|09:50|11:25|ISB 221|guessedDays', 'BME 160|4|08:00|09:05|ISB 221|guessedDays'],
    notes: [],
  },
  {
    name: 'a week cut inside the column of Friday',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Frid'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [145, 132, '8:00AM - 9:05AM'],
      [151, 148, 'Soc Sci 2 075'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [305, 132, '8:00AM - 9:05AM'],
      [311, 148, 'Soc Sci 2 075'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [465, 132, '8:00AM - 9:05AM'],
      [471, 148, 'Soc Sci 2 075'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [625, 132, '8:00AM - 9:05AM'],
      [631, 148, 'Soc Sci 2 075'],
      [797, 100, 'SPAN 1'],
      [809, 116, 'Lect'],
      [785, 132, '8:00AM -'],
      [791, 148, 'Soc Sci'],
      [157, 180, 'CSE 30 - 01'],
      [169, 196, 'Lecture'],
      [142, 212, '9:20AM - 10:25AM'],
      [133, 228, 'Thimann Lecture 003'],
      [477, 180, 'CSE 30 - 01'],
      [489, 196, 'Lecture'],
      [462, 212, '9:20AM - 10:25AM'],
      [453, 228, 'Thimann Lecture 003'],
      [797, 180, 'CSE 30'],
      [809, 196, 'Lect'],
      [782, 212, '9:20AM -'],
      [773, 228, 'Thimann Le'],
      [317, 260, 'WRIT 2 - 01'],
      [329, 276, 'Lecture'],
      [305, 292, '1:30PM - 3:05PM'],
      [305, 308, 'Cowell Acad 113'],
      [637, 260, 'WRIT 2 - 01'],
      [649, 276, 'Lecture'],
      [625, 292, '1:30PM - 3:05PM'],
      [625, 308, 'Cowell Acad 113'],
    ],
    width: 6,
    height: 12,
    page: [838, 360],
    rows: [
      'SPAN 1|0123|08:00|09:05|Soc Sci 2 075|guessedDays',
      'CSE 30|02|09:20|10:25|Thimann Lecture 003|guessedDays',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|guessedDays',
      'SPAN 1|4||||guessedDays,noRoom,noTime,unsureText',
      'CSE 30|4||||guessedDays,noRoom,noTime,unsureText',
    ],
    notes: [],
  },
  {
    name: 'a week cut inside the column of Monday',
    cells: [
      [111, 40, 'Tuesday'],
      [265, 40, 'Wednesday'],
      [428, 40, 'Thursday'],
      [594, 40, 'Friday'],
      [5, 132, 'AM'],
      [5, 148, '5'],
      [99, 100, 'SPAN 1 - 01'],
      [111, 116, 'Lecture'],
      [87, 132, '8:00AM - 9:05AM'],
      [93, 148, 'Soc Sci 2 075'],
      [259, 100, 'SPAN 1 - 01'],
      [271, 116, 'Lecture'],
      [247, 132, '8:00AM - 9:05AM'],
      [253, 148, 'Soc Sci 2 075'],
      [419, 100, 'SPAN 1 - 01'],
      [431, 116, 'Lecture'],
      [407, 132, '8:00AM - 9:05AM'],
      [413, 148, 'Soc Sci 2 075'],
      [579, 100, 'SPAN 1 - 01'],
      [591, 116, 'Lecture'],
      [567, 132, '8:00AM - 9:05AM'],
      [573, 148, 'Soc Sci 2 075'],
      [2, 212, '5AM'],
      [11, 228, '003'],
      [259, 180, 'CSE 30 - 01'],
      [271, 196, 'Lecture'],
      [244, 212, '9:20AM - 10:25AM'],
      [235, 228, 'Thimann Lecture 003'],
      [579, 180, 'CSE 30 - 01'],
      [591, 196, 'Lecture'],
      [564, 212, '9:20AM - 10:25AM'],
      [555, 228, 'Thimann Lecture 003'],
      [99, 260, 'WRIT 2 - 01'],
      [111, 276, 'Lecture'],
      [87, 292, '1:30PM - 3:05PM'],
      [87, 308, 'Cowell Acad 113'],
      [419, 260, 'WRIT 2 - 01'],
      [431, 276, 'Lecture'],
      [407, 292, '1:30PM - 3:05PM'],
      [407, 308, 'Cowell Acad 113'],
    ],
    width: 6,
    height: 12,
    page: [692, 360],
    rows: [
      'AM 5|0||||guessedDays,noRoom,noTime,unsureText',
      'SPAN 1|1234|08:00|09:05|Soc Sci 2 075|guessedDays',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|guessedDays',
      'CSE 30|24|09:20|10:25|Thimann Lecture 003|guessedDays',
    ],
    notes: [],
  },
  {
    name: 'a week with only the last letters of Monday',
    cells: [
      [103, 40, 'Tuesday'],
      [257, 40, 'Wednesday'],
      [420, 40, 'Thursday'],
      [586, 40, 'Friday'],
      [3, 132, 'M'],
      [91, 100, 'SPAN 1 - 01'],
      [103, 116, 'Lecture'],
      [79, 132, '8:00AM - 9:05AM'],
      [85, 148, 'Soc Sci 2 075'],
      [251, 100, 'SPAN 1 - 01'],
      [263, 116, 'Lecture'],
      [239, 132, '8:00AM - 9:05AM'],
      [245, 148, 'Soc Sci 2 075'],
      [411, 100, 'SPAN 1 - 01'],
      [423, 116, 'Lecture'],
      [399, 132, '8:00AM - 9:05AM'],
      [405, 148, 'Soc Sci 2 075'],
      [571, 100, 'SPAN 1 - 01'],
      [583, 116, 'Lecture'],
      [559, 132, '8:00AM - 9:05AM'],
      [565, 148, 'Soc Sci 2 075'],
      [0, 212, 'AM'],
      [3, 228, '003'],
      [251, 180, 'CSE 30 - 01'],
      [263, 196, 'Lecture'],
      [236, 212, '9:20AM - 10:25AM'],
      [227, 228, 'Thimann Lecture 003'],
      [571, 180, 'CSE 30 - 01'],
      [583, 196, 'Lecture'],
      [556, 212, '9:20AM - 10:25AM'],
      [547, 228, 'Thimann Lecture 003'],
      [91, 260, 'WRIT 2 - 01'],
      [103, 276, 'Lecture'],
      [79, 292, '1:30PM - 3:05PM'],
      [79, 308, 'Cowell Acad 113'],
      [411, 260, 'WRIT 2 - 01'],
      [423, 276, 'Lecture'],
      [399, 292, '1:30PM - 3:05PM'],
      [399, 308, 'Cowell Acad 113'],
    ],
    width: 6,
    height: 12,
    page: [684, 360],
    rows: [
      'AM 003|0||||guessedDays,noRoom,noTime,unsureText',
      'SPAN 1|1234|08:00|09:05|Soc Sci 2 075|guessedDays',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|guessedDays',
      'CSE 30|24|09:20|10:25|Thimann Lecture 003|guessedDays',
    ],
    notes: [],
  },
  {
    name: 'the last letter of a cut time below the names of the days',
    cells: [
      [123, 40, 'Tuesday'],
      [277, 40, 'Wednesday'],
      [440, 40, 'Thursday'],
      [606, 40, 'Friday'],
      [111, 100, 'SPAN 1 - 01'],
      [123, 116, 'Lecture'],
      [99, 132, '8:00AM - 9:05AM'],
      [105, 148, 'Soc Sci 2 075'],
      [271, 100, 'SPAN 1 - 01'],
      [283, 116, 'Lecture'],
      [259, 132, '8:00AM - 9:05AM'],
      [265, 148, 'Soc Sci 2 075'],
      [431, 100, 'SPAN 1 - 01'],
      [443, 116, 'Lecture'],
      [419, 132, '8:00AM - 9:05AM'],
      [425, 148, 'Soc Sci 2 075'],
      [591, 100, 'SPAN 1 - 01'],
      [603, 116, 'Lecture'],
      [579, 132, '8:00AM - 9:05AM'],
      [585, 148, 'Soc Sci 2 075'],
      [271, 180, 'CSE 30 - 01'],
      [283, 196, 'Lecture'],
      [256, 212, '9:20AM - 10:25AM'],
      [247, 228, 'Thimann Lecture 003'],
      [591, 180, 'CSE 30 - 01'],
      [603, 196, 'Lecture'],
      [576, 212, '9:20AM - 10:25AM'],
      [567, 228, 'Thimann Lecture 003'],
      [111, 260, 'WRIT 2 - 01'],
      [123, 276, 'Lecture'],
      [99, 292, '1:30PM - 3:05PM'],
      [99, 308, 'Cowell Acad 113'],
      [431, 260, 'WRIT 2 - 01'],
      [443, 276, 'Lecture'],
      [419, 292, '1:30PM - 3:05PM'],
      [419, 308, 'Cowell Acad 113'],
      [760, 40, 'Saturday'],
      [2, 40, 'day'],
      [2, 164, 'M'],
    ],
    width: 6,
    height: 12,
    page: [864, 360],
    rows: [
      'SPAN 1|1234|08:00|09:05|Soc Sci 2 075|guessedDays',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|guessedDays',
      'CSE 30|24|09:20|10:25|Thimann Lecture 003|guessedDays',
    ],
    notes: [],
  },
  {
    name: 'a week cut inside the column of Friday with one time that can still be read',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Friday'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [145, 132, '8:00AM - 9:05AM'],
      [151, 148, 'Soc Sci 2 075'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [305, 132, '8:00AM - 9:05AM'],
      [311, 148, 'Soc Sci 2 075'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [465, 132, '8:00AM - 9:05AM'],
      [471, 148, 'Soc Sci 2 075'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [625, 132, '8:00AM - 9:05AM'],
      [631, 148, 'Soc Sci 2 075'],
      [797, 100, 'SPAN 1 -'],
      [809, 116, 'Lecture'],
      [785, 132, '8:00AM - 9:'],
      [791, 148, 'Soc Sci 2'],
      [157, 180, 'CSE 30 - 01'],
      [169, 196, 'Lecture'],
      [142, 212, '9:20AM - 10:25AM'],
      [133, 228, 'Thimann Lecture 003'],
      [477, 180, 'CSE 30 - 01'],
      [489, 196, 'Lecture'],
      [462, 212, '9:20AM - 10:25AM'],
      [453, 228, 'Thimann Lecture 003'],
      [797, 180, 'CSE 30 -'],
      [809, 196, 'Lecture'],
      [782, 212, '9:20AM - 10:'],
      [773, 228, 'Thimann Lectu'],
      [317, 260, 'WRIT 2 - 01'],
      [329, 276, 'Lecture'],
      [305, 292, '1:30PM - 3:05PM'],
      [305, 308, 'Cowell Acad 113'],
      [637, 260, 'WRIT 2 - 01'],
      [649, 276, 'Lecture'],
      [625, 292, '1:30PM - 3:05PM'],
      [625, 308, 'Cowell Acad 113'],
    ],
    width: 6,
    height: 12,
    page: [856, 360],
    rows: [
      'SPAN 1|0123|08:00|09:05|Soc Sci 2 075|guessedDays',
      'CSE 30|02|09:20|10:25|Thimann Lecture 003|guessedDays',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|guessedDays',
      'SPAN 1|4|08:00|09:50|c Sci 2|guessedDays,unsureText',
      'CSE 30|4||||guessedDays,noRoom,noTime',
    ],
    notes: [],
  },
  {
    name: 'a whole week with a short event on Saturday',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Friday'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [145, 132, '8:00AM - 9:05AM'],
      [151, 148, 'Soc Sci 2 075'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [305, 132, '8:00AM - 9:05AM'],
      [311, 148, 'Soc Sci 2 075'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [465, 132, '8:00AM - 9:05AM'],
      [471, 148, 'Soc Sci 2 075'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [625, 132, '8:00AM - 9:05AM'],
      [631, 148, 'Soc Sci 2 075'],
      [797, 100, 'SPAN 1 - 01'],
      [809, 116, 'Lecture'],
      [785, 132, '8:00AM - 9:05AM'],
      [791, 148, 'Soc Sci 2 075'],
      [157, 180, 'CSE 30 - 01'],
      [169, 196, 'Lecture'],
      [142, 212, '9:20AM - 10:25AM'],
      [133, 228, 'Thimann Lecture 003'],
      [477, 180, 'CSE 30 - 01'],
      [489, 196, 'Lecture'],
      [462, 212, '9:20AM - 10:25AM'],
      [453, 228, 'Thimann Lecture 003'],
      [797, 180, 'CSE 30 - 01'],
      [809, 196, 'Lecture'],
      [782, 212, '9:20AM - 10:25AM'],
      [773, 228, 'Thimann Lecture 003'],
      [317, 260, 'WRIT 2 - 01'],
      [329, 276, 'Lecture'],
      [305, 292, '1:30PM - 3:05PM'],
      [305, 308, 'Cowell Acad 113'],
      [637, 260, 'WRIT 2 - 01'],
      [649, 276, 'Lecture'],
      [625, 292, '1:30PM - 3:05PM'],
      [625, 308, 'Cowell Acad 113'],
      [972, 40, 'Saturday'],
      [930, 300, 'Lunch, 3:30pm'],
    ],
    width: 6,
    height: 12,
    page: [1070, 360],
    rows: ['SPAN 1|01234|08:00|09:05|Soc Sci 2 075|', 'CSE 30|024|09:20|10:25|Thimann Lecture 003|', 'WRIT 2|13|13:30|15:05|Cowell Acad 113|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'a timetable with columns for Tuesday and Thursday only',
    cells: [
      [79, 40, 'Tuesday'],
      [279, 40, 'Thursday'],
      [82, 100, 'HIS 10'],
      [52, 116, '9:50AM - 11:25AM'],
      [79, 132, 'ISB 221'],
      [282, 100, 'HIS 10'],
      [252, 116, '9:50AM - 11:25AM'],
      [279, 132, 'ISB 221'],
    ],
    width: 6,
    height: 12,
    page: [430, 360],
    rows: ['HIS 10|13|09:50|11:25|ISB 221|'],
    notes: [],
  },
])('$name', checkPhoto);

it.each<FullPhoto>([
  {
    name: 'homework with the name of a class on another day',
    cells: [
      [172, 40, 'Monday'],
      [329, 40, 'Tuesday'],
      [483, 40, 'Wednesday'],
      [646, 40, 'Thursday'],
      [812, 40, 'Friday'],
      [32, 108, '8:00AM'],
      [32, 168, '9:00AM'],
      [29, 228, '10:00AM'],
      [157, 100, 'SPAN 1 - 01'],
      [169, 116, 'Lecture'],
      [145, 132, '8:00AM - 9:05AM'],
      [151, 148, 'Soc Sci 2 075'],
      [317, 100, 'SPAN 1 - 01'],
      [329, 116, 'Lecture'],
      [305, 132, '8:00AM - 9:05AM'],
      [311, 148, 'Soc Sci 2 075'],
      [477, 100, 'SPAN 1 - 01'],
      [489, 116, 'Lecture'],
      [465, 132, '8:00AM - 9:05AM'],
      [471, 148, 'Soc Sci 2 075'],
      [637, 100, 'SPAN 1 - 01'],
      [649, 116, 'Lecture'],
      [625, 132, '8:00AM - 9:05AM'],
      [631, 148, 'Soc Sci 2 075'],
      [797, 100, 'SPAN 1 - 01'],
      [809, 116, 'Lecture'],
      [785, 132, '8:00AM - 9:05AM'],
      [791, 148, 'Soc Sci 2 075'],
      [157, 180, 'CSE 30 - 01'],
      [169, 196, 'Lecture'],
      [142, 212, '9:20AM - 10:25AM'],
      [133, 228, 'Thimann Lecture 003'],
      [477, 180, 'CSE 30 - 01'],
      [489, 196, 'Lecture'],
      [462, 212, '9:20AM - 10:25AM'],
      [453, 228, 'Thimann Lecture 003'],
      [797, 180, 'CSE 30 - 01'],
      [809, 196, 'Lecture'],
      [782, 212, '9:20AM - 10:25AM'],
      [773, 228, 'Thimann Lecture 003'],
      [317, 260, 'WRIT 2 - 01'],
      [329, 276, 'Lecture'],
      [305, 292, '1:30PM - 3:05PM'],
      [305, 308, 'Cowell Acad 113'],
      [637, 260, 'WRIT 2 - 01'],
      [649, 276, 'Lecture'],
      [625, 292, '1:30PM - 3:05PM'],
      [625, 308, 'Cowell Acad 113'],
      [274, 330, 'CSE 30 HW due, 5pm'],
    ],
    width: 6,
    height: 12,
    page: [910, 360],
    rows: [
      'SPAN 1|01234|08:00|09:05|Soc Sci 2 075|',
      'CSE 30|024|09:20|10:25|Thimann Lecture 003|',
      'WRIT 2|13|13:30|15:05|Cowell Acad 113|',
      'CSE 30|1||||guessedDays,noRoom,noTime',
    ],
    notes: [],
  },
])('$name', checkPhoto);
