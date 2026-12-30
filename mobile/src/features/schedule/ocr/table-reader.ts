import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase } from '@/lib/dart/string';

import { courseStatus, editDistance, findCourse, findDates, findDays, findTimeRange, hasClock, isNoRoom, isSubject, possibleFriday, withFriday } from './fields';
import { cellBreak, Token, VisualLine, visualLines } from './layout';
import { ColumnKind, RawRow } from './raw-row';

type Column = { askDays?: boolean; askTime?: boolean; readonly kind: ColumnKind; readonly left: number; readonly right: number | null; readonly weak: boolean };

const column = (kind: ColumnKind, left: number, more: { weak?: boolean; right?: number | null } = {}): Column => ({
  kind,
  left,
  right: more.right ?? null,
  weak: more.weak ?? false,
});

class Band {
  constructor(
    public lines: VisualLine[],
    public columns: Column[],
  ) {}

  get top(): number {
    return this.lines.map((l) => l.top).reduce((a, b) => Math.min(a, b), Infinity);
  }
  get bottom(): number {
    return this.lines.map((l) => l.bottom).reduce((a, b) => Math.max(a, b));
  }
}

const keywords: [ColumnKind, string[]][] = [
  ['nbr', ['nbr', 'number']],
  ['section', ['section', 'sec']],
  ['component', ['component', 'type']],
  ['days', ['days', 'day']],
  ['times', ['times', 'time']],
  ['room', ['room', 'roo', 'location', 'building', 'where', 'place']],
  ['instructor', ['instructor', 'professor', 'teacher', 'faculty']],
  ['course', ['course', 'code', 'subject']],
  ['title', ['title', 'name', 'description']],
  ['dates', ['dates', 'date']],
];

const wordOf = (t: Token) => dartToLowerCase(t.text).replace(/[^a-z/#&]/g, '');

const is = (word: string, key: string) => word === key || (key.length >= 6 && word.length >= 5 && editDistance(word, key) <= 1);

function kindOfWord(word: string): ColumnKind | null {
  for (const [kind, keys] of keywords) {
    if (keys.some((k) => is(word, k))) return kind;
  }
  return null;
}

/** Headings that say nothing about where or when a class is. */
const otherHeadings = new Set(['credits', 'units', 'status', 'grade', 'grading']);

const isHeaderWord = (word: string) => word === 'class' || word === 'end' || word.startsWith('start') || kindOfWord(word) !== null;

const byLeft = (a: { left: number }, b: { left: number }) => compareNum(a.left, b.left);

/** The words of a line that can be headings. `Enter Class Nbr` is a field beside the shopping cart on MyUCSC. */
function withoutField(tokens: Token[]): Token[] {
  const words = tokens.map(wordOf);
  const at = words.findIndex((w, i) => w === 'enter' && words[i + 1] === 'class');
  return at < 0 ? tokens : tokens.filter((_, i) => i < at || i > at + (words[at + 2] === 'nbr' ? 2 : 1));
}

const meetingWords = new Set(['class', 'meeting', 'meet', 'meets', 'lecture', 'lec', 'weekly', 'regular', 'scheduled']);
const otherEvents = new Set(['discussion', 'disc', 'dis', 'lab', 'exam', 'final', 'midterm', 'office', 'due', 'study', 'test', 'quiz', 'deadline', 'tutoring', 'review']);
function firstAddress(lines: VisualLine[]): number {
  return lines.findIndex((line) => line.tokens.some((t) =>
    !t.text.includes('@') && /[a-z0-9]\.(?:edu|com|org)(?![a-z0-9])/i.test(t.text)));
}

export function tabLine(lines: VisualLine[], h: number): VisualLine | undefined {
  const address = firstAddress(lines);
  const above = lines[address - 1];
  return above && parts(above, h).length >= 2 && !hasClock(above.text) ? above : undefined;
}


function parts(line: VisualLine, gap: number): Token[][] {
  const cells: Token[][] = [];
  for (const t of line.tokens) {
    const cell = cells.at(-1);
    if (!cell || t.left - cell.at(-1)!.right > gap) cells.push([t]);
    else cell.push(t);
  }
  return cells;
}

const startsCourse = (cell: Token[]) => /^[A-Z][A-Z&]{1,4}\s?\d{1,3}[A-Z]{0,2}(?![:\dA-Za-z])/.test(cell.slice(0, 2).map((t) => t.text).join(' '));

function columnsOf(tokens: Token[], h: number, below: VisualLine[]): Column[] {
  const sorted = dartSort([...tokens], byLeft);
  const words = sorted.map(wordOf);
  const at = (j: number) => (j < words.length ? words[j]! : null);
  const hasNbr = words.includes('nbr');
  const standaloneSchedule = (i: number) => {
    const token = sorted[i]!;
    const adjacent = sorted.some((t, j) => t !== token && Math.abs(t.centerY - token.centerY) < 0.6 * h &&
      Math.max(t.left - token.right, token.left - t.right) < 0.8 * h && words[j] !== 'units' && !kindOfWord(words[j]!));
    const line = sorted.filter((t) => Math.abs(t.centerY - token.centerY) < 0.6 * h).map((t) => t.text).join(' ');
    return !adjacent && !hasClock(line) && !findDays(line) && !findDates(line).length &&
      words.some((x) => kindOfWord(x) === 'room') &&
      !words.some((x) => kindOfWord(x) === 'days' || kindOfWord(x) === 'times' || /^days?[&/](?:times?)?$/.test(x));
  };
  const courseHeadings = new Map<number, number>();
  for (const [i, name] of words.entries()) {
    const next = sorted[i + 1];
    const qualifier = words[i + 1] ?? '';
    if ((name === 'class' || name === 'course') && next && next.left - sorted[i]!.right <= 0.8 * h &&
        ['code', 'name', 'title'].includes(qualifier)) {
      courseHeadings.set(i, qualifier === 'code' ? 0 : qualifier === 'name' ? 2 : 3);
    } else if (name === 'course' || name === 'subject') courseHeadings.set(i, 1);
  }
  const hasCode = (t: Token) => below.some((line) => parts(line, 0.6 * h).some((cell) =>
    cell[0]!.left < t.right && cell.at(-1)!.right > t.left && startsCourse(cell)));
  const numberBelow = (i: number) => {
    const heading = sorted[i]!
    return ['subject', 'course', 'class', 'dept', 'department'].includes(words[i - 1] ?? '') &&
      below.some((line) => parts(line, 0.6 * h).some(([t, ...rest]) =>
        !rest.length && t && /^\d{1,3}[A-Z]{0,2}$/.test(t.text) && t.left < heading.right && t.right > heading.left))
  }
  const beforeMeeting = (i: number) => {
    const next = sorted[i + 1];
    const name = words[i + 1] ?? '';
    return next && next.left - sorted[i]!.right <= 0.7 * h &&
      (/^days?[&/]/.test(name) || ['days', 'times', 'room'].includes(kindOfWord(name) ?? '') || name === 'start' || name === 'end');
  };
  const joinedCourse = new Set<number>();
  for (const [i, name] of words.entries()) {
    if (numberBelow(i) || name !== 'course' || !beforeMeeting(i) || hasCode(sorted[i]!)) continue;
    if (words.some((w, j) => j !== i && (courseHeadings.has(j) || (w === 'class' && !beforeMeeting(j))))) {
      courseHeadings.delete(i);
      joinedCourse.add(i);
    }
  }
  const primary = Math.min(...courseHeadings.values());
  const secondary = new Set<number>()
  const columns: Column[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (joinedCourse.has(i)) continue;
    const w = words[i]!;
    let kind: ColumnKind | null = null;
    let consumed = 0;
    const rank = courseHeadings.get(i);
    if (rank !== undefined) {
      kind = rank === primary ? 'course' : 'title';
      if (rank !== 1) consumed = 1;
    } else if (w === 'schedule' && standaloneSchedule(i)) kind = 'daysTimes';
    else if (/^days?[&/]times?$/.test(w)) {
      kind = 'daysTimes';
    } else if (is(w, 'days') || w === 'day' || /^days?[&/]$/.test(w)) {
      // `Days & Times` is often read with the ampersand stuck to the first word
      let j = i + 1;
      const joined = /[&/]$/.test(w);
      if (!joined && ['&', '/', 'and'].includes(at(j) ?? '')) j++;
      const next = at(j) ?? '';
      // `Day(s) & Location(s)` on MyUCSC has the time between them
      const secondaryDay = [1, 2].some((n) => otherEvents.has(words[i - n] ?? '') &&
        sorted[i - n + 1]!.left - sorted[i - n]!.right <= 0.7 * h && (n === 1 || (meetingWords.has(words[i - 1]!) && sorted[i]!.left - sorted[i - 1]!.right <= 0.7 * h)));
      if ((is(next, 'times') || next === 'time' || (j - i > (joined ? 0 : 1) && kindOfWord(next) === 'room')) &&

          (!secondaryDay || sorted[j]!.left - sorted[j - 1]!.right <= 0.7 * h)) {
        kind = 'daysTimes';
        consumed = j - i;
      } else {
        kind = 'days';
      }
    } else if (w === 'class') {
      if (['nbr', '#', 'no', 'num', 'number'].includes(at(i + 1) ?? '\u0000')) {
        kind = 'nbr';
        consumed = 1;
      } else if (!hasNbr || at(i + 1) === 'name') {
        columns.push(column('course', sorted[i]!.left, { weak: true, right: sorted[i]!.right }));
      }
    } else if (w.startsWith('start') && w.includes('/')) {
      kind = 'dates';
      if (at(i + 1) === 'date' || at(i + 1) === 'dates') consumed = 1;
    } else if (w === 'start' && (at(i + 1) === '/' || at(i + 1) === '&') && at(i + 2) === 'end') {
      kind = 'dates';
      consumed = at(i + 3) === 'date' ? 3 : 2;
    } else if (w === 'start') {
      kind = 'start';
    } else if (w === 'end' && columns.some((c) => c.kind === 'start')) {
      kind = 'end';
    } else {
      kind = kindOfWord(w);
    }
    if (kind === 'days' && at(i + 1) === 'of' && at(i + 2) === 'week') consumed = 2;
    if ((kind === 'start' || kind === 'end') && at(i + 1) === 'time') consumed = 1;
    if (kind !== null) {
      let left = sorted[i]!.left;
      const depth = kind === 'room' ? 1 : dayColumn(kind) || timeColumn(kind) ? 2 : 0;
      for (let n = 1; n <= depth; n++) {
        const previous = sorted[i - n];
        if (!previous || left - previous.right > 0.7 * h) break;
        const prefix = words[i - n]!;
        const sectionDay = prefix === 'section' && dayColumn(kind) &&
          (n === 2 || words.some((w, j) => j !== i && /^days?(?:$|[&/])/.test(w)));
        const other = sectionDay || otherEvents.has(prefix);
        if (!other && !meetingWords.has(prefix) && !joinedCourse.has(i - n)) break;
        if (prefix === 'class' && (hasCode(previous) || numberBelow(i - n))) break;
        if (other || secondary.delete(left)) secondary.add(previous.left);
        left = previous.left;
        if (columns.at(-1)?.left === left) columns.pop();
      }
      columns.push(column(kind, left, { right: sorted[i + consumed]!.right }));
    }
    i += consumed;
  }
  for (const c of columns.slice()) {
    if (!secondary.has(c.left)) continue;
    if (columns.some((x) => !secondary.has(x.left) && ((dayColumn(c.kind) && dayColumn(x.kind)) ||
        (timeColumn(c.kind) && timeColumn(x.kind)) || (c.kind === 'room' && x.kind === 'room')))) columns.splice(columns.indexOf(c), 1);
  }
  const days = columns.filter((c) => dayColumn(c.kind));
  const times = columns.filter((c) => timeColumn(c.kind));
  if (days.length > 1 || (days.length === 1 && secondary.has(days[0]!.left))) days[0]!.askDays = true;
  if (times.length === 1 && secondary.has(times[0]!.left)) times[0]!.askTime = true;
  const section = columns.find((c) => c.kind === 'section') ?? null;
  const named = new Set(columns.map((c) => c.kind));
  const isFar = (c: Column) => c.weak && section !== null && section.left - c.left >= 14 * h;
  const isNamed = columns.some((c) => c.kind === 'course' && !isFar(c));
  const seen = new Set<ColumnKind>();
  const result: Column[] = [];
  for (const c of columns) {
    // `Class` far left of `Section` can be a word of a menu beside the table
    if (isFar(c) && isNamed) continue;
    // Just before `Section` and `Component` it heads the class numbers, as it does on MyUCSC
    const col = c.weak && section !== null && named.has('component') ? column('nbr', c.left, { right: c.right }) : c;
    if (!seen.has(col.kind)) {
      seen.add(col.kind);
      result.push(col);
    }
  }
  addMisreadRoom(result, sorted, h);
  return result;
}

function addMisreadRoom(columns: Column[], headings: Token[], h: number): void {
  if (columns.some((c) => c.kind === 'room')) return;
  const timing = columns.filter((c) => c.kind === 'daysTimes' || c.kind === 'times' || c.kind === 'end');
  const instructor = columns.find((c) => c.kind === 'instructor') ?? null;
  if (timing.length === 0 || instructor === null) return;
  const after = timing.map((c) => c.right ?? c.left).reduce((a, b) => Math.max(a, b));
  const between = headings.filter((t) => t.left > after + 0.5 * h && t.right < instructor.left && wordOf(t).length >= 3);
  if (between.length === 1) {
    columns.push(column('room', between[0]!.left, { right: between[0]!.right }));
    dartSort(columns, byLeft);
  }
}

function borrowColumns(bands: Band[], h: number): void {
  const borrowed = bands.map(() => [] as Column[]);
  for (let b = 0; b < bands.length; b++) {
    for (let o = 0; o < bands.length; o++) {
      if (o === b) continue;
      const same = bands[b]!.columns.filter((c) =>
        bands[o]!.columns.some((x) => x.kind === c.kind && Math.abs(x.left - c.left) <= 1.5 * h),
      );
      if (same.length < 3) continue;
      for (const x of bands[o]!.columns) {
        const present = bands[b]!.columns.some((c) => c.kind === x.kind || Math.abs(c.left - x.left) <= 1.5 * h);
        if (!present && !borrowed[b]!.some((c) => c.kind === x.kind)) borrowed[b]!.push(x);
      }
    }
  }
  for (let b = 0; b < bands.length; b++) {
    const columns = dartSort([...bands[b]!.columns, ...borrowed[b]!], byLeft);
    // `Days & Times` can be read as `Times`, or as two headings
    const isJoined = columns.some((c) => c.kind === 'daysTimes');
    bands[b]!.columns = columns.filter((c) => !isJoined || c.kind !== 'times');
  }
}

const timingKinds = new Set<ColumnKind>(['days', 'times', 'daysTimes', 'start']);

const headingsOf = (line: VisualLine) => withoutField(line.tokens).filter((t) => isHeaderWord(wordOf(t)));

function leftmostHeading(line: VisualLine): number {
  const lefts = headingsOf(line).map((t) => t.left);
  return lefts.length === 0 ? Infinity : lefts.reduce((a, b) => Math.min(a, b));
}

/** The two headings of the classes on the first page of MyUCSC: the class, and its days, times and room in one cell. */
function classAndSchedule({ tokens: t }: VisualLine, h: number): Column[] | null {
  const i = t.findIndex((x, k) => wordOf(x) === 'class' && (k === 0 || x.left - t[k - 1]!.right > 1.5 * h));
  if (i < 0 || i + 2 !== t.length || !is(wordOf(t[i + 1]!), 'schedule') || t[i + 1]!.left - t[i]!.right < 2 * h) return null;
  return [column('course', t[i]!.left, { right: t[i]!.right }), column('daysTimes', t[i + 1]!.left, { right: t[i + 1]!.right })];
}

function findBands(lines: VisualLine[], h: number): Band[] {
  const marked = (l: VisualLine) => headingsOf(l).length > 0;
  // a meeting can hold a heading word, such as the teacher `A Instructor`; in a tilted photo it can also share its line
  // with the last words of the heading, which are beyond the ends of the words above
  const isMeeting = (l: VisualLine, above: Token[]) => {
    if (parts(l, h).some(startsCourse)) return true;
    if (findCourse(l.text) && findDays(l.text)) return true;
    if (!hasClock(l.text)) return false;
    const left = above.map((t) => t.left).reduce((a, b) => Math.min(a, b));
    const right = above.map((t) => t.right).reduce((a, b) => Math.max(a, b));
    return headingsOf(l).every((t) => t.right >= left && t.left <= right);
  };
  const bands: Band[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i]!
    if (!marked(first) || (hasClock(first.text) && parts(first, h).some(startsCourse))) {
      i++;
      continue;
    }
    let j = i;
    // a heading's second line sits under the first, so a line with a heading word further left is a menu beside the
    // table (`Class Schedule`, `Edit a Class`), not part of the heading
    let left = leftmostHeading(lines[i]!);
    while (j + 1 < lines.length && marked(lines[j + 1]!) && lines[j + 1]!.top - lines[j]!.bottom <= 0.6 * h) {
      if (isMeeting(lines[j + 1]!, lines.slice(i, j + 1).flatMap(headingsOf))) break;
      if (leftmostHeading(lines[j + 1]!) < left - 2 * h) break;
      left = Math.min(left, leftmostHeading(lines[j + 1]!));
      j++;
    }
    const group = lines.slice(i, j + 1);
    const columns = columnsOf(
      group.flatMap((l) => withoutField(l.tokens)),
      h,
      lines.slice(j + 1),
    );
    const kinds = new Set(columns.map((c) => c.kind));
    // the words of a sentence are close together, and few of them name different columns
    const words = group.flatMap((l) => l.tokens).filter((t) => /[a-z]/i.test(t.text));
    const isTable = kinds.size > words.length / 2 || group.some((l) => l.textWithBreaks(h).includes(cellBreak));
    if (isTable && kinds.size >= 3 && [...kinds].some((k) => timingKinds.has(k))) {
      bands.push(new Band(group, columns));
    } else {
      const schedule = classAndSchedule(lines[i]!, h);
      if (schedule !== null) bands.push(new Band([lines[i]!], schedule));
    }
    i = j + 1;
  }
  return bands;
}

const titleStart = /^[A-Z][A-Z&]{1,4}\s?\d{1,3}[A-Z]{0,2}\b/;

/** The title in a line, which can have a menu on its left. */
function titleIn(line: VisualLine, { columns }: Band, h: number): VisualLine | undefined {
  const edge = columns[0]!.left;
  const timing = columns.find((c) => timeColumn(c.kind));
  const room = columns.find((c) => c.kind === 'room' && timing && c.left > timing.left);
  if (timing && line.tokens.some((t) => t.left >= timing.left - 1.5 * h && t.left < (room?.left ?? Infinity) && hasClock(t.text))) return undefined;
  const candidates = line.tokens.flatMap((t, i) => {
    if (i && t.left - line.tokens[i - 1]!.right <= h) return [];
    const part = i ? new VisualLine(line.tokens.slice(i)) : line;
    if (!titleStart.test(part.text) || /^(?:LEC|LECT|DIS|DISC|LAB|SEM|STU|TUT|REC|FLD|IND|PRC|PRA|CLN|WRK|ACT|RES|INT|SUP)(?=\s?\d)/i.test(part.text)) return [];
    return [part];
  });
  return candidates.sort((a, b) => Math.abs(a.left - edge) - Math.abs(b.left - edge))[0];
}

/** The title of a table. If it cannot be read, the title of the table above does not take its place. */
function titleAbove(lines: VisualLine[], band: Band, previous: Band | undefined, h: number, menu = false): VisualLine | null {
  let fallback: VisualLine | null = null;
  for (const line of [...lines].reverse()) {
    if (line.bottom > band.top + 0.2 * h) continue;
    // a title with a word like `Time` can be the last line of the headings above it
    const isAbove = previous !== undefined && line.centerY < previous.bottom && line !== previous.lines.at(-1);
    if (band.top - line.bottom > 14 * h || isAbove) break;
    const title = titleIn(line, band, h);
    if (!title) continue;
    if (!menu) {
      if (title.left > line.left && Math.abs(title.left - band.columns[0]!.left) > 3 * h) continue;
      if (line === tabLine(lines, h)) return null;
      if (line !== lines[0] && line === lines[firstAddress(lines) + 1] && parts(line, h).length >= 3 && !hasClock(line.text)) return null;
    }
    if (title.left >= band.columns[0]!.left - h) return title;
    fallback ??= title;
  }
  return fallback;
}

/** Takes the words of a menu on the left of a table out of its headings, such as `Browse Course Catalog` or `Enrollment Dates`. */
function leaveMenu(lines: VisualLine[], band: Band, previous: Band | undefined, h: number): void {
  if (previous?.columns.some((c) => c.kind === 'course')) return
  const title = titleAbove(lines, band, previous, h, true);
  if (title === null) return;
  if (parts(title, h).slice(1).some((cell) => !/^\d/.test(cell[0]!.text))) return
  const isBeside = ({ left }: { left: number }) => left < title.left - h;
  const beside = band.columns.filter(isBeside);
  const isCell = (l: VisualLine) => {
    const words = l.tokens.filter(isBeside).map((t) => t.text);
    return l.top > title.bottom && (titleStart.test(words.join(' ')) || words.some((w) => dateWord.test(w)));
  };
  if (!band.lines.some((l) => l.tokens.some((t) => isBeside(t) && isHeaderWord(wordOf(t)))) || !beside.every((c) => c.kind === 'course' || c.kind === 'dates') || lines.some(isCell)) return;
  const own = band.lines.map((l) => l.tokens.filter((t) => !isBeside(t))).filter((tokens) => tokens.some((t) => isHeaderWord(wordOf(t))));
  const kept = own.map((tokens) => new VisualLine(tokens));
  const columns = columnsOf(own.flat(), h, lines.filter((l) => l.top > (kept.at(-1)?.bottom ?? -Infinity)));
  if (!columns.some((c) => c.kind === 'section')) return;
  band.lines = kept;
  band.columns = columns;
}

const dateWord = /^[0-9OolI|]{1,2}\/[0-9OolI|]{1,2}\/[0-9OolIsB]{4}-?$/;
const clock = '[0-9OolI|]{0,2}[:.;][0-9OolI|SB]{2}(?:[AaPp]\\.?[Mm]\\.?)?';
const clockWord = new RegExp(`^-?${clock}(?:-${clock})?-?$`);

function typedKinds(text: string): { kinds: Set<ColumnKind>; reach: number } | null {
  if (text === '-') return { kinds: new Set(['daysTimes', 'times', 'start', 'end', 'dates']), reach: 15 };
  if (dateWord.test(text)) return { kinds: new Set(['dates']), reach: 15 };
  if (clockWord.test(text)) return { kinds: new Set(['daysTimes', 'times', 'start', 'end']), reach: 15 };
  const word = withFriday(text.replace(/(day),$/i, '$1'));
  const days = findDays(word);
  if (days !== null && days.from === 0 && days.to === word.length && days.certainty !== 'guessed') {
    // a lone `R` is Thursday, and also an initial: only believed beside the times, like `M W`
    return { kinds: new Set(['daysTimes', 'days']), reach: /[A-Za-z]{2}|[/&]/.test(text) ? 15 : 3 };
  }
  return null;
}

/** What a cell says about the time: a time, something else such as `TBA`, or nothing. */
function timeIn(cell: readonly Token[] = []): 'time' | 'other' | 'nothing' {
  if (hasClock(cell.map((t) => t.text).join(' '))) return 'time';
  return cell.every((t) => typedKinds(t.text) !== null) ? 'nothing' : 'other';
}

/** Whether a cell says what this word of another row says: a room, days or a time. */
function answers(cell: readonly Token[] = [], word: Token, kind: ColumnKind): boolean {
  if (kind === 'room') return cell.length > 0;
  const isDay = (t: Token) => typedKinds(t.text)?.kinds.has('days') === true;
  const said = timeIn(cell);
  return typedKinds(word.text) === null || said === 'other' || (isDay(word) ? cell.some(isDay) : said === 'time');
}

/** The lines of a cell. Lines can be so close that they look like one, but a clock above another one is the start of the time. */
function linesOf(tokens: Token[], h: number): VisualLine[] {
  return visualLines(tokens, h).flatMap((line) => {
    const [first, second] = dartSort(
      line.tokens.filter((t) => clockWord.test(t.text)),
      (a, b) => compareNum(a.centerY, b.centerY),
    );
    if (first === undefined || second === undefined || second.centerY - first.centerY < 0.3 * h) return [line];
    if (Math.min(first.right, second.right) - Math.max(first.left, second.left) < h) return [line];
    const isFirst = (t: Token) => Math.abs(t.centerY - first.centerY) < Math.abs(t.centerY - second.centerY);
    return [line.tokens.filter(isFirst), line.tokens.filter((t) => !isFirst(t))].filter((l) => l.length > 0).map((l) => new VisualLine(l));
  });
}

function moveRoomNumber(row: RawRow): void {
  const room = row.cells.get('room');
  const next = row.cells.get('instructor');
  if (room === undefined || next === undefined || room === '' || /[0-9]/.test(room)) return;
  const m = /^([A-Za-z]?[0-9]{1,4}[A-Za-z]?)(?:\s+(.*))?$/.exec(next);
  if (m === null) return;
  row.cells.set('room', `${room} ${m[1]}`);
  row.cells.set('instructor', m[2] ?? '');
}

/** A number alone above the name of a room is the last line of the room above, when that one has no number yet. */
function moveRoomNumberUp(above: Token[] | undefined, cell: Map<ColumnKind, Token[]>, h: number): void {
  const [first, ...name] = visualLines(cell.get('room') ?? [], h);
  if (!above?.length || first === undefined || name.length === 0 || !roomNumber.test(first.text)) return;
  if (Math.abs(first.tokens[0]!.left - name[0]!.tokens[0]!.left) > h || /[0-9]{2}/.test(visualLines(above, h).at(-1)!.tokens.at(-1)!.text)) return;
  above.push(first.tokens[0]!);
  cell.set(
    'room',
    name.flatMap((l) => l.tokens),
  );
}

/** The end of a time alone above a whole time is the last line of the class above, when that one has only a start. */
function moveEndUp(above: Map<ColumnKind, Token[]> | undefined, cell: Map<ColumnKind, Token[]>, h: number): void {
  const textOf = (lines: VisualLine[]) => lines.map((l) => l.text).join(' ');
  for (const kind of ['times', 'daysTimes'] as const) {
    const start = linesOf(above?.get(kind) ?? [], h);
    const [end, ...time] = linesOf(cell.get(kind) ?? [], h);
    if (start.length === 0 || end === undefined || !endOfTime.test(end.text) || findTimeRange(textOf(time)) === null) continue;
    if (findTimeRange(textOf(start)) !== null || findTimeRange(textOf([...start, end])) === null) continue;
    // beyond the start, it is the end of a line that is not level
    if (end.tokens[0]!.left > start.at(-1)!.tokens.at(-1)!.right) continue;
    above!.get(kind)!.push(...end.tokens);
    cell.set(
      kind,
      time.flatMap((l) => l.tokens),
    );
  }
}

const idToken = /^(?!20\d\d$)[0-9OolI|]{4,9}[A-Za-z]?$/;
const sectionToken = /^[0-9OolI|]{2}[A-Za-z]?$/;
const roomNumber = /^[A-Za-z]?[0-9]{1,4}[A-Za-z]?$/;
const timeSuffix = /^[AP]\.?M\.?$/i;
const endOfTime = new RegExp(`^(?:- ?)?${clock}(?: [AP]\\.?M\\.?)?$`, 'i');
const endOfRoom = /^(?:[^0-9]+ [A-Za-z]?[0-9]{1,4}|[0-9] [0-9]{2,4})[A-Za-z]?$/;

/** Whether a word is the number of the room before it. A section and an hour (`9 AM`) can be a number too. */
const endsRoom = (room: string, number: string, kind: ColumnKind | null, next = '') =>
  kind !== 'section' && !(number.length < 3 && timeSuffix.test(next)) && endOfRoom.test(`${room} ${number}`);

/** A number under a heading such as `Units`. */
const units = /^[0-9]{1,2}(?:[.,][0-9]{1,2})?$/;

/** The words around this one with no wide gap between them: a cell, or more than one when they are close together. */
function cellAround(words: readonly Token[], i: number, h: number): Token[] {
  const isNext = (k: number) => k > 0 && k < words.length && words[k]!.left - words[k - 1]!.right <= h;
  let from = i;
  let to = i;
  while (isNext(from)) from--;
  while (isNext(to + 1)) to++;
  return words.slice(from, to + 1);
}

class Table {
  readonly unknown: { left: number; right: number }[] = [];
  free: Token[] = [];
  readonly ambiguousDays = new Set<Token>();
  constructor(
    readonly columns: Column[],
    readonly h: number,
    /** Where the headings are that name no column, such as `Units`. */
    readonly unnamed: readonly Token[],
    /** Where the first column after these starts, such as `Credits`. */
    readonly end: number,
  ) {}

  get tolerance(): number {
    return 1.5 * this.h;
  }

  /** Whether a word is nearer to a heading that names no column than to the next column. */
  isUnnamed(t: Token, next: Column): boolean {
    return this.unnamed.some((x) => Math.abs(t.left - x.left) < Math.abs(t.left - next.left));
  }

  /** The column of a word whose cell is under one heading only, or undefined if the heading and the word do not tell it. */
  columnOf(t: Token, cell: readonly Token[]): ColumnKind | null | undefined {
    const [left, right] = [cell[0]!.left, cell.at(-1)!.right];
    const isOver = (x: { left: number; right: number | null }) =>
      x.right === null ? Math.abs(x.left - left) < this.h : x.left < right && x.right > left;
    const over = this.columns.filter(isOver);
    if (!over.length && this.unknown.some(isOver)) return null;
    const others = this.unnamed.filter(isOver);
    if (over.length === 0 && others.some((x) => !isHeaderWord(wordOf(x))) && cell.length === 1 && units.test(t.text)) return null;
    if (over.length !== 1 || others.length > 0) return undefined;
    const { kind } = over[0]!;
    const isText = (w: Token) => typedKinds(w.text) === null && !timeSuffix.test(w.text);
    const fits = dayColumn(kind) || timeColumn(kind) ? cell.every(isText) || typedKinds(t.text)?.kinds.has(kind) : cell.some(isText);
    return fits ? kind : undefined;
  }

  kindOf(t: Token, text = t.text): ColumnKind | null {
    const typed = typedKinds(text);
    if (typed !== null) {
      // a list of days is as far from a heading as the nearest of its days
      const end = text.includes(' ') ? t.right : t.left;
      const away = (c: Column) => Math.max(c.left - end, t.left - c.left, 0);
      let nearest: Column | null = null;
      for (const c of this.columns) {
        if (typed.kinds.has(c.kind) && (nearest === null || away(c) < away(nearest))) nearest = c;
      }
      // a teacher can be called `Mo` or `Su`, or `F Smith`
      const named = typed.kinds.has('days') && this.columns.some((c) => !typed.kinds.has(c.kind) && Math.abs(t.left - c.left) <= 0.5 * this.h);
      if (nearest !== null && away(nearest) <= (named ? (t.text.length > 1 ? 3 : 0) : typed.reach) * this.h) return nearest.kind;
    }
    if (t.right > this.end) return null;
    let found: ColumnKind | null = null;
    for (const c of this.columns) {
      // a room beside a time can start further left than that, but most of it is under its heading
      if (t.left >= c.left - this.tolerance || (timeColumn(found) && (t.left + t.right) / 2 >= c.left)) found = c.kind;
    }
    return found;
  }
}

/**
 * A heading in the middle of its column is right of the words under it. The column starts where most of the cells between
 * it and the heading before start, if few start at the heading itself.
 */
function moveToCells(columns: Column[], headings: Token[], region: VisualLine[], h: number): Column[] {
  const typed = (t: Token) => typedKinds(t.text) !== null || timeSuffix.test(t.text);
  // A right-aligned room or its wrapped number can repeat just left of Instructor.
  const numbered = new Set<Token>();
  const starts = region.flatMap(({ tokens }) => tokens.filter((t, i) => {
    if (i && t.left - tokens[i - 1]!.right <= 0.6 * h && typed(t) === typed(tokens[i - 1]!)) return false;
    if (!/^[A-Z]\. /.test(t.text) && cellAround(tokens, i, h).some((w) => /\d/.test(w.text))) numbered.add(t);
    return true;
  }));
  const hasDays = columns.some((c) => c.kind === 'days');
  return columns.map((c, index) => {
    let candidates = starts;
    if (c.kind === 'course') {
      let edge = c.left;
      for (const t of headings.slice().reverse()) {
        if (t.left < edge && edge - t.right <= 0.8 * h) edge = t.left;
      }
      const next = columns[index + 1]?.left ?? Infinity;
      const below = new Set<Token>();
      let timed = 0;
      let matched = 0;
      for (const line of region) {
        const cells = parts(line, 0.6 * h).filter((cell) =>
          cell[0]!.left < next && cell.at(-1)!.right > edge && startsCourse(cell));
        for (const cell of cells) for (const t of cell) below.add(t);
        if (hasClock(line.text)) {
          timed++;
          if (cells.length) matched++;
        }
      }
      const own = matched * 2 > timed;
      if (own) candidates = starts.filter((t) => below.has(t));
      let left = c.left;
      for (const line of region) {
        const words = own ? line.tokens.filter((t) => below.has(t)) : line.tokens;
        if (words.length < 2) continue;
        const i = words.length > 2 && /^\d{1,3}$/.test(words[0]!.text) ? 1 : 0;
        if (!knownCode(words.slice(i, i + 2), h)) continue;
        const cell = parts(line, 0.6 * h).find((part) => part.includes(words[i]!))!;
        if (cell[cell.length - 1]!.right > edge) left = Math.min(left, words[i]!.left);
      }
      if (left < c.left) return { ...c, left };
    }
    const before = Math.max(
      ...headings.filter((t) => t.left < c.left - 0.6 * h).map((t) => t.right),
      ...columns.filter((other) => other.left < c.left).map((other) => other.left + 1.5 * h),
    );
    const lefts = candidates.filter((t) => !(hasDays && !dayColumn(c.kind) && timeColumn(c.kind) && typedKinds(t.text)?.kinds.has('days')) &&
      (c.kind !== 'course' || !/^\d+$/.test(t.text)) &&
      (c.kind !== 'instructor' || (!numbered.has(t) && !typedKinds(t.text)?.kinds.has('days') && !/^[MTWRFS] [A-Z]\. /.test(t.text))) && t.left > before && t.left < c.left + 0.7 * h).map((t) => t.left);
    const at = (x: number) => lefts.filter((y) => Math.abs(y - x) < 0.4 * h).length;
    const most = Math.max(...lefts.map(at));
    return most > Math.max(1, at(c.left)) ? { ...c, left: Math.min(...lefts.filter((x) => at(x) === most)) } : c;
  });
}

function addClassNumbers(columns: Column[], region: VisualLine[], h: number): void {
  const section = columns.find((c) => c.kind === 'section') ?? null;
  if (section === null || columns.some((c) => c.kind === 'nbr')) return;
  const lefts = region.flatMap((l) =>
    l.tokens
      .filter((t, i) => !(i && /[a-z]/i.test(l.tokens[i - 1]!.text) && t.left - l.tokens[i - 1]!.right <= 0.6 * h) &&
        idToken.test(t.text) && t.left < section.left - 1.5 * h && t.left > section.left - 12 * h)
      .map((t) => t.left),
  );
  if (lefts.length === 0) return;
  columns.push(column('nbr', lefts.reduce((a, b) => Math.min(a, b))));
  dartSort(columns, byLeft);
}

const endsCourse = (subject: string, number: string) => {
  const course = findCourse(`${subject} ${number}`);
  return course !== null && course.to > subject.length;
};

/** An initial and surname may arrive as two words or as one protected name. */
function startsName(words: readonly Token[], i: number): boolean {
  const first = words[i];
  return !!first && !first.text.startsWith('.') && (first.line === words[i + 1]?.line || /^[A-Z]\. \w/.test(first.text));
}

/** Initials can have exactly the spacing of the preceding days. Look across the cell boundary too. */
function instructorInitial(words: readonly Token[], i: number, table: Table): boolean {
  const t = words[i]!;
  const last = words[i - 1];
  const next = words[i + 1];
  if (!next || !last || !/^[a-z]{1,2}\.?$/i.test(t.text) || !/^[a-z]/i.test(next.text)) return false;
  const instructor = table.columns.find((c) => c.kind === 'instructor');
  if (!instructor || Math.abs(t.left - instructor.left) > 2 * table.h || next.left - t.right > table.h) return false;
  if (typedKinds(next.text)?.kinds.has('days') && next.text.length > 1) return false;
  if (next.line !== t.line && startsName(words, i + 1)) return false;
  const aligned = Math.abs(t.left - instructor.left) <= 0.5 * table.h;
  const closer = 2 * (next.left - t.right) < t.left - last.right;
  if (!aligned && t.left < instructor.left && typedKinds(t.text)?.kinds.has('days') && next.left - t.right <= t.left - last.right) table.ambiguousDays.add(t);
  return aligned || closer || (next.line === t.line && last.line !== t.line);
}

function endsDays(words: readonly Token[], i: number, kinds: readonly (ColumnKind | null)[], h: number): boolean {
  const [a, b, c] = words.slice(Math.max(0, i - 2), i + 1);
  if (c === undefined || !kinds.slice(-2).every(dayColumn) || ![a!, b!, c].every((t) => typedKinds(t.text)?.kinds.has('days'))) return false;
  const more = c.left - b!.right - (b!.left - a!.right);
  return more < 0.5 * h && (more < 0.1 * h || c.left - b!.right <= (words[i + 1]?.left ?? Infinity) - c.right);
}

const isComplete: Partial<Record<ColumnKind, (cell: string) => boolean>> = {
  course: (cell) => findCourse(cell) !== null,
  days: (cell) => findDays(cell)?.to === cell.length,
  times: (cell) => findTimeRange(cell) !== null,
  daysTimes: (cell) => findTimeRange(cell) !== null,
  end: hasClock,
};

/**
 * The column of each word. The end of a cell can reach under the next heading, and there it stays with the word before
 * it. The start of a cell can be far left of its heading, and there it comes after a complete cell and a wide gap.
 */
function knownCode(words: Token[], h: number): boolean {
  const [subject, number] = words;
  if (!subject || !number || subject.line !== number.line || number.left - subject.right > 0.7 * h) return false;
  const text = `${subject.text} ${number.text}`;
  const course = findCourse(text);
  return course?.from === 0 && course.certainty === 'exact' && isSubject(course.code) &&
    !/ 0/.test(course.code) && !hasClock(text);
}

function columnsIn(words: readonly Token[], table: Table): (ColumnKind | null)[] {
  const kinds: (ColumnKind | null)[] = [];
  const indexOf = (kind: ColumnKind | null) => table.columns.findIndex((c) => c.kind === kind);
  let first = -1;
  let unnamed = 0;
  for (const [i, t] of words.entries()) {
    const last = words[i - 1];
    const before = kinds[i - 1] ?? null;
    // A dotted initial after the meeting days can also be under an unfamiliar heading.
    if (last && dayColumn(before) && findDays(last.text) && /^[MTWRFSU]\.(?: [A-Za-z]|$)/.test(t.text) &&
        (t.text.length > 2 || /^[A-Za-z]/.test(words[i + 1]?.text ?? ''))) {
      kinds.push('instructor');
      continue;
    }
    // Name protection can join a final day to a dotted initial.
    if (dayColumn(before) && /^[MTWRFS] [A-Z]\. /.test(t.text)) table.ambiguousDays.add(t);
    // A room name can start with an initial just left of the room heading.
    if (t.text === 'J' && words[i + 1]?.text === 'Baskin' && t.line === words[i + 1]?.line &&
      table.columns.some((c) => c.kind === 'room' && Math.abs(t.left - c.left) < 3 * table.h)) {
      kinds.push('room');
      continue;
    }
    // A second weekday under a separate heading can be a deadline or office hour.
    if (typedKinds(t.text)?.kinds.has('days') && table.unnamed.some((x) =>
      !isHeaderWord(wordOf(x)) && Math.abs(x.left - t.left) < 0.7 * table.h &&
      table.columns.some((c) => dayColumn(c.kind)) &&
      table.columns.every((c) => !dayColumn(c.kind) || Math.abs(c.left - t.left) > 2 * table.h))) {
      kinds.push(null);
      continue;
    }
    if (typedKinds(t.text)?.kinds.has('days') && /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2})/i.test(words[i + 1]?.text ?? '') &&
      table.unnamed.some((x) => x.left >= t.left && x.left <= t.right + table.h)) {
      kinds.push(null);
      continue;
    }
    // A number can reach the Name heading in a narrow Course Name cell.
    if (before === 'course' && last && endsCourse(last.text, t.text) &&
      ((t.left - last.right < table.h && table.columns.some((c) => c.kind === 'title' && Math.abs(c.left - t.left) < 2 * table.h)) ||
        (!hasClock(t.text) && table.free.some((x) => x.left <= t.right + table.h && x.right >= t.left - table.h)))) {
      kinds.push('course');
      continue;
    }
    // A right-aligned subject can begin under Description while its number
    // sits under Class. Keep the pair together when it spans that heading.
    const number = words[i + 1];
    if (number && /^\d/.test(number.text) && t.line === number.line && number.left - t.right < table.h &&
      table.columns.some((c) => c.kind === 'course' && t.left < c.left - table.tolerance && number.right > c.left && t.left > c.left - 4 * table.h) &&
      endsCourse(t.text, number.text)) {
      kinds.push('course');
      continue;
    }
    if (last && /^[A-Z]\.?$/.test(last.text) && t.line === last.line && t.left - last.right < table.h &&
      t.text.length >= 3 && typedKinds(t.text)?.kinds.has('days') &&
      table.columns.some((c) => c.kind === 'instructor' && Math.abs(last.left - c.left) < 0.5 * table.h)) {
      kinds[i - 1] = 'instructor';
      kinds.push('instructor');
      continue;
    }
    if (dayColumn(before) && instructorInitial(words, i, table)) {
      kinds.push('instructor');
      continue;
    }
    // Keep a separately recognized day before an initial and surname.
    const nextWord = words[i + 1];
    if (dayColumn(before) && typedKinds(t.text)?.kinds.has('days') && nextWord && nextWord.line !== t.line &&
      startsName(words, i + 1) && table.columns.some((c) => c.kind === 'instructor' && Math.abs(c.left - nextWord.left) <= 2 * table.h)) {
      kinds.push(before);
      continue;
    }
    const own = endsDays(words, i, kinds, table.h) ? before : table.columnOf(t, cellAround(words, i, table.h));
    if (own !== undefined) {
      if (own === null) unnamed = i;
      kinds.push(own);
      continue;
    }
    let kind = table.kindOf(t);
    if (last !== undefined && before !== null && typedKinds(t.text) === null) {
      const gap = t.left - last.right;
      if (!timeSuffix.test(t.text)) {
        const cell = words.filter((_, k) => k >= unnamed && k < i && kinds[k] === before);
        // `CSE30` and `POLI` show no space, and the rest of the cell can come next
        const space = cell.length > 1 ? last.left - cell.at(-2)!.right : before === 'course' ? 0.75 * table.h : 0;
        const wide = 2 * Math.max(space, 0.3 * table.h);
        const starts = gap > wide;
        if (starts && isComplete[before]?.(cell.map((w) => w.text).join(' '))) first = indexOf(before) + 1;
        const next = table.columns[first];
        if (next !== undefined && indexOf(kind) < first && (starts || indexOf(before) >= first)) {
          // another cell starts right at the heading of that column
          const isTaken = words.some((w, k) => {
            const after = k + 1 < words.length ? words[k + 1]!.left - w.right : 0.75 * table.h;
            return k > i && Math.abs(w.left - next.left) < 0.5 * table.h && w.left - words[k - 1]!.right > Math.max(wide, 1.5 * after);
          });
          if (isTaken || table.isUnnamed(t, next)) unnamed = i;
          else kind = next.kind;
        }
      }
      const startsCell = (i === 2 && /^\d{1,3}$/.test(words[0]!.text)) ||
        kinds[i - 2] !== null && (kinds[i - 2] !== 'course' || timeSuffix.test(words[i - 2]!.text));
      const stays =
        (before === 'start' && kind === 'end') ||
        (before === 'course' && startsCell && endsCourse(last.text, t.text)) ||
        (before === 'room' && endsRoom(last.text, t.text, kind, words[i + 1]?.text));
      if (stays && gap < 0.7 * table.h) kind = before;
    }
    kinds.push(kind);
  }
  const start = words.length > 2 && /^\d{1,3}$/.test(words[0]!.text) ? 1 : 0;
  if (kinds[start] === 'section' && table.columns.some((c) =>
    c.kind === 'course' && words[start]!.left <= c.left + 6 * table.h) && knownCode(words.slice(start, start + 2), table.h)) {
    kinds[start] = 'course';
    kinds[start + 1] = 'course';
  }
  return kinds;
}

function dayHeadings(band: Band, h: number) {
  const columns = band.columns.filter((c) => dayColumn(c.kind));
  const own = new Set<Token>();
  const all = band.lines.flatMap((l) => l.tokens);
  for (const line of band.lines) {
    for (const [i, t] of line.tokens.entries()) {
      if (otherEvents.has(wordOf(t)) || !columns.some((c) => t.left >= c.left && t.left < (c.right ?? c.left))) continue;
      own.add(t);
      const next = line.tokens[i + 1];
      if (next && next.left - t.right <= 0.7 * h && !isHeaderWord(wordOf(next)) &&
          !otherEvents.has(wordOf(next)) && !/^(?:units|credits|status|grading)$/.test(wordOf(next))) own.add(next);
    }
  }
  return { own: [...own], other: all.filter((t) => !own.has(t)) };
}

function misplacedDay(lines: VisualLine[], days: readonly number[], headings: ReturnType<typeof dayHeadings>, h: number) {
  if (!headings.own.length) return false;
  const suspect = new Set<number>();
  const supported = new Set<number>();
  for (const line of lines) {
    for (const cell of parts(line, 0.6 * h)) {
      const overlaps = (t: Token) => t.left < cell.at(-1)!.right && t.right > cell[0]!.left;
      const elsewhere = headings.other.some(overlaps) && !headings.own.some(overlaps);
      for (const t of cell) {
        const match = findDays(t.text);
        if (!match || match.certainty === 'guessed' || match.from !== 0 || match.to !== t.text.replace(/[,;]+$/, '').length || /^US$/i.test(t.text)) continue;
        const previous = cell[cell.indexOf(t) - 1];
        const initial = previous && /[a-z]/i.test(previous.text) &&
          ((/,$/.test(previous.text) && /^[MTWRFSU]$/.test(t.text)) || /^[MTWRFSU] [MTWRFSU]/.test(t.text));
        for (const day of match.days) {
          if (!days.includes(day)) {
            if (headings.own.some((x) => x.left < t.right && x.right > t.left)) return true;
          } else if (elsewhere || (initial && !findDays(t.text.slice(1))?.days.includes(day))) suspect.add(day);
          else supported.add(day);
        }
      }
    }
  }
  return [...suspect].some((day) => !supported.has(day));
}

const daySeparator = /^[+/&,|•·-]+$/;
const monthName = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;

// Compare the day words on each line with the days chosen by the row reader.
function checkTableDays(words: Token[], cells: Map<ColumnKind, Token[]>, days: readonly number[], otherDays: boolean, h: number) {
  const column = new Map<Token, ColumnKind>();
  for (const [kind, tokens] of cells) for (const token of tokens) column.set(token, kind);
  const kind = (t: Token) => column.get(t) ?? null;
  const read = (t: Token) => {
    if (/^US$/i.test(t.text)) return null;
    const match = findDays(t.text);
    return match && match.from === 0 && match.to === t.text.replace(/[,;]+$/, '').length && match.certainty !== 'guessed' ? match.days : null;
  };
  const styleOf = (text: string) => /monday|tuesday|wednesday|thursday|friday|saturday|sunday/i.test(text) ? 'full' :
    /mon|tue|wed|thu|fri|sat|sun/i.test(text) ? 'short' : 'letters';
  let previous: Token | undefined;
  let interrupted = false;
  for (const [i, t] of words.entries()) {
    if (previous && Math.abs(t.centerY - previous.centerY) > 0.6 * h) previous = undefined;
    const found = read(t);
    if (!found) {
      if (previous && kind(t) !== kind(previous) && !daySeparator.test(t.text)) interrupted = true;
      continue;
    }
    const near = (step: number) => {
      let j = i + step;
      while (words[j] && daySeparator.test(words[j]!.text)) j += step;
      const u = words[j];
      return u && Math.abs(t.centerY - u.centerY) < 0.6 * h ? u : undefined;
    };
    const next = near(1);
    const last = near(-1);
    const letter = /^[A-Z]$/i.test(t.text);
    const adjacent = next && read(next);
    const other = kind(t) === 'title' || kind(t) === 'instructor' || kind(t) === 'room';
    if (found.some((d) => !days.includes(d))) {
      if (letter && !adjacent && !(last && read(last))) continue;
      const linked = letter && ((last && read(last) && dayColumn(kind(last)) && last !== words[i - 1]) ||
        (next && adjacent && dayColumn(kind(next)) && next !== words[i + 1]));
      if (other && !linked && found.length === 1 && !(letter && kind(t) === 'title' && adjacent && next && dayColumn(kind(next)))) continue;
      if (next && next.left - t.right <= h && (/^\d{1,2}\/\d/.test(next.text) || (monthName.test(next.text) && /^\d/.test(words[i + 2]?.text ?? '')))) continue;
      if (next && !timeColumn(kind(next)) && next.left - t.right <= h && (hasClock(next.text) || /^\d+(?:-\d+)?[ap]m$/i.test(next.text))) continue;
      return true;
    }
    if (!dayColumn(kind(t)) && !timeColumn(kind(t))) continue;
    const pieces = t.text.split(/[\s+/&,|•·-]+/).filter((part) => part && findDays(part));
    if (new Set(pieces.map((part) => styleOf(part))).size > 1) return true;
    const after = words[i + 1];
    if (after && Math.abs(after.centerY - t.centerY) < 0.6 * h && /^[,/&+|•·]$/.test(after.text) &&
        next && !read(next) && !hasClock(next.text)) return true;
    if (previous && (interrupted || styleOf(previous.text) !== styleOf(t.text) ||
        (otherDays && t.left - previous.right > 0.6 * h && words[i - 1] === previous && !/[,/]$/.test(previous.text)))) return true;
    previous = t;
    interrupted = false;
  }
  return false;
}

function rowAnchors(region: VisualLine[], table: Table, byCourse: boolean): Token[] {
  const anchors: Token[] = [];
  const courseCell = (line: VisualLine) => {
    const kinds = columnsIn(line.tokens, table);
    return line.tokens.filter((_, i) => kinds[i] === 'course');
  };
  for (const [index, line] of region.entries()) {
    if (byCourse) {
      const cell = courseCell(line);
      if (cell.length > 0 && findCourse(cell.map((t) => t.text).join(' ')) !== null) anchors.push(cell[0]!);
      else if (cell.length === 1 && /^[A-Z&]{2,5}$/.test(cell[0]!.text) && isSubject(cell[0]!.text)) {
        for (const next of region.slice(index + 1)) {
          if (next.centerY <= line.centerY + 0.6 * table.h) continue;
          const number = courseCell(next);
          if (!number.length) continue;
          if (number.length === 1 && /^\d{1,3}[A-Z]{0,2}$/.test(number[0]!.text)) {
            anchors.push(!hasClock(line.text) && hasClock(next.text) ? number[0]! : cell[0]!);
          }
          break;
        }
      }
      continue;
    }
    for (const t of line.tokens) {
      const kind = table.kindOf(t);
      if (kind === 'nbr' && idToken.test(t.text)) anchors.push(t);
      if (kind === 'section' && sectionToken.test(t.text)) anchors.push(t);
    }
  }
  dartSort(anchors, (a, b) => compareNum(a.centerY, b.centerY));
  const rows: Token[] = [];
  for (const a of anchors) {
    if (rows.length > 0 && Math.abs(a.centerY - rows.at(-1)!.centerY) <= 0.9 * table.h) {
      if (table.kindOf(a) === 'nbr') rows[rows.length - 1] = a;
      continue;
    }
    rows.push(a);
  }
  return rows;
}

const dayColumn = (kind: ColumnKind | null) => kind === 'days' || kind === 'daysTimes';

const timeColumn = (kind: ColumnKind | null) => kind === 'times' || kind === 'daysTimes' || kind === 'start' || kind === 'end';

// Check the assembled row so a nearby clock from a different row cannot supply the start.
function moveTimeSuffix(row: RawRow, cells: Map<ColumnKind, Token[]>, previous: Map<Token, Token>): void {
  const suffix = cells.get('room')?.[0];
  const room = row.cells.get('room');
  if (!suffix || !room?.startsWith(suffix.text + ' ')) return;
  const time = previous.get(suffix);
  if (!time) return;
  const kind = row.cells.has('daysTimes') ? 'daysTimes' : row.cells.has('times') ? 'times' : 'end';
  if (cells.get(kind)?.at(-1) !== time) return;
  const end = row.cells.get(kind) ?? '';
  const text = kind === 'end' ? `${row.cells.get('start') ?? ''} - ${end}` : end;
  const before = findTimeRange(text);
  if (!before || before.to !== text.length || !/[AP]\.?\s*M\b/i.test(text.slice(before.from))) return;
  const extended = `${text} ${suffix.text}`;
  const after = findTimeRange(extended);
  if (!after || after.to !== extended.length || before.start !== after.start || before.end !== after.end) return;

  row.cells.set(kind, `${end} ${suffix.text}`);
  row.cells.set('room', room.slice(suffix.text.length + 1));
}

type Meeting = { readonly top: number; bottom: number; time: string; days: readonly number[]; readonly hasClass: boolean };

/** Whether the next line can go on with a meeting: one meeting has one time, and its days are in the order of the week. */
function goesOn(last: Meeting, next: Meeting): boolean {
  if (next.hasClass && last.days.length > 0 && findTimeRange(last.time) !== null) return false;
  if (last.days.length > 0 && next.days.length > 0 && next.days[0]! <= last.days.at(-1)!) return false;
  if (!hasClock(last.time) || !hasClock(next.time)) return true;
  if (findTimeRange(last.time) !== null || findTimeRange(next.time) !== null) return false;
  return findTimeRange(`${last.time} ${next.time}`) !== null || findTimeRange(`${next.time} ${last.time}`) !== null;
}

/** Whether a word is a day. One letter far from the heading can be what is left of a `PM`. */
function isDay(t: Token, table: Table): boolean {
  const typed = typedKinds(t.text);
  return typed?.kinds.has('days') === true && table.columns.some((c) => dayColumn(c.kind) && t.left - c.left <= typed.reach * table.h);
}

/** Whether a line without a class is nearer to the class above it than to the next line, which has a class of its own. */
function belongsAbove(last: Meeting, next: Meeting, classes: readonly Token[], h: number): boolean {
  const above = classes.filter((c) => c.centerY < last.top).at(-1);
  // two lines that both have days are most often two rows, and those are evenly spaced
  const least = last.days.length > 0 && next.days.length > 0 ? 0.2 * h : 0;
  return next.hasClass && !last.hasClass && above !== undefined && last.top - above.centerY < next.top - last.bottom + least;
}

/** The days and times of a table, which can each be on more than one line. */
function meetingsOf(region: VisualLine[], table: Table, classes: readonly Token[], reach: number): Meeting[] {
  const meetings: Meeting[] = [];
  for (const { tokens, centerY } of region) {
    const kinds = columnsIn(tokens, table);
    const textOf = (fits: (kind: ColumnKind | null, t: Token) => boolean) =>
      tokens
        .filter((t, i) => fits(kinds[i]!, t))
        .map((t) => t.text)
        .join(' ');
    const days = findDays(textOf((kind, t) => dayColumn(kind) && isDay(t, table)))?.days ?? [];
    const time = textOf((kind, t) => timeColumn(kind) && !isDay(t, table));
    if (days.length === 0 && !hasClock(time)) continue;
    const next: Meeting = { top: centerY, bottom: centerY, time, days, hasClass: tokens.some((t) => classes.includes(t)) };
    const last = meetings.at(-1);
    if (last === undefined || next.top - last.bottom > reach || !goesOn(last, next) || belongsAbove(last, next, classes, table.h)) {
      meetings.push(next);
      continue;
    }
    last.bottom = next.bottom;
    last.time += ` ${next.time}`;
    last.days = [...last.days, ...next.days];
  }
  return meetings;
}

type Match = { readonly away: number; readonly left: readonly Meeting[] };

/**
 * The meetings that belong to no class that was read. The classes and their meetings are in the same order, and each
 * class has the nearest one.
 */
function meetingsWithoutClass(region: VisualLine[], table: Table, classes: Token[], reach: number, meetings: Meeting[]): readonly Meeting[] {
  const roomColumn = table.columns.some((c) => c.kind === 'room');
  // a number alone is the end of the room above
  const namesRoom = ({ tokens }: VisualLine) => columnsIn(tokens, table).some((kind, i) => kind === 'room' && !roomNumber.test(tokens[i]!.text));
  const rooms = region.filter(namesRoom).map((l) => l.centerY);
  const hasRoom = (top: number, bottom = top) => rooms.some((y) => y > top - 0.9 * table.h && y < bottom + 0.9 * table.h);
  const without = ({ away, left }: Match, m: Meeting): Match => ({ away: away + reach, left: [...left, m] });
  let best: Match[] = [{ away: 0, left: [] }];
  for (const m of meetings) best.push(without(best.at(-1)!, m));
  const zone = 0.9 * table.h
  for (const [index, { centerY }] of classes.entries()) {
    const previous = classes[index - 1]
    const covered = previous && meetings.some((m) => m.top <= previous.centerY + zone && m.bottom >= previous.centerY - zone)
    const next = [best[0]!];
    for (const [i, m] of meetings.entries()) {
      const away = Math.max(m.top - centerY, centerY - m.bottom, 0);
      const options = [best[i + 1]!, without(next[i]!, m)];
      const middle = (m.top + m.bottom) / 2;
      const between = covered && m.top > previous.centerY && m.bottom < centerY - zone &&
        (roomColumn || middle - previous.centerY <= centerY - middle + 0.6 * table.h);
      if (!between && away <= (hasRoom(centerY) && hasRoom(m.top, m.bottom) ? 1.2 * table.h : reach)) options.push({ away: best[i]!.away + away, left: best[i]!.left });
      next.push(options.reduce((a, b) => (b.away < a.away ? b : a)));
    }
    best = next;
  }
  return best.at(-1)!.left;
}

const listSeparator = /^(?:[,/&]|and)$/i;

function fridayColumn(table: Table, words: readonly Token[], i: number): ColumnKind | null {
  const t = words[i]!;
  const f = possibleFriday(t.text, null)?.replace(/,+$/, '');
  if (!f) return null;
  const days = findDays(f);
  if (!days || days.from !== 0 || days.to !== f.length) return null;
  const next = /^(?:[•·|@-]|lec|at)$/i.test(words[i + 1]?.text ?? '') ? i + 2 : i + 1;
  const separator = words[i - 1];
  const joined = separator && t.left - separator.right < table.tolerance && listSeparator.test(separator.text);
  if ((days.days.length > 1 && (joined || t.text.includes(' '))) || clockWord.test(words[next]?.text ?? '')) {
    const kind = table.kindOf(t, f);
    if (dayColumn(kind)) return kind;
  }
  if (t.source.startsWith(t.text + ' ') && !hasClock(t.source)) return null;
  while (i > 0 && words[i]!.left - words[i - 1]!.right < table.tolerance) {
    const prev = words[--i]!;
    if (listSeparator.test(prev.text)) continue;
    const kind = table.kindOf(prev);
    const before = findDays(prev.text);
    return dayColumn(kind) && before && !before.days.includes(4) && !prev.text.endsWith('E') ? kind : null;
  }
  return null;
}

/** How far the lines of a class are from each other, by the classes that have another one below them, or 0. */
function lineStep(region: VisualLine[], table: Table, classes: readonly Token[]): number {
  const steps = classes.slice(1).flatMap((below, k) => {
    const next = region.find((l) => l.centerY > classes[k]!.centerY + 0.6 * table.h && columnsIn(l.tokens, table).includes('course'));
    return next !== undefined && next.centerY < below.centerY - 0.6 * table.h ? [next.centerY - classes[k]!.centerY] : [];
  });
  return dartSort(steps, compareNum)[Math.floor(steps.length / 2)] ?? 0;
}

/**
 * Where the row of one class ends and the next one starts: at the widest empty space between them. The cells of a row have
 * different numbers of lines, so inside a row there is less space than between two rows.
 */
function rowEnd(region: VisualLine[], table: Table, from: number, to: number): number | null {
  const { h, tolerance } = table;
  const words = region.flatMap((l) =>
    l.tokens.filter((t) => t.centerY > from - 0.5 * h && t.centerY < to + 0.5 * h && t.left >= table.columns[0]!.left - tolerance),
  );
  dartSort(words, (a, b) => compareNum(a.top, b.top));
  const spaces: { size: number; middle: number }[] = [];
  let bottom = words[0]?.bottom ?? 0;
  for (const t of words) {
    if (t.top > bottom) spaces.push({ size: t.top - bottom, middle: (t.top + bottom) / 2 });
    bottom = Math.max(bottom, t.bottom);
  }
  const between = spaces.filter((s) => s.middle > from && s.middle < to);
  const [widest, second] = dartSort(between, (a, b) => compareNum(b.size, a.size));
  return widest !== undefined && widest.size >= (second?.size ?? 0) + 0.2 * h ? widest.middle : null;
}

function readBand(
  lines: VisualLine[],
  band: Band,
  title: VisualLine | null,
  limit: number,
  h: number,
  notes: string[],
  readsFAsE: boolean,
  headingLines = band.lines,
): RawRow[] {
  if (title !== null) {
    const status = courseStatus(
      lines.filter((l) => l.top >= title.bottom - 1 && l.bottom <= Math.min(band.lines.at(-1)?.bottom ?? limit, limit) + 1)
      .flatMap((l) => l.tokens.filter((_, i) => !/^list$/i.test(l.tokens[i + 1]?.text ?? '')).map((t) => t.text)),
    );
    if (status !== 'enrolled') {
      notes.push(`Skipped ${findCourse(title.text)?.code ?? 'a course'} (${status}).`);
      return [];
    }
  }
  const region = lines.filter((l) => l.top < limit && (l.centerY > ((band.lines.at(-1) ?? title)?.centerY ?? -Infinity) + 0.6 * h ||
    (band.lines[0] && l.centerY > band.lines[0].centerY && hasClock(l.text) && findCourse(l.text))));
  const named = [...band.columns];
  addClassNumbers(named, region, h);
  const headings = headingLines.flatMap((l) => l.tokens);
  const columns = headings.length > 0 ? moveToCells(named, headings, headingLines === band.lines ? region : lines.filter((line) => !headingLines.includes(line)), h) : named;
  // Number can belong to the course or building instead of identifying a class.
  const number = columns.find((c) => c.kind === 'nbr')
  const probe = new Table(columns, h, [], Infinity)
  const numbers = number ? region.flatMap((line) => line.tokens.filter((t) => probe.kindOf(t) === 'nbr')) : []
  const hasCourse = columns.some((c) => c.kind === 'course');
  const freeNumber = hasCourse &&
    numbers.filter((t) => idToken.test(t.text)).length * 2 <= numbers.length
  const byCourse = freeNumber || (hasCourse &&
    region.filter((line) => parts(line, 0.6 * h).some((cell) =>
      probe.kindOf(cell[0]!) === 'course' && (startsCourse(cell) || knownCode(cell, h)))).length >=
    region.filter((line) => line.tokens.some((t) => probe.kindOf(t) === 'nbr' && idToken.test(t.text))).length);
  if (number && freeNumber && !headingLines.some((line) => line.tokens.some((t) =>
    wordOf(t) === 'course' && number.left >= t.right && number.left - t.right < 0.8 * h))) {
    columns.splice(columns.indexOf(number), 1)
  }
  const unnamed = headings.filter(({ left }) => !columns.some((c) => left > c.left - 1.5 * h && left < (c.right ?? c.left + 1.5 * h)));
  const last = Math.max(...columns.map((c) => c.left));
  const end = Math.min(...headings.filter((t) => t.left > last && otherHeadings.has(wordOf(t))).map((t) => t.left));
  // the course can be under a heading that the reader does not know, so the title may not be its course
  const time = columns.find((c) => timeColumn(c.kind));
  const uncertainTitle = title && (title.left < columns[0]!.left - h ||
    lines.some((l) => l.bottom <= title.top && title.top - l.bottom < 2 * h && Math.abs(l.left - title.left) < h && titleIn(l, band, h)));
  const hidesCourse = time !== undefined && columns.length > 1 && unnamed.some((x) => x.left > columns[1]!.left && x.left < time.left);
  const table = new Table(columns, h, unnamed, end);
  table.free = headingLines.flatMap((line) => line.tokens).filter((t) =>
    !columns.some((c) => !(freeNumber && c.kind === 'nbr') && t.left >= c.left && t.left < (c.right ?? c.left + h)))
  // A separate cell such as Final must not extend the room. A heading over room numbers can.
  const roomColumn = columns.find((c) => c.kind === 'room')
  if (roomColumn) {
    const body = region.flatMap((line) => parts(line, 0.6 * h));
    const hasTime = columns.some((c) => c.kind === 'start') ||
      headingLines.some((line) => line.tokens.some((t) => /time|schedule/.test(wordOf(t))));
    const hasDays = columns.some((c) => dayColumn(c.kind));
    const numbers = body
      .filter((cell) => cell.length === 1 && roomNumber.test(cell[0]!.text))
    for (const cell of headingLines.flatMap((line) => parts(line, 0.6 * h))) {
      const left = cell[0]!.left
      const right = cell.at(-1)!.right
      if (left > roomColumn.left && cell.some((t) => !isHeaderWord(wordOf(t))) &&
        !numbers.some((n) => n[0]!.left < right && n[0]!.right > left)) {
        const below = body.filter((part) => part[0]!.left < right && part.at(-1)!.right > left);
        const meetings = below.filter((part) => {
          if (!hasTime && hasClock(part[0]!.text)) return true;
          if (hasDays) return false;
          const text = part.map((t) => t.text).join(' ');
          const days = findDays(text);
          return days?.from === 0 && days.to === text.length;
        });
        if (below.length >= 2 && meetings.length * 2 >= below.length &&
          !cell.some((t) => otherEvents.has(wordOf(t)) || wordOf(t) === 'oh')) continue;
        table.unknown.push({ left, right });
      }
    }
  }
  const classes = rowAnchors(region, table, byCourse);
  // the words of a cell that wraps are on lines above and below the class number, so each word goes to the nearest
  // row, up to the height of a cell of three lines
  const step = 1.2 * lineStep(region, table, classes);
  const reach = Math.max(2.6 * h, step);
  const meetings = meetingsOf(region, table, classes, reach);
  const wrapped = new Map<VisualLine, number>();
  const linked = new Set<Meeting>();
  const inCourse = (cell: Token[]) => table.kindOf(cell[0]!) === 'course';
  for (const [i, meeting] of meetings.entries()) {
    if (meeting.hasClass) continue;
    const anchor = classes.filter((t) => t.centerY < meeting.top).at(-1);
    if (!anchor || (meetings[i - 1]?.bottom ?? -Infinity) >= anchor.centerY - 0.9 * h) continue;
    const start = region.find((line) => line.tokens.includes(anchor));
    const code = start && parts(start, 0.6 * h).find(inCourse);
    if (!code) continue;
    const rows = region.filter((line) => line.centerY >= meeting.top && line.centerY <= meeting.bottom);
    if (!rows.length || !rows.every((line) => parts(line, 0.6 * h).some((cell) =>
      inCourse(cell) && cell[0]!.left < code.at(-1)!.right && cell.at(-1)!.right > code[0]!.left &&
      cell.some((t) => /[a-z]{2}/.test(t.text)) && !hasClock(cell.map((t) => t.text).join(' '))))) continue;
    linked.add(meeting);
    for (const line of rows) wrapped.set(line, anchor.centerY);
  }
  const alone = meetingsWithoutClass(region, table, classes, reach, meetings).filter((m) => !linked.has(m));
  const anchors = dartSort(
    [
      ...classes.map((t) => ({ y: t.centerY, end: t.centerY, withoutClass: false })),
      ...alone.map((m) => ({ y: (m.top + m.bottom) / 2, end: (m.top + m.bottom) / 2, withoutClass: true })),
    ],
    (a, b) => compareNum(a.y, b.y),
  );
  if (anchors.length === 0) return [];
  const ends = anchors.slice(1).map((next, k) => rowEnd(region, table, anchors[k]!.y, next.y));
  for (const [k, a] of anchors.entries()) {
    // a class can be on more than one line of its cell
    const limitOfRow = Math.min(ends[k] ?? Infinity, (anchors[k + 1]?.y ?? Infinity) - 0.6 * h);
    for (const { centerY, tokens } of a.withoutClass ? [] : region) {
      if (centerY > a.y && centerY < limitOfRow && centerY - a.end <= step && columnsIn(tokens, table).includes('course')) a.end = centerY;
    }
  }
  const cells = anchors.map(() => new Map<ColumnKind, Token[]>());
  const uncertain = new Set<number>();
  const contested: { word: Token; kind: ColumnKind; row: number; closest: number }[] = [];
  const previous = new Map<Token, Token>();
  const roomLeft = columns.find((c) => c.kind === 'room')?.left;
  const unassigned: Token[] = [];
  const used = anchors.map(() => [] as Token[]);
  let timed = 0;
  for (const line of region) {
    const kinds = columnsIn(line.tokens, table);
    const owner = wrapped.get(line);
    const fixed = owner === undefined ? -1 : anchors.findIndex((a) => a.y === owner && !a.withoutClass);
    const isRoom = !line.tokens.some((t, i) => timeColumn(kinds[i]!) && typedKinds(t.text) !== null);
    for (const [i, t] of line.tokens.entries()) {
      const original = kinds[i]!;
      const friday = readsFAsE && !dayColumn(original) ? fridayColumn(table, line.tokens, i) : null;
      const kind = friday ?? original;
      if (kind === null) continue;
      const prev = line.tokens[i - 1];
      if (kind === 'room' && roomLeft !== undefined && t.left < roomLeft && timeSuffix.test(t.text) && prev && t.left - prev.right < h) {
        previous.set(t, prev);
      }
      // the last line of a class is nearer to the end of its row than the first one
      const away = (k: number) =>
        Math.max(anchors[k]!.y - t.centerY, Math.min(t.centerY - anchors[k]!.y, t.centerY - anchors[k]!.end + 0.45 * reach));
      let nearest = 0;
      let closest = 0;
      for (let k = 1; k < anchors.length; k++) {
        // halfway between a class and a row without one, a word belongs to the row above
        const least = anchors[k]!.withoutClass || anchors[nearest]!.withoutClass ? 0.2 * h : 0;
        const end = ends[k - 1]!;
        if (end !== null ? t.centerY > end : away(k) < away(nearest) - least) nearest = k;
        if (Math.abs(anchors[k]!.y - t.centerY) < Math.abs(anchors[closest]!.y - t.centerY) - least) closest = k;
      }
      if (fixed >= 0) nearest = closest = fixed;
      if (closest !== nearest && (kind === 'room' || dayColumn(kind) || timeColumn(kind))) {
        // the space between two rows can be wrong: a row that already says `TBA` does not take the time of the next one
        const above = cells[nearest]!.get(kind)?.filter((w) => !line.tokens.includes(w));
        if (kind !== 'room' && timeIn(above) === 'other') nearest = closest;
        else contested.push({ word: t, kind, row: nearest, closest });
      }
      if (timeColumn(kind) && roomLeft === undefined) {
        // without a column for it, the room is on the lines after the time
        if (isRoom && fixed < 0) nearest = timed;
        else timed = nearest;
      }
      if (fixed < 0 && away(nearest) > reach) {
        if (dayColumn(kind) || timeColumn(kind)) unassigned.push(t);
        continue;
      }
      if (friday) uncertain.add(nearest);
      const cell = cells[nearest]!;
      if (!cell.has(kind)) cell.set(kind, []);
      cell.get(kind)!.push(t);
      used[nearest]!.push(t);
    }
  }
  cells.forEach((cell, k) => {
    moveRoomNumberUp(cells[k - 1]?.get('room'), cell, h);
    moveEndUp(cells[k - 1], cell, h);
  });
  const unsure = new Set(contested.filter(({ word, kind, closest }) => !answers(cells[closest]!.get(kind), word, kind)).map(({ row }) => row));
  // Each timing token is assigned once by the nearest-row loop. A missing cell or a
  // fragment outside a class makes nearby assignments from other lines uncertain.
  const check = (days: boolean) => {
    const matches = (t: Token) => days ? !!findDays(t.text) : hasClock(t.text);
    const gaps = unassigned.filter(matches).map((t) => t.centerY);
    const shifted = new Set<number>();
    for (const [k, cell] of cells.entries()) {
      const anchor = anchors[k]!;
      const words = [...cell].flatMap(([kind, tokens]) =>
        (days ? dayColumn(kind) : timeColumn(kind)) ? tokens.filter(matches) : [],
      );
      const timing = [...cell].flatMap(([kind, tokens]) => dayColumn(kind) || timeColumn(kind) ? tokens : []);
      const complete = timing.some((t) => findDays(t.text)) && findTimeRange(timing.map((t) => t.text).join(' '));
      const pending = timing.some((t) => /^TBA$/i.test(t.text));
      if (anchor.withoutClass ? words.length && !complete : !words.length && !pending) gaps.push(anchor.y);
      if (days && words.some((t) => t.centerY - words[0]!.centerY > h)) gaps.push(anchor.y);
      if (words.some((t) => Math.abs(t.centerY - anchor.y) > 0.85 * h ||
        (days && table.columns.some((c) => c.kind === 'instructor' && Math.abs(c.left - t.left) < 1.5 * h)))) shifted.add(k);
    }
    return (k: number) => shifted.has(k) && gaps.some((y) =>
      y === anchors[k - 1]?.y || y === anchors[k + 1]?.y || Math.abs(y - anchors[k]!.y) < 2 * reach);
  }
  const dayLabels = dayHeadings(band, h);
  const labels = band.lines.flatMap((l) => l.tokens.map((t) => wordOf(t)));
  const otherDays = labels.some((label) => otherEvents.has(label)) || labels.filter((label) => /^days?$/.test(label)).length > 1;
  const displacedDays = check(true);
  const displacedTime = check(false);
  let above: RawRow | undefined;
  return anchors.map(({ withoutClass }, k) => {
    const row = new RawRow('table');
    row.withoutClass = withoutClass;
    row.unsure = unsure.has(k);
    row.tokens.push(...used[k]!);
    row.guessedDays = columns.some((c) => c.askDays) || uncertain.has(k) || displacedDays(k) || row.tokens.some((t) => table.ambiguousDays.has(t));
    // A day under an unfamiliar heading can have no cell at all.
    // Check the complete visual lines, keeping the parsed cells unchanged.
    const assigned = new Set(row.tokens);
    const rowLines = region.filter((line) => line.tokens.some((t) => assigned.has(t)));
    const words = rowLines.flatMap((line) => line.tokens);
    row.checkDays = (days) => misplacedDay(rowLines, days, dayLabels, h) || checkTableDays(words, cells[k]!, days, otherDays, h);
    row.displacedTime = columns.some((c) => c.askTime) || displacedTime(k);
    const textOf = (tokens: Token[]) =>
      linesOf(tokens, h)
        .map((l) => l.text)
        .join(' ');
    for (const [kind, tokens] of cells[k]!) {
      const text = textOf(tokens);
      // days beside a time on two lines are between its two parts
      // A comma can continue the day list below an intervening clock range.
      // A day below both halves of a wrapped range can start the next meeting.
      if (kind === 'daysTimes' && tokens.some((t) => findDays(t.text) &&
        tokens.some((u) => hasClock(u.text) && Math.abs(t.left - u.left) < h && t.centerY - u.centerY > 2 * h))) row.guessedDays = true;
      const continued = tokens.some((t) => t.text.endsWith(',') && findDays(t.text)) &&
        tokens.some((t) => hasClock(t.text) && tokens.some((u) => u.centerY > t.centerY + h / 2 && findDays(u.text)));
      const isBetween = kind === 'daysTimes' && (continued || !findTimeRange(text));
      const isDay = (t: Token) => isBetween && typedKinds(t.text)?.kinds.has('days') === true;
      row.cells.set(kind, isBetween ? `${textOf(tokens.filter(isDay))} ${textOf(tokens.filter((t) => !isDay(t)))}` : text);
    }
    const own = row.cells.get('course');
    if (title !== null) {
      row.cells.set('course', title.text);
      // office hours under the table have days and a time too
      row.guessedCourse = hidesCourse || !!uncertainTitle || (withoutClass && !row.cells.has('room'));
    } else if (withoutClass && above?.cells.has('course') && (own === undefined || secondLine.test(own))) {
      // a second time of the class above has no course of its own
      if (own !== undefined) above.cells.set('course', `${above.cells.get('course')} ${own}`);
      row.cells.set('course', above.cells.get('course')!);
      row.guessedCourse = true;
    }
    const prior = cells[k - 1];
    if (prior?.size === 1 && prior.has('course') && row.cells.has('nbr') &&
      anchors[k]!.y - anchors[k - 1]!.y < 1.9 * h) row.guessedCourse = true;
    above = row;
    moveTimeSuffix(row, cells[k]!, previous);
    // A wrapped building can lose its number below the row, or to a separate number column.
    const room = row.cells.get('room');
    if (room && !/\d/.test(room) && !/^(online|tba|remote|zoom)$/i.test(room) &&
      (columns.some((c) => c.kind === 'nbr' && c.left > (roomLeft ?? Infinity)) ||
        (new Set(cells[k]!.get('room')?.map((t) => t.line)).size > 1 &&
          cells.some((cell) => cell.get('room')?.some((t) => /\d/.test(t.text)))))) row.unsure = true;
    moveRoomNumber(row);
    const finalRoom = row.cells.get('room');
    const roomWords = cells[k]!.get('room') ?? [];
    if (finalRoom && !/\d/.test(finalRoom) && !isNoRoom(finalRoom) && roomWords.length) {
      const low = Math.max(...roomWords.map((t) => t.centerY));
      const lastLine = roomWords.filter((t) => low - t.centerY <= 0.6 * h);
      const left = Math.min(...lastLine.map((t) => t.left));
      const right = Math.max(...lastLine.map((t) => t.right));
      if (region.some((l) => l.centerY > low + 0.6 * h && l.centerY - low < 1.6 * h &&
          !parts(l, 0.6 * h).some(startsCourse) &&
          l.tokens.some((t) => t.left < right && t.right > left && !roomWords.includes(t)))) row.unsure = true;
    }

    return row;
  });
}

/** The second line of a class on the first page of MyUCSC, which can be beside a second time: `LEC (20795)`. */
const secondLine = /^(?:[A-Z]{3}\s?)?[([][0-9OolI|]{4,6}[\])]?$/;

const classNumber = /(?:^| )[0-9OolI|]{5}(?: |$)/;

/** Whether a row above all headings is a class: it has a class number, or days and a whole time in one line. */
const isClass = (row: RawRow, h: number) =>
  (findCourse(row.cells.get('course') ?? '') !== null &&
    findDays(row.cells.get('days') || row.cells.get('daysTimes') || '') !== null &&
    findTimeRange(row.cells.get('times') || row.cells.get('daysTimes') || [row.cells.get('start'), row.cells.get('end')].join(' - ')) !== null) ||
  classNumber.test(row.cells.get('nbr') ?? '') ||
  visualLines(row.tokens, h).some((l) => findDays(l.text) !== null && findTimeRange(l.text) !== null);

/** A course, a dash and its name, as in `CSE 30 - Programming Abstractions`. */
const wholeTitle = /^[A-Z&]+\s?\d+[A-Z]*\s?[-–—]\s?[A-Za-z]/;

type TitledTable = { readonly lines: VisualLine[]; readonly band: Band; readonly title: VisualLine | null };

/** The tables whose headings could not be read, by their titles. Their classes have the columns of the table next to them. */
function withoutHeadings({ lines, band, title }: TitledTable, from: number, to: number, h: number): TitledTable[] {
  const headings = band.lines.flatMap((l) => l.tokens);
  const isHeading = (t: Token) => headings.some((x) => x.text === t.text && Math.abs(x.left - t.left) < h);
  const titles = lines
    .filter((l) => l.top > from && l.bottom < to)
    .flatMap((l) => titleIn(l, band, h) ?? [])
    .filter((t) => title !== null && Math.abs(t.left - title.left) < h && wholeTitle.test(t.text));
  if (titles.length === 0) return [];
  const words = lines.map((l) => l.tokens.filter((t) => !isHeading(t))).filter((tokens) => tokens.length > 0);
  const rest = words.map((tokens) => new VisualLine(tokens));
  return titles.map((t) => ({ lines: rest, band: new Band([], band.columns), title: t }));
}

/** The rows of every table with a heading row in the picture, as MyUCSC and most portals show a schedule. */
export function readTables(lines: VisualLine[], h: number, notes: string[], courseWords: Set<Token>, readsFAsE = false): RawRow[] {
  const bands = findBands(lines, h);
  bands.forEach((band, b) => leaveMenu(lines, band, bands[b - 1], h));
  borrowColumns(bands, h);
  // Only a table's course column can supply missing classes. Other columns can list prerequisites.
  if (bands.some((b) => b.columns.some((c) => c.kind === 'course'))) {
    courseWords.clear()
    for (const [index, band] of bands.entries()) {
      const next = bands[index + 1]?.lines[0]?.top ?? Infinity
      const below = lines.filter((line) => line.centerY > band.lines.at(-1)!.centerY && line.top < next)
      const aligned = moveToCells(band.columns, band.lines.flatMap((line) => line.tokens), below, h)
      const table = new Table(aligned, h, [], Infinity)
      for (const line of below) {
        for (const token of line.tokens) if (table.kindOf(token) === 'course') courseWords.add(token)
      }
    }
  }
  // without a heading for the times, they are in the cell of the days
  for (const band of bands) {
    if (band.columns.some((c) => timeColumn(c.kind))) continue;
    band.columns = band.columns.map((c) => (c.kind === 'days' ? { ...c, kind: 'daysTimes' } : c));
  }
  const titled: TitledTable[] = bands.map((band, b) => ({
    lines,
    band,
    title: band.columns.some((c) => c.kind === 'course') ? null : titleAbove(lines, band, bands[b - 1], h),
  }));
  const startOf = (t: TitledTable | undefined) => (t === undefined ? Infinity : (t.title?.top ?? t.band.top) - 0.2 * h);
  const tables = titled.flatMap((t, b) => [
    ...(b === 0 ? withoutHeadings(t, -Infinity, startOf(t), h) : []),
    t,
    ...withoutHeadings(t, t.band.bottom, startOf(titled[b + 1]), h),
  ]);
  const above = lines.filter((line) => line.centerY < (bands[0]?.lines[0]?.top ?? -Infinity));
  const courses = above.flatMap((line) => parts(line, 1.2 * h).filter(startsCourse).map((cell) => cell[0]!));
  if (courses.some((course) => above.some((line) => {
    if (Math.abs(line.centerY - course.centerY) >= 1.5 * h) return false;
    const right = line.tokens.filter((t) => t.left > course.right).map((t) => t.text).join(' ');
    return hasClock(right) && findDays(right);
  }))) {
    for (const course of courses) courseWords.add(course);
  }
  // a picture can start in the middle of a table, below its headings
  const cut = tables.slice(0, 1).flatMap((t) => readBand(lines, new Band([], t.band.columns), null, startOf(t), h, notes, readsFAsE, t.band.lines));
  return [
    ...cut.filter((row) => isClass(row, h)),
    ...tables.flatMap((t, i) => readBand(t.lines, t.band, t.title, startOf(tables[i + 1]), h, notes, readsFAsE)),
  ];
}
