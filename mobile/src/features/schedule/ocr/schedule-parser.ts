import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase } from '@/lib/dart/string';

import { readLines } from './block-reader';
import { findDays, findDaysWithLostF, hasClock, isSubject, findCourse, type ReadDays } from './fields';
import { straighten, tokensOf, typicalHeight, visualLines, type Token } from './layout';
import { needsReview, ParsedRow, ParsedSchedule, rowIssues, severityFactor, type RowIssue } from './parsed-row';
import { RawRow } from './raw-row';
import { RecognizedText } from './recognized-text';
import { buildRow } from './row-builder';
import { withSeparators } from './separators';
import { readTables, tabLine } from './table-reader';
import { readWeek } from './week-reader';

const courses = (rows: RawRow[]) => rows.filter((row) => (buildRow(row)?.course ?? '') !== '').length;

/** The classes in a picture of a schedule, from what the phone's text recognition read in it. */
export function parseSchedule(reading: RecognizedText): ParsedSchedule {
  const words = tokensOf(reading);
  if (words.length === 0) return { rows: [], notes: [], problem: 'noText' };
  const plain = readClasses(words, reading.width, reading.readsFAsE);
  const level = straighten(words);
  const result = level === null ? plain : settle(plain, readClasses(level.words, reading.width, reading.readsFAsE), level.clear);
  // Check the final room after leveling so the two readings still compare independently.
  const joinedRooms = /\b[A-Z]?\d{3,4}\s+[A-Za-z].*\b[A-Z]?\d{3,4}$/i;
  return { ...result, rows: result.rows.map((r) => joinedRooms.test(r.location ?? '') ? ask(r) : r) };
}

function noteMissing(lines: ReturnType<typeof visualLines>, h: number, rows: ParsedRow[], notes: string[], allowed?: Set<Token>) {
  if (!rows.length) return
  const missing = new Set<string>()
  const tabs = tabLine(lines, h);
  for (const line of lines) {
    if (line === tabs) continue;
    const { tokens } = line;
    for (const [i, t] of tokens.entries()) {
      if (allowed && !allowed.has(t)) continue
      const before = tokens[i - 1]
      if (before && t.left - before.right <= 1.2 * h && /[a-z]{2}/i.test(before.text)) continue
      const text = [t.text, tokens[i + 1]?.text].join(' ')
      const course = findCourse(text)
      if (!course || course.from !== 0 || course.certainty !== 'exact' || !isSubject(course.code)) continue
      if (/ 0/.test(course.code) || hasClock(text) || (t.text === 'AM' && /\d$/.test(before?.text ?? ''))) continue
      if (!rows.some((row) => row.course === course.code) && !notes.some((note) => note.includes(course.code))) missing.add(course.code)
    }
  }
  if (missing.size) notes.push(`Couldn't read everything about ${[...missing].join(', ')}.`)
}

function readClasses(tokens: readonly Token[], pageWidth: number, readsFAsE: boolean): ParsedSchedule {
  const h = typicalHeight(tokens);
  const lines = withSeparators(visualLines(tokens, h));
  const notes: string[] = [];
  const courseWords = new Set(lines.flatMap((line) => line.tokens))
  let raw = readTables(lines, h, notes, courseWords, readsFAsE);
  if (raw.every((row) => row.withoutClass)) {
    const read = readLines(lines, h, notes, readsFAsE);
    if (courses(read) > courses(raw) || raw.every((row) => buildRow(row) === null)) {
      for (const line of lines) for (const token of line.tokens) courseWords.add(token)
      const seen = new Set(read.flatMap((row) => row.tokens));
      raw = [...read, ...raw.filter((row) => !row.tokens.some((t) => seen.has(t)))];
    }
  }
  for (const [i, row] of raw.entries()) {
    const next = raw[i + 1];
    if (!next || buildRow(row) || hasClock(row.tokens.map((t) => t.text).join(' '))) continue;
    const parsed = buildRow(next);
    if (parsed && !parsed.issues.has('noDays')) next.guessedDays = true;
  }
  const rowsWith = (readDays: ReadDays) => raw.map((r) => buildRow(r, readDays)).filter((r): r is ParsedRow => r !== null);
  const readDays = readsFAsE ? withLostF(rowsWith) : findDays;
  const rows = rowsWith(readDays);
  for (const row of raw.filter((r) => buildRow(r, readDays) === null)) {
    const text = row.tokens.map((t) => t.text).join(' ');
    if (row.withoutClass || hasClock(text)) notes.push(`Couldn't read a row starting "${text.substring(0, 50)}".`);
  }
  const merged = mergeRepeats(rows, notes, readsFAsE);
  noteMissing(lines, h, merged, notes, courseWords)
  if (merged.some((r) => !needsReview(r))) return { rows: merged, notes, problem: null };
  const week = readWeekClasses(tokens, h, pageWidth, readsFAsE);
  const list: ParsedSchedule = { rows: merged, notes, problem: merged.length === 0 ? 'noClasses' : null };
  const more = fullRows(week) - fullRows(list) || timedRows(week) - timedRows(list);
  if (more <= 0) return list;
  // a course outside the blocks stays
  const combined = [...week.rows, ...merged.filter((r) => r.course !== '' && !week.rows.some((w) => w.course === r.course))]
  const weekNotes = [...week.notes]
  noteMissing(lines, h, combined, weekNotes)
  return { ...week, rows: combined, notes: weekNotes }
}

const timedRows = ({ rows }: Pick<ParsedSchedule, 'rows'>) => rows.filter((r) => r.course !== '' && r.start !== null && r.end !== null).length;

/** How many rows have a course, days and a time. */
const fullRows = ({ rows }: ParsedSchedule) => timedRows({ rows: rows.filter((r) => r.days.length > 0) });

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/**
 * A week view has a class once for each of its days, so a block that was not read leaves a day out. A class of an hour is
 * usually on three days and one of an hour and a half on two. With fewer days the student has to check them.
 */
function daysCanBeMissing({ days, start, end }: ParsedRow): boolean {
  if (start === null || end === null) return false;
  const length = minutes(end) - minutes(start);
  return days.length < (length > 100 ? 1 : length > 70 ? 2 : 3);
}

/** Reads the classes of a week view. Two blocks with one difference can be one class with a misread word. */
function readWeekClasses(tokens: readonly Token[], h: number, pageWidth: number, readsFAsE: boolean): ParsedSchedule {
  const notes: string[] = [];
  const parts = (r: ParsedRow) => [r.course, r.start, r.end, loose(r.location)];
  const common = (a: ParsedRow, b: ParsedRow) => parts(a).filter((p, i) => p === parts(b)[i]).length;
  const differ = (a: string, b: string) => a !== '' && b !== '' && a !== b;
  const read = readWeek(tokens, h, notes, pageWidth, readsFAsE)
    .map((r) => buildRow(r))
    .filter((r): r is ParsedRow => r !== null);
  const rows = mergeRepeats(read, notes, readsFAsE, (a, b) => common(a, b) === 4 && !differ(a.section, b.section) && !differ(a.component, b.component));
  const checked = (r: ParsedRow) => (daysCanBeMissing(r) ? ask(r, 'guessedDays') : rows.some((o) => common(o, r) === 3) ? ask(r) : r);
  return { rows: rows.map(checked), notes, problem: null };
}

// Reads the rows once to see how the page prints days, then again with that.
function withLostF(readRows: (readDays: ReadDays) => unknown): ReadDays {
  let codes = '';
  readRows((text, near) => {
    const match = findDaysWithLostF(text, near, null);
    if (match) codes += ` ${text.substring(match.from, match.to)}`;
    return match;
  });
  const style = /MON|WED|THU|FRI/.test(codes) ? 'names' : /MO|FR/.test(codes) ? 'codes' : null;
  return (text, near) => findDaysWithLostF(text, near, style);
}

const loose = (text: string) => dartToLowerCase(text).replace(/[^a-z0-9]/g, '');

const dartString = (v: string | null) => (v === null ? 'null' : v);

// A row whose days were not read is not known to repeat one that has days, so both stay. Without a course, rows on
// different days can be two classes.
const sameClass = (r: ParsedRow) =>
  [r.course, r.section, r.component, r.start, r.end, loose(r.location), r.startDate, r.endDate, `${r.days.length > 0}`].map(dartString).join('|');

function mergeRepeats(
  rows: ParsedRow[],
  notes: string[],
  readsFAsE: boolean,
  isSame = (a: ParsedRow, b: ParsedRow) => sameClass(a) === sameClass(b),
): ParsedRow[] {
  const merged: ParsedRow[] = [];
  let repeats = 0;
  for (const row of rows) {
    const i = merged.findIndex((m) => isSame(m, row));
    if (i < 0) {
      merged.push(row);
      continue;
    }
    const other = merged[i]!;
    if (row.days.length !== other.days.length && (!row.days.length || !other.days.length)) {
      const known = row.days.length ? row : other;
      merged[i] = { ...known, confidence: Math.min(other.confidence, row.confidence), issues: new Set([...known.issues, 'guessedDays']) };
      continue;
    }
    if (row.days.every((d) => other.days.includes(d))) {
      if (readsFAsE && row.issues.has('guessedDays') && !other.issues.has('guessedDays')) {
        merged[i] = { ...other, confidence: Math.min(other.confidence, row.confidence), issues: new Set([...other.issues, 'guessedDays']) };
      }
      repeats++;
    } else if (row.course !== '' && row.days.every((d) => !other.days.includes(d))) {
      merged[i] = {
        ...other,
        section: other.section || row.section,
        component: other.component || row.component,
        days: dartSort([...other.days, ...row.days], compareNum),
        confidence: other.confidence < row.confidence ? other.confidence : row.confidence,
        issues: new Set([...other.issues, ...row.issues]),
      };
    } else {
      merged.push(row);
    }
  }
  if (repeats > 0) notes.push(`Skipped ${repeats === 1 ? 'a class' : `${repeats} classes`} that appeared more than once.`);
  return merged;
}

const ask = (r: ParsedRow, issue: RowIssue = 'unsureText'): ParsedRow =>
  needsReview(r) ? r : { ...r, confidence: r.confidence * severityFactor[rowIssues[issue].severity], issues: new Set([...r.issues, issue]) };

/** How many of the days, the start, the end, the room and the dates of `was` are the same in `r`. */
const shared = (r: ParsedRow, was: ParsedRow) =>
  [
    r.days.join() === was.days.join(),
    r.start === was.start,
    r.end === was.end,
    loose(r.location) === loose(was.location),
    was.startDate === null || (r.startDate === was.startDate && r.endDate === was.endDate),
  ].filter(Boolean).length;

/** How many rows have days or a time. In a tilted photo a class can lose them to a row of its own. */
const timed = ({ rows }: ParsedSchedule) => rows.filter((r) => r.days.length > 0 || r.start !== null).length;

/**
 * Uses the reading of the level words if it finds as many classes. No class of the other reading disappears, and one that is
 * complete there does not change without a mark. If the lines do not clearly show the slope, a class that only leveling
 * gives has a mark too.
 */
function settle(plain: ParsedSchedule, level: ParsedSchedule, clear: boolean): ParsedSchedule {
  const complete = plain.rows.filter((r) => !needsReview(r));
  if (timed(level) < timed(plain) || level.rows.filter((r) => !needsReview(r)).length < complete.length) return plain;

  const rows = [...level.rows];
  const open = new Set(rows.keys());
  const take = (was: ParsedRow, least: number) => {
    let found: number | undefined;
    for (const i of open) {
      if (rows[i]!.course !== was.course || shared(rows[i]!, was) < least) continue;
      found = i;
      least = shared(rows[i]!, was) + 1;
    }
    if (found !== undefined) open.delete(found);
    return found;
  };
  const changed = complete.filter((was) => take(was, 5) === undefined);
  if (!clear) for (const i of open) rows[i] = ask(rows[i]!);
  for (const was of changed) {
    const i = take(was, 0) ?? rows.length;
    rows[i] = ask(rows[i] ?? was);
  }
  const found = (was: ParsedRow) => rows.some((r) => (was.start ? r.start === was.start && r.days.join() === was.days.join() : r.course === was.course));
  return { ...level, rows: [...rows, ...plain.rows.filter((was) => !found(was))] };
}
