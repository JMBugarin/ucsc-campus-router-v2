import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase } from '@/lib/dart/string';

import { readLines } from './block-reader';
import { findDays, findDaysWithLostF, findNearestDays, type ReadDays } from './fields';
import { tokensOf, typicalHeight, type VisualLine, visualLines } from './layout';
import { ParsedRow, ParsedSchedule, severityFactor } from './parsed-row';
import { RecognizedText } from './recognized-text';
import { buildRow } from './row-builder';
import { inWholeNames, withSeparators } from './separators';
import { readTables } from './table-reader';

/** The classes in a picture of a schedule, from what the phone's text recognition read in it. */
export function parseSchedule(reading: RecognizedText): ParsedSchedule {
  const tokens = tokensOf(reading);
  if (tokens.length === 0) return { rows: [], notes: [], problem: 'noText' };
  const h = typicalHeight(tokens);
  const lines = visualLines(tokens, h);
  const notes: string[] = [];
  const asPrinted = readRows(inWholeNames(lines), h, [], reading.readsFAsE, findNearestDays);
  const rows = readRows(withSeparators(lines), h, notes, reading.readsFAsE).map((row) => withDaysToCheck(row, asPrinted));
  return { rows, notes, problem: rows.length === 0 ? 'noClasses' : null };
}

function readRows(lines: VisualLine[], h: number, notes: string[], readsFAsE: boolean, readDays?: ReadDays): ParsedRow[] {
  let raw = readTables(lines, h, notes, readsFAsE);
  if (raw.length === 0) raw = readLines(lines, h, notes, readsFAsE);
  const rowsWith = (read: ReadDays) => raw.map((r) => buildRow(r, read)).filter((r): r is ParsedRow => r !== null);
  return mergeRepeats(rowsWith(readDays ?? (readsFAsE ? withLostF(rowsWith) : findDays)), notes, readsFAsE);
}

// The `i` of `Wei 9:20 AM` can be taken for a bar. If the lines as printed have a day that `row` lacks, the student checks the days.
function withDaysToCheck(row: ParsedRow, asPrinted: readonly ParsedRow[]): ParsedRow {
  const same = asPrinted.filter((r) => r.course === row.course && (r.end === null || (r.start === row.start && r.end === row.end)));
  if (row.issues.has('guessedDays') || same.length === 0 || same.some((r) => r.days.every((d) => row.days.includes(d)))) return row;
  return { ...row, confidence: row.confidence * severityFactor.check, issues: new Set([...row.issues, 'guessedDays']) };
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

// A row whose days were not read is not known to repeat one that has days, so both stay.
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
    } else if (row.days.every((d) => !other.days.includes(d))) {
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
