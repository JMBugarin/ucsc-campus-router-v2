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
  hasClock,
  isSubject,
  type ReadDays,
  sectionOfCell,
} from './fields';
import { cellBreak } from './layout';
import { ParsedRow, RowIssue, rowIssues, severityFactor } from './parsed-row';
import { ColumnKind, RawRow, structureCertainty } from './raw-row';

const unsureBelow = 0.45;

/** What MyUCSC has after the code of a course: the section, the kind and the number of a class (`-01 LEC (20795)`). */
const details = /^[\s-]*(?:[0-9OolI|]{1,3}[A-Za-z]?)?\s*([A-Z]{3})?\s*(?:[([]?[0-9OolI|]{4,6}[\])]?)?$/;

/** A title with the kind of class after it: `Intro Sociology (Lecture)`. */
const titleAndKind = /^(.*\S)\s*\(([A-Za-z]{5,})\)?$/;

/** A room that has a number after this name, such as `Crown Classroom 208` or `Soc Sci 2 075`. */
const needsNumber = /(?:\b(?:classroom|clrm|acad|engr|unit|annex)|\b(?:sci|engineering) [0-9])$/i;

/** Whether the time of a row has words of another row: a clock is left over, or a dash that is not between the two clocks. */
function isMixed(text: string, range: { from: number; to: number } | null): boolean {
  if (range === null) return false;
  const rest = `${text.slice(0, range.from)} ${text.slice(range.to)}`;
  return hasClock(rest) || (/[-‐-―−]/.test(rest) && /^[0-9\s:.apm]+$/i.test(text.slice(range.from, range.to)));
}

/** Whether the days of a table go on with a word that is no day, such as `Mo,wWe`. An `AM,` can be before them. */
const isCut = (text: string, days: { from: number; to: number }) =>
  /[a-ln-z]\s?[,/&]\s?$/i.test(text.slice(0, days.from)) || /^\s?[,/&]\s?[a-z]/i.test(text.slice(days.to));

/** A class from the cells of one row, with how sure the reading is, or null when the row has nothing of a class. */
export function buildRow(raw: RawRow, readDays: ReadDays = findDays): ParsedRow | null {
  const cell = (kind: ColumnKind) => dartTrim((raw.cells.get(kind) ?? '').replaceAll(cellBreak, ' ').replace(/\s+/g, ' '));
  const issues = new Set<RowIssue>();
  let timeText = raw.cells.get('daysTimes') ?? '';
  if (timeText === '') timeText = raw.cells.get('times') ?? '';
  if (timeText === '') timeText = [cell('start'), cell('end')].filter((clock) => clock !== '').join(' - ');
  const range = findTimeRange(timeText);
  const loneStart = range === null ? (findLoneTime(timeText)?.time ?? null) : null;
  if (range === null) issues.add('noTime');
  else if (range.certainty === 'guessed') issues.add('guessedTime');
  else if (range.certainty === 'repaired') issues.add('correctedText');
  const daysCell = cell('days');
  const daysMatch = daysCell !== '' ? readDays(daysCell) : readDays(timeText, range?.from ?? null);
  if (raw.guessedDays || (daysMatch && raw.checkDays?.(daysMatch.days))) issues.add('guessedDays');
  if (daysMatch === null) issues.add('noDays');
  else if (daysMatch.certainty === 'guessed' || (raw.structure === 'table' && isCut(daysCell || timeText, daysMatch))) issues.add('guessedDays');
  else if (daysMatch.certainty === 'repaired') issues.add('correctedText');
  const courseText = cell('course');
  const course = findCourse(courseText);
  if (course === null) issues.add('noCourse');
  else if (course.certainty === 'guessed' || raw.guessedCourse || !isSubject(course.code)) issues.add('guessedCourse');
  else if (course.certainty === 'repaired') issues.add('correctedText');
  if (range === null && daysMatch === null && course === null) return null;
  const componentCell = cell('component');
  let title = cell('title');
  let kind = componentCell;
  if (title === '' && course !== null) {
    // a table's course line has its title after the code, and the dash between them is often not read at all
    const after = courseText.substring(course.to);
    const found = details.exec(after);
    if (raw.structure === 'table' && found !== null && (found[1] === undefined || closestComponent(found[1]) !== null)) {
      if (kind === '') kind = found[1] ?? '';
    } else if (raw.structure === 'table') {
      title = dartTrim(after.replace(/^[\s-]+/, ''));
    } else {
      const m = /^\s*-\s+(\S.*)$/.exec(after);
      title = m === null ? '' : dartTrim(m[1]!);
    }
  }
  const titled = raw.structure === 'table' && kind === '' ? titleAndKind.exec(title) : null;
  if (titled !== null && closestComponent(titled[2]!) !== null) {
    title = titled[1]!;
    kind = titled[2]!;
  }
  // a class number and its section the phone read as one word ("2918301"): the number is the first five digits
  let section = sectionOfCell(cell('section')) ?? '';
  const fused = /^[0-9OolI|]{5}([0-9OolI|]{2}[A-Za-z]?)$/.exec(cell('nbr'));
  if (section === '' && fused !== null) {
    section = sectionOfCell(fused[1]!) ?? '';
    if (section !== '') issues.add('splitText');
  }
  let component = '';
  if (raw.structure === 'table') {
    component = closestComponent(kind) ?? findComponent(kind) ?? '';
    if (section === '') section = findSection(courseText) ?? '';
  } else {
    const both = findSectionAndComponent(componentCell);
    component = both?.component ?? findComponent(componentCell) ?? '';
    section = both?.section ?? findSection(componentCell) ?? '';
  }
  if (section === '' && course !== null) {
    section = /^\s*-\s*(\d{2}[A-Z]?)(?![0-9:])/.exec(courseText.substring(course.to))?.[1] ?? '';
  }
  // a table without a column for the room has it after the time
  const inTimes = raw.structure === 'table' && !raw.cells.has('room') && (raw.cells.has('daysTimes') || raw.cells.has('times')) && range !== null ? timeText.slice(range.to) : '';
  const room = cleanRoom(cell('room') || inTimes);
  // a footer can have one of these too
  if (raw.withoutClass && [daysMatch !== null, range !== null, room.length > 2].filter(Boolean).length < 2) return null;
  if (room === '') issues.add('noRoom');
  const dates = findDates(cell('dates'));
  if (dates.length < 2) issues.add('noDates');
  let lowest = 1.0;
  for (const t of raw.tokens) {
    if (t.confidence < lowest) lowest = t.confidence;
  }
  const isCutShort = needsNumber.test(room) || (raw.structure === 'table' && isMixed(timeText, range));
  // no class starts before seven in the morning
  if (lowest < unsureBelow || raw.displacedTime || raw.unsure || isCutShort || (range !== null && range.start < '07:00')) issues.add('unsureText');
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
