import { dartTrim } from '@/lib/dart/num';

import {
  cleanRoom,
  closestComponent,
  findComponent,
  findCourse,
  findDates,
  findDays,
  findLoneTime,
  findSection,
  findSectionAndComponent,
  findTimeRange,
  type ReadDays,
  sectionOfCell,
} from './fields';
import { cellBreak } from './layout';
import { ParsedRow, RowIssue, rowIssues, severityFactor } from './parsed-row';
import { ColumnKind, RawRow, structureCertainty } from './raw-row';

const unsureBelow = 0.45;

/** A class from the cells of one row, with how sure the reading is, or null when the row has nothing of a class. */
export function buildRow(raw: RawRow, readDays: ReadDays = findDays): ParsedRow | null {
  const cell = (kind: ColumnKind) => dartTrim((raw.cells.get(kind) ?? '').replaceAll(cellBreak, ' ').replace(/\s+/g, ' '));
  const issues = new Set<RowIssue>();
  let timeText = raw.cells.get('daysTimes') ?? '';
  if (timeText === '') timeText = raw.cells.get('times') ?? '';
  if (timeText === '' && (cell('start') !== '' || cell('end') !== '')) timeText = `${cell('start')} - ${cell('end')}`;
  const range = findTimeRange(timeText);
  const loneStart = range === null ? (findLoneTime(timeText)?.time ?? null) : null;
  if (range === null) issues.add('noTime');
  else if (range.certainty === 'guessed') issues.add('guessedTime');
  else if (range.certainty === 'repaired') issues.add('correctedText');
  const daysCell = cell('days');
  const daysMatch = daysCell !== '' ? readDays(daysCell) : readDays(timeText, range?.from ?? null);
  if (raw.guessedDays) issues.add('guessedDays');
  if (daysMatch === null) issues.add('noDays');
  else if (daysMatch.certainty === 'guessed') issues.add('guessedDays');
  else if (daysMatch.certainty === 'repaired') issues.add('correctedText');
  const courseText = cell('course');
  const course = findCourse(courseText);
  if (course === null) issues.add('noCourse');
  else if (course.certainty === 'guessed' || raw.guessedCourse) issues.add('guessedCourse');
  else if (course.certainty === 'repaired') issues.add('correctedText');
  if (range === null && daysMatch === null && course === null) return null;
  let title = cell('title');
  if (title === '' && course !== null) {
    // a table's course line has its title after the code, and the dash between them is often not read at all
    const after = courseText.substring(course.to);
    if (raw.structure === 'table') {
      title = dartTrim(after.replace(/^[\s-]+/, ''));
    } else {
      const m = /^\s*-\s+(\S.*)$/.exec(after);
      title = m === null ? '' : dartTrim(m[1]!);
    }
  }
  // a class number and its section the phone read as one word ("2918301"): the number is the first five digits
  let section = sectionOfCell(cell('section')) ?? '';
  const fused = /^[0-9OolI|]{5}([0-9OolI|]{2}[A-Za-z]?)$/.exec(cell('nbr'));
  if (section === '' && fused !== null) {
    section = sectionOfCell(fused[1]!) ?? '';
    if (section !== '') issues.add('splitText');
  }
  const componentCell = cell('component');
  let component = '';
  if (raw.structure === 'table') {
    component = closestComponent(componentCell) ?? findComponent(componentCell) ?? '';
    if (section === '') section = findSection(courseText) ?? '';
  } else {
    const both = findSectionAndComponent(componentCell);
    component = both?.component ?? findComponent(componentCell) ?? '';
    section = both?.section ?? findSection(componentCell) ?? '';
  }
  if (section === '' && course !== null) {
    section = /^\s*-\s*(\d{2}[A-Z]?)(?![0-9:])/.exec(courseText.substring(course.to))?.[1] ?? '';
  }
  const room = cleanRoom(cell('room'));
  // a footer can have one of these too
  if (raw.withoutClass && [daysMatch !== null, range !== null, room.length > 2].filter(Boolean).length < 2) return null;
  if (room === '') issues.add('noRoom');
  const dates = findDates(cell('dates'));
  if (dates.length < 2) issues.add('noDates');
  let lowest = 1.0;
  for (const t of raw.tokens) {
    if (t.confidence < lowest) lowest = t.confidence;
  }
  if (lowest < unsureBelow || raw.guessedRoom) issues.add('unsureText');
  let confidence = structureCertainty[raw.structure];
  for (const issue of issues) confidence *= severityFactor[rowIssues[issue].severity];
  return {
    course: course?.code ?? '',
    title,
    section,
    component,
    days: daysMatch?.days ?? [],
    start: range?.start ?? loneStart,
    end: range?.end ?? null,
    location: room,
    startDate: dates.length >= 2 ? dates[0]! : null,
    endDate: dates.length >= 2 ? dates[1]! : null,
    confidence,
    issues,
  };
}
