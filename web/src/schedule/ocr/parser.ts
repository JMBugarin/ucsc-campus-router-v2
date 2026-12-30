import { closestComponent, cleanRoom, findComponent, findCourse, findDates, findDays, findLoneTime, findSection, findSectionAndComponent, findTimeRange, hasClock, isSubject, sectionOfCell } from './fields'
import { CELL_BREAK, straighten, tokensOf, typicalHeight, visualLines, type Token } from './layout'
import type { RecognizedText } from './recognized'
import { readLines } from './blockReader'
import { withSeparators } from './separators'
import { readTables, tabLine } from './tableReader'
import { readWeek } from './weekReader'
import { STRUCTURE_CERTAINTY, issueFactor, needsReview, type ColumnKind, type ParsedRow, type ParsedSchedule, type RawRow, type RowIssue } from './rows'

/** A recognition confidence below this is the reader saying it wasn't sure of the words. */
const UNSURE_BELOW = 0.45

/** What MyUCSC has after the code of a course: the section, the kind and the number of a class (`-01 LEC (20795)`). */
const DETAILS = /^[\s-]*(?:[0-9OolI|]{1,3}[A-Za-z]?)?\s*([A-Z]{3})?\s*(?:[([]?[0-9OolI|]{4,6}[\])]?)?$/
/** A title with the kind of class after it: `Intro Sociology (Lecture)`. */
const TITLE_AND_KIND = /^(.*\S)\s*\(([A-Za-z]{5,})\)?$/

/** A room that has a number after this name, such as `Crown Classroom 208` or `Soc Sci 2 075`. */
const NEEDS_NUMBER = /(?:\b(?:classroom|clrm|acad|engr|unit|annex)|\b(?:sci|engineering) [0-9])$/i

/** Whether the time of a row has words of another row: a clock is left over, or a dash that is not between the two clocks. */
function isMixed(text: string, range: { from: number; to: number } | null): boolean {
  if (!range) return false
  const rest = `${text.slice(0, range.from)} ${text.slice(range.to)}`
  return hasClock(rest) || (/[-‐-―−]/.test(rest) && /^[0-9\s:.apm]+$/i.test(text.slice(range.from, range.to)))
}

/** Whether the days of a table go on with a word that is no day, such as `Mo,wWe`. An `AM,` can be before them. */
const isCut = (text: string, days: { from: number; to: number }) => /[a-ln-z]\s?[,/&]\s?$/i.test(text.slice(0, days.from)) || /^\s?[,/&]\s?[a-z]/i.test(text.slice(days.to))

/** Reads the fields of one class from the text of its cells, or null if nothing in it looks like a class. */
export function buildRow(raw: RawRow): ParsedRow | null {
  const cell = (kind: ColumnKind) =>
    (raw.cells.get(kind) ?? '')
      .replaceAll(CELL_BREAK, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const issues = new Set<RowIssue>()

  let timeText = raw.cells.get('daysTimes') ?? ''
  if (!timeText) timeText = raw.cells.get('times') ?? ''
  if (!timeText) timeText = [cell('start'), cell('end')].filter(Boolean).join(' - ')
  const range = findTimeRange(timeText)
  const loneStart = range ? null : (findLoneTime(timeText)?.time ?? null)
  if (!range) issues.add('noTime')
  else if (range.certainty === 'guessed') issues.add('guessedTime')
  else if (range.certainty === 'repaired') issues.add('correctedText')

  const daysCell = cell('days')
  const daysMatch = daysCell ? findDays(daysCell) : findDays(timeText, range?.from ?? null)
  if (!daysMatch) issues.add('noDays')
  else if (raw.guessedDays || raw.checkDays?.(daysMatch.days) || daysMatch.certainty === 'guessed' || (raw.structure === 'table' && isCut(daysCell || timeText, daysMatch))) issues.add('guessedDays')
  else if (daysMatch.certainty === 'repaired') issues.add('correctedText')

  const courseText = cell('course')
  const course = findCourse(courseText)
  if (!course) issues.add('noCourse')
  else if (course.certainty === 'guessed' || raw.guessedCourse || !isSubject(course.code)) issues.add('guessedCourse')
  else if (course.certainty === 'repaired') issues.add('correctedText')
  if (!range && !daysMatch && !course) return null

  const componentCell = cell('component')
  let title = cell('title')
  let kind = componentCell
  if (!title && course) {
    // a table's course line has its title after the code, and the dash between them is often not read at all
    const after = courseText.slice(course.to)
    const details = raw.structure === 'table' ? DETAILS.exec(after) : null
    if (details && (!details[1] || closestComponent(details[1]))) kind ||= details[1] ?? ''
    else title = raw.structure === 'table' ? after.replace(/^[\s-]+/, '').trim() : (/^\s*-\s+(\S.*)$/.exec(after)?.[1]?.trim() ?? '')
  }
  const titled = raw.structure === 'table' && !kind ? TITLE_AND_KIND.exec(title) : null
  if (titled && closestComponent(titled[2])) [, title, kind] = titled

  // a class number and its section read as one word ("2918301"): the number is the first five digits
  let section = sectionOfCell(cell('section')) ?? ''
  const fused = /^[0-9OolI|]{5}([0-9OolI|]{2}[A-Za-z]?)$/.exec(cell('nbr'))
  if (!section && fused) {
    section = sectionOfCell(fused[1]) ?? ''
    if (section) issues.add('splitText')
  }

  let component = ''
  if (raw.structure === 'table') {
    component = closestComponent(kind) ?? findComponent(kind) ?? ''
    if (!section) section = findSection(courseText) ?? ''
  } else {
    const both = findSectionAndComponent(componentCell)
    component = both?.component ?? findComponent(componentCell) ?? ''
    section = both?.section ?? findSection(componentCell) ?? ''
  }
  if (!section && course) section = /^\s*-\s*(\d{2}[A-Z]?)(?![0-9:])/.exec(courseText.slice(course.to))?.[1] ?? ''

  // a table without a column for the room has it after the time
  const inTimes = raw.structure === 'table' && !raw.cells.has('room') && (raw.cells.has('daysTimes') || raw.cells.has('times')) && range ? timeText.slice(range.to) : ''
  const room = cleanRoom(cell('room') || inTimes)
  // a footer can have one of these too
  if (raw.withoutClass && [daysMatch, range, room.length > 2].filter(Boolean).length < 2) return null
  if (!room) issues.add('noRoom')

  const dates = findDates(cell('dates'))
  if (dates.length < 2) issues.add('noDates')

  const lowest = raw.tokens.reduce((m, t) => Math.min(m, t.confidence), 1)
  const isCutShort = NEEDS_NUMBER.test(room) || (raw.structure === 'table' && isMixed(timeText, range))
  // no class starts before seven in the morning
  if (lowest < UNSURE_BELOW || raw.displacedTime || raw.unsure || isCutShort || (range && range.start < '07:00')) issues.add('unsureText')

  let confidence = STRUCTURE_CERTAINTY[raw.structure]
  for (const issue of issues) confidence *= issueFactor(issue)
  return {
    course: course?.code ?? '',
    title,
    section,
    component,
    days: daysMatch?.days ?? [],
    start: range?.start ?? loneStart,
    end: range?.end ?? null,
    location: room,
    startDate: dates.length >= 2 ? dates[0] : null,
    endDate: dates.length >= 2 ? dates[1] : null,
    confidence,
    issues,
  }
}

const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
// A row whose days were not read is not known to repeat one that has days, so both stay. Without a course, rows on
// different days can be two classes.
const sameClass = (r: ParsedRow) => [r.course, r.section, r.component, r.start, r.end, loose(r.location), r.startDate, r.endDate, r.days.length > 0].join('|')

/** A class read twice is kept once, and a class listed with one row for each day is one class on several days. */
function mergeRepeats(rows: ParsedRow[], notes: string[], isSame = (a: ParsedRow, b: ParsedRow) => sameClass(a) === sameClass(b)): ParsedRow[] {
  const merged: ParsedRow[] = []
  let repeats = 0
  for (const row of rows) {
    const i = merged.findIndex((m) => isSame(m, row))
    if (i < 0) {
      merged.push(row)
      continue
    }
    const other = merged[i]
    if (row.days.length !== other.days.length && (!row.days.length || !other.days.length)) {
      const known = row.days.length ? row : other
      merged[i] = { ...known, confidence: Math.min(other.confidence, row.confidence), issues: new Set([...known.issues, 'guessedDays']) }
      continue
    }
    if (row.days.every((d) => other.days.includes(d))) repeats++
    else if (row.course && row.days.every((d) => !other.days.includes(d))) {
      const [section, component] = [other.section || row.section, other.component || row.component]
      merged[i] = { ...other, section, component, days: [...other.days, ...row.days].sort((a, b) => a - b), confidence: Math.min(other.confidence, row.confidence), issues: new Set([...other.issues, ...row.issues]) }
    } else merged.push(row)
  }
  if (repeats > 0) notes.push(`Skipped ${repeats === 1 ? 'a class' : `${repeats} classes`} that appeared more than once.`)
  return merged
}

const ask = (r: ParsedRow, issue: RowIssue = 'unsureText'): ParsedRow => (needsReview(r) ? r : { ...r, confidence: r.confidence * issueFactor(issue), issues: new Set([...r.issues, issue]) })

/** How many of the days, the start, the end, the room and the dates of `was` are the same in `r`. */
const shared = (r: ParsedRow, was: ParsedRow) =>
  [
    r.days.join() === was.days.join(),
    r.start === was.start,
    r.end === was.end,
    loose(r.location) === loose(was.location),
    was.startDate === null || (r.startDate === was.startDate && r.endDate === was.endDate),
  ].filter(Boolean).length

/** How many rows have days or a time. In a tilted photo a class can lose them to a row of its own. */
const timed = ({ rows }: ParsedSchedule) => rows.filter((r) => r.days.length > 0 || r.start !== null).length

/**
 * Uses the reading of the level words if it finds as many classes. No class of the other reading disappears, and one that is
 * complete there does not change without a mark. If the lines do not clearly show the slope, a class that only leveling
 * gives has a mark too.
 */
function settle(plain: ParsedSchedule, level: ParsedSchedule, clear: boolean): ParsedSchedule {
  const complete = plain.rows.filter((r) => !needsReview(r))
  if (timed(level) < timed(plain) || level.rows.filter((r) => !needsReview(r)).length < complete.length) return plain

  const rows = [...level.rows]
  const open = new Set(rows.keys())
  const take = (was: ParsedRow, least: number) => {
    let found: number | undefined
    for (const i of open) {
      if (rows[i].course !== was.course || shared(rows[i], was) < least) continue
      found = i
      least = shared(rows[i], was) + 1
    }
    if (found !== undefined) open.delete(found)
    return found
  }
  const changed = complete.filter((was) => take(was, 5) === undefined)
  if (!clear) for (const i of open) rows[i] = ask(rows[i])
  for (const was of changed) {
    const i = take(was, 0) ?? rows.length
    rows[i] = ask(rows[i] ?? was)
  }
  const found = (was: ParsedRow) => rows.some((r) => (was.start ? r.start === was.start && r.days.join() === was.days.join() : r.course === was.course))
  return { ...level, rows: [...rows, ...plain.rows.filter((was) => !found(was))] }
}

const courses = (rows: RawRow[]) => rows.filter((row) => buildRow(row)?.course).length

/** Turns text recognized in a picture of a class schedule into the classes it shows, each with how sure the reading is. */
export function parseSchedule(reading: RecognizedText): ParsedSchedule {
  const words = tokensOf(reading)
  if (!words.length) return { rows: [], notes: [], problem: 'noText' }
  const plain = readClasses(words, reading.width)
  const level = straighten(words)
  const result = level ? settle(plain, readClasses(level.words, reading.width), level.clear) : plain
  // Check the final room after leveling so the two readings still compare independently.
  const joinedRooms = /\b[A-Z]?\d{3,4}\s+[A-Za-z].*\b[A-Z]?\d{3,4}$/i
  return { ...result, rows: result.rows.map((r) => joinedRooms.test(r.location ?? '') ? ask(r) : r) }
}

function noteMissing(lines: ReturnType<typeof visualLines>, h: number, rows: ParsedRow[], notes: string[], allowed?: Set<Token>) {
  if (!rows.length) return
  const missing = new Set<string>()
  const tabs = tabLine(lines, h)
  for (const line of lines) {
    if (line === tabs) continue
    const { tokens } = line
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

function readClasses(tokens: Token[], pageWidth: number): ParsedSchedule {
  const h = typicalHeight(tokens)
  const lines = withSeparators(visualLines(tokens, h))
  const notes: string[] = []
  const courseWords = new Set(lines.flatMap((line) => line.tokens))
  let raw = readTables(lines, h, notes, courseWords)
  if (raw.every((row) => row.withoutClass)) {
    const read = readLines(lines, h, notes)
    if (courses(read) > courses(raw) || !raw.some(buildRow)) {
      for (const line of lines) for (const token of line.tokens) courseWords.add(token)
      const seen = new Set(read.flatMap((row) => row.tokens))
      raw = [...read, ...raw.filter((row) => !row.tokens.some((t) => seen.has(t)))]
    }
  }
  for (const [i, row] of raw.entries()) {
    const next = raw[i + 1]
    if (!next || buildRow(row) || hasClock(row.tokens.map((t) => t.text).join(' '))) continue
    const parsed = buildRow(next)
    if (parsed && !parsed.issues.has('noDays')) next.guessedDays = true
  }
  const rows = raw.map(buildRow).filter((r): r is ParsedRow => r !== null)
  for (const row of raw.filter((r) => !buildRow(r))) {
    const text = row.tokens.map((t) => t.text).join(' ')
    if (row.withoutClass || hasClock(text)) notes.push(`Couldn't read a row starting "${text.slice(0, 50)}".`)
  }
  const merged = mergeRepeats(rows, notes)
  noteMissing(lines, h, merged, notes, courseWords)
  if (merged.some((r) => !needsReview(r))) return { rows: merged, notes, problem: null }
  const week = readWeekClasses(tokens, h, pageWidth)
  const list: ParsedSchedule = { rows: merged, notes, problem: merged.length ? null : 'noClasses' }
  const more = fullRows(week) - fullRows(list) || timedRows(week) - timedRows(list)
  if (more <= 0) return list
  // a course outside the blocks stays
  const combined = [...week.rows, ...merged.filter((r) => r.course && !week.rows.some((w) => w.course === r.course))]
  const weekNotes = [...week.notes]
  noteMissing(lines, h, combined, weekNotes)
  return { ...week, rows: combined, notes: weekNotes }
}

const timedRows = ({ rows }: Pick<ParsedSchedule, 'rows'>) => rows.filter((r) => r.course && r.start !== null && r.end !== null).length

/** How many rows have a course, days and a time. */
export const fullRows = ({ rows }: ParsedSchedule) => timedRows({ rows: rows.filter((r) => r.days.length > 0) })

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))

/**
 * A week view has a class once for each of its days, so a block that was not read leaves a day out. A class of an hour is
 * usually on three days and one of an hour and a half on two. With fewer days the student has to check them.
 */
function daysCanBeMissing({ days, start, end }: ParsedRow): boolean {
  if (!start || !end) return false
  const length = minutes(end) - minutes(start)
  return days.length < (length > 100 ? 1 : length > 70 ? 2 : 3)
}

/** Reads the classes of a week view. Two blocks with one difference can be one class with a misread word. */
function readWeekClasses(tokens: Token[], h: number, pageWidth: number): ParsedSchedule {
  const notes: string[] = []
  const parts = (r: ParsedRow) => [r.course, r.start, r.end, loose(r.location)]
  const common = (a: ParsedRow, b: ParsedRow) => parts(a).filter((p, i) => p === parts(b)[i]).length
  const differ = (a: string, b: string) => a !== '' && b !== '' && a !== b
  const read = readWeek(tokens, h, notes, pageWidth).map(buildRow).filter((r): r is ParsedRow => r !== null)
  const rows = mergeRepeats(read, notes, (a, b) => common(a, b) === 4 && !differ(a.section, b.section) && !differ(a.component, b.component))
  const checked = (r: ParsedRow) => (daysCanBeMissing(r) ? ask(r, 'guessedDays') : rows.some((o) => common(o, r) === 3) ? ask(r) : r)
  return { rows: rows.map(checked), notes, problem: null }
}
