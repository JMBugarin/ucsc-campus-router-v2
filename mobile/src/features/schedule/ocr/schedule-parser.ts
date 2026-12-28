import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase } from '@/lib/dart/string';

import { readLines } from './block-reader';
import { findDays, findDaysWithLostF, hasClock, type ReadDays } from './fields';
import { tokensOf, typicalHeight, visualLines } from './layout';
import { ParsedRow, ParsedSchedule } from './parsed-row';
import { RawRow } from './raw-row';
import { RecognizedText } from './recognized-text';
import { buildRow } from './row-builder';
import { withSeparators } from './separators';
import { readTables } from './table-reader';

const courses = (rows: RawRow[]) => rows.filter((row) => (buildRow(row)?.course ?? '') !== '').length;

/** The classes in a picture of a schedule, from what the phone's text recognition read in it. */
export function parseSchedule(reading: RecognizedText): ParsedSchedule {
  const tokens = tokensOf(reading);
  if (tokens.length === 0) return { rows: [], notes: [], problem: 'noText' };
  const h = typicalHeight(tokens);
  const lines = withSeparators(visualLines(tokens, h));
  const notes: string[] = [];
  let raw = readTables(lines, h, notes, reading.readsFAsE);
  if (raw.every((row) => row.withoutClass)) {
    const read = readLines(lines, h, notes, reading.readsFAsE);
    if (courses(read) > courses(raw) || raw.every((row) => buildRow(row) === null)) {
      const seen = new Set(read.flatMap((row) => row.tokens));
      raw = [...read, ...raw.filter((row) => !row.tokens.some((t) => seen.has(t)))];
    }
  }
  const rowsWith = (readDays: ReadDays) => raw.map((r) => buildRow(r, readDays)).filter((r): r is ParsedRow => r !== null);
  const readDays = reading.readsFAsE ? withLostF(rowsWith) : findDays;
  const rows = rowsWith(readDays);
  for (const row of raw.filter((r) => buildRow(r, readDays) === null)) {
    const text = row.tokens.map((t) => t.text).join(' ');
    if (row.withoutClass || hasClock(text)) notes.push(`Couldn't read a row starting "${text.substring(0, 50)}".`);
  }
  const merged = mergeRepeats(rows, notes, reading.readsFAsE);
  return { rows: merged, notes, problem: merged.length === 0 ? 'noClasses' : null };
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

function mergeRepeats(rows: ParsedRow[], notes: string[], readsFAsE: boolean): ParsedRow[] {
  const merged: ParsedRow[] = [];
  let repeats = 0;
  for (const row of rows) {
    const i = merged.findIndex((m) => sameClass(m) === sameClass(row));
    if (i < 0) {
      merged.push(row);
      continue;
    }
    const other = merged[i]!;
    if (row.days.every((d) => other.days.includes(d))) {
      if (readsFAsE && row.issues.has('guessedDays') && !other.issues.has('guessedDays')) {
        merged[i] = { ...other, confidence: Math.min(other.confidence, row.confidence), issues: new Set([...other.issues, 'guessedDays']) };
      }
      repeats++;
    } else if (row.course !== '' && row.days.every((d) => !other.days.includes(d))) {
      merged[i] = {
        ...other,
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
