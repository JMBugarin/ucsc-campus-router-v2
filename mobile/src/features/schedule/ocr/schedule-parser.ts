import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase } from '@/lib/dart/string';

import { readLines } from './block-reader';
import { tokensOf, typicalHeight, visualLines } from './layout';
import { ParsedRow, ParsedSchedule } from './parsed-row';
import { RecognizedText } from './recognized-text';
import { buildRow } from './row-builder';
import { readTables } from './table-reader';

/** The classes in a picture of a schedule, from what the phone's text recognition read in it. */
export function parseSchedule(reading: RecognizedText): ParsedSchedule {
  const tokens = tokensOf(reading);
  if (tokens.length === 0) return { rows: [], notes: [], problem: 'noText' };
  const h = typicalHeight(tokens);
  const lines = visualLines(tokens, h);
  const notes: string[] = [];
  let raw = readTables(lines, h, notes);
  if (raw.length === 0) raw = readLines(lines, h, notes);
  const rows = raw.map(buildRow).filter((r): r is ParsedRow => r !== null);
  const merged = mergeRepeats(rows, notes);
  return { rows: merged, notes, problem: merged.length === 0 ? 'noClasses' : null };
}

const loose = (text: string) => dartToLowerCase(text).replace(/[^a-z0-9]/g, '');

const dartString = (v: string | null) => (v === null ? 'null' : v);

const sameClass = (r: ParsedRow) =>
  [r.course, r.section, r.component, r.start, r.end, loose(r.location), r.startDate, r.endDate].map(dartString).join('|');

function mergeRepeats(rows: ParsedRow[], notes: string[]): ParsedRow[] {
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
