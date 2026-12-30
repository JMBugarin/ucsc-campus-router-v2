import { dartTrim, dartTrimRight } from '@/lib/dart/num';
import { dartToLowerCase } from '@/lib/dart/string';

import {
  cleanRoom,
  courseStatus,
  findComponent,
  findCourse,
  findDays,
  findDaysWithLostF,
  findLoneTime,
  findTimeRange,
  hasClock,
  isNoRoom,
  looksLikeRoom,
} from './fields';
import { cellBreak, VisualLine } from './layout';
import { RawRow } from './raw-row';

const roomLabels = new Set(['room', 'location', 'where', 'building', 'place']);

const isRoomLabel = (text: string) => roomLabels.has(dartToLowerCase(text).replace(/[^a-z]/g, ''));

function continues(line: VisualLine, next: VisualLine, h: number): boolean {
  if (next.top - line.bottom > 1.8 * h) return false;
  const text = dartTrimRight(line.text);
  return text.endsWith('-') && hasClock(text) && hasClock(next.text);
}

function withoutTitle(text: string): string {
  const course = findCourse(text);
  if (course === null) return text;
  const rest = text.substring(course.to);
  if (!/^\s*-\s+\S/.test(rest)) return text;
  const words = dartTrim(rest.replace(/^\s*-\s+/, '')).split(/\s+/);
  return words.length <= 2 && findComponent(words.join(' ')) !== null ? text : text.substring(0, course.to);
}

const breaksToSpaces = (s: string) => s.replaceAll(cellBreak, ' ');

class Page {
  readonly gap: number;
  readonly taken = new Set<number>();
  lastCourse: string | null = null;
  lastTimeLine = -100;
  roomLine: VisualLine | null = null;

  constructor(
    readonly lines: VisualLine[],
    readonly h: number,
    readonly notes: string[],
  ) {
    this.gap = 2.2 * h;
  }

  courseFor(i: number, before: string, used: VisualLine[]): { text: string; between: string; inherited: boolean; skipped: boolean } {
    const lines = this.lines;
    let text = before;
    let between = '';
    let skipped = false;
    let inherited = false;
    const hasCourse = (s: string) => findCourse(breaksToSpaces(s)) !== null;
    if (!hasCourse(before)) {
      for (let k = i - 1; k >= 0 && i - k <= 8; k--) {
        if (this.taken.has(k) || findTimeRange(lines[k]!.text) !== null) break;
        const found = findCourse(lines[k]!.text);
        if (found === null) continue;
        text = lines[k]!.textWithBreaks(this.gap);
        between = lines
          .slice(k + 1, i)
          .map((l) => l.text)
          .join(' ');
        used.push(lines[k]!);
        const status = courseStatus(lines.slice(k + 1, i).flatMap((l) => l.tokens.map((t) => t.text)));
        if (status !== 'enrolled') {
          this.notes.push(`Skipped ${found.code} (${status}).`);
          skipped = true;
        }
        break;
      }
      // a second time under the same course (`MWF ...` then `Th ...`) has no course line of its own
      if (
        !hasCourse(text) &&
        this.lastCourse !== null &&
        this.lastTimeLine >= 0 &&
        i - this.lastTimeLine <= 3 &&
        lines[i]!.top - lines[this.lastTimeLine]!.bottom <= 6 * this.h
      ) {
        text = this.lastCourse;
        inherited = true;
      }
    }
    if (hasCourse(text)) this.lastCourse = text;
    return { text, between, inherited, skipped };
  }

  roomFor(last: number, after: string, used: VisualLine[]): string {
    const lines = this.lines;
    this.roomLine = null;
    const cell = after.split(cellBreak).find(looksLikeRoom) ?? '';
    const room = cleanRoom(cell);
    // the end of `MWF - 9:20 AM - 10:25 AM - TBA` can be the teacher, with the room on the next line
    if (room !== '' && !(isNoRoom(room) && /^\s*[-.+«»e]/.test(cell))) return room;
    for (let j = last + 1; j < lines.length && j <= last + 6; j++) {
      const next = lines[j]!;
      if (next.top - lines[j - 1]!.bottom > 3 * this.h || findTimeRange(next.text) !== null) break;
      if (isRoomLabel(next.text)) {
        if (j + 1 < lines.length && !this.taken.has(j + 1) && looksLikeRoom(lines[j + 1]!.text)) {
          this.taken.add(j);
          this.taken.add(j + 1);
          used.push(lines[j + 1]!);
          return cleanRoom(lines[j + 1]!.text);
        }
        break;
      }
      if (j === last + 1 && !this.taken.has(j) && next.top - lines[last]!.bottom <= 2.4 * this.h && looksLikeRoom(next.text)) {
        this.taken.add(j);
        used.push(next);
        this.roomLine = next;
        return cleanRoom(next.text);
      }
    }
    return room;
  }
}

/** Classes from lines of text with no table: cards, lists and the agenda views of other apps. */
export function readLines(lines: VisualLine[], h: number, notes: string[], readsFAsE = false): RawRow[] {
  const page = new Page(lines, h, notes);
  const rows: RawRow[] = [];
  let skip = -1;
  for (let i = 0; i < lines.length; i++) {
    if (i === skip) continue;
    let text = lines[i]!.textWithBreaks(page.gap);
    const used: VisualLine[] = [lines[i]!];
    let last = i;
    let range = findTimeRange(text);
    if (range === null && i + 1 < lines.length && continues(lines[i]!, lines[i + 1]!, h)) {
      text = `${text} ${lines[i + 1]!.textWithBreaks(page.gap)}`;
      range = findTimeRange(text);
      if (range !== null) {
        used.push(lines[i + 1]!);
        last = i + 1;
        skip = last;
      }
    }
    // a lone time (its partner was lost) still makes a class when days and a course are there
    const lone = range === null ? findLoneTime(text) : null;
    if (range === null && (lone === null || (readsFAsE ? findDaysWithLostF(text, null, null) : findDays(text)) === null)) continue;
    const timeFrom = range?.from ?? lone!.from;
    const timeTo = range?.to ?? lone!.to;
    const before = text.substring(0, timeFrom);
    const course = page.courseFor(i, before, used);
    page.lastTimeLine = last;
    page.taken.add(i);
    page.taken.add(last);
    if (course.skipped || (range === null && findCourse(breaksToSpaces(course.text)) === null)) continue;
    // the room line of the class above, as in `BE 152`, can be the course of this one if it has no other
    const hasCourse = !course.inherited && findCourse(breaksToSpaces(course.text)) !== null;
    if (!hasCourse && page.roomLine !== null && findCourse(page.roomLine.text) !== null) rows.at(-1)!.guessedRoom = true;
    const room = page.roomFor(last, text.substring(timeTo), used);
    const head = withoutTitle(breaksToSpaces(course.text));
    const hint = breaksToSpaces(`${head} ${course.between} ${before}`);
    const row = new RawRow('lines');
    row.displacedTime = findTimeRange(text.slice(timeTo)) !== null;
    const words = breaksToSpaces(before).trim().split(/\s+/);
    row.checkDays = (days) => words.some((word, j) => {
      const w = word.replace(/,+$/, '');
      const next = words[j + 1] ?? '';
      if (!/^[a-z]{2,}$/i.test(w) || /^\d{1,2}\/\d/.test(next)) return false;
      const day = findDays(w);
      return day !== null && day.from === 0 && day.to === w.length && day.days.some((d) => !days.includes(d));
    });
    row.guessedCourse = course.inherited;
    row.cells.set('course', breaksToSpaces(course.text));
    row.cells.set('component', hint);
    row.cells.set('section', hint);
    row.cells.set('daysTimes', text);
    row.cells.set('room', room);
    for (const l of used) row.tokens.push(...l.tokens);
    rows.push(row);
  }
  return rows;
}
