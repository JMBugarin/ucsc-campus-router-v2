import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { parseSchedule } from '../src/schedule/ocr/parser'
import { readingFromJson } from '../src/schedule/ocr/recognized'
import { needsReview } from '../src/schedule/ocr/rows'
import { findDays, findTimeRange, findCourse, cleanRoom, sectionOfCell } from '../src/schedule/ocr/fields'

const DIR = '../mobile/src/test/fixtures/ocr'
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => ({ name: f.replace('.json', ''), ...(JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as { about: string; reading: unknown; expected: { problem: string | null; notes: string[]; rows: Record<string, unknown>[] } }) }))

describe('readings the phone really returned, read the way the app reads them', () => {
  it('has the recorded fixtures', () => expect(fixtures.length).toBeGreaterThanOrEqual(20))
  for (const f of fixtures) {
    it(`${f.name}: ${f.about}`, () => {
      const result = parseSchedule(readingFromJson(f.reading))
      expect(result.problem).toBe(f.expected.problem)
      expect(result.notes).toEqual(f.expected.notes)
      expect(result.rows).toHaveLength(f.expected.rows.length)
      result.rows.forEach((got, i) => {
        const w = f.expected.rows[i]
        const pick = { course: got.course, title: got.title, section: got.section, component: got.component, days: got.days, start: got.start, end: got.end, location: got.location, startDate: got.startDate, endDate: got.endDate }
        expect(pick, `row ${i}`).toEqual(Object.fromEntries(Object.keys(pick).map((k) => [k, w[k]])))
        expect([...got.issues].sort(), `issues of row ${i}`).toEqual(w.issues)
        expect(needsReview(got), `review of row ${i}`).toBe(w.needsReview)
        expect(got.confidence).toBeGreaterThanOrEqual(0)
        expect(got.confidence).toBeLessThanOrEqual(1)
      })
    })
  }
})

/** A reading of rows of cells: the text that starts at each x. */
const reading = (...rows: Record<number, string>[]) =>
  readingFromJson({
    width: 1200,
    height: 1600,
    lines: rows.map((cells, row) => {
      const words = Object.entries(cells).flatMap(([x, text]) => {
        let at = Number(x)
        return text.split(' ').filter(Boolean).map((w) => {
          const word = { text: w, x: at / 1200, y: (100 + 60 * row) / 1600, w: (w.length * 12) / 1200, h: 24 / 1600 }
          at += (w.length + 1) * 12
          return word
        })
      })
      const last = words[words.length - 1]
      return { text: words.map((w) => w.text).join(' '), x: words[0].x, y: words[0].y, w: last.x + last.w - words[0].x, h: 24 / 1600, words }
    }),
  })

describe('rows', () => {
  it('without days are kept beside the same class with days', () => {
    const rowsOf = (...cells: string[]) => parseSchedule(reading(...cells.map((d) => ({ 40: 'ART 20', 250: d, 520: '1:20 PM - 2:25 PM', 900: 'BE 152' })))).rows
    expect(rowsOf('MWF', '').map((r) => r.days)).toEqual([[0, 2, 4], []])
    expect(rowsOf('', 'Mo', 'We').map((r) => r.days)).toEqual([[], [0, 2]])
    expect(rowsOf('MWF', 'MWF').map((r) => r.days)).toEqual([[0, 2, 4]])
  })
})

describe('a card', () => {
  const card = (when: string, room = 'Kresge Acad 3201') => parseSchedule(reading({ 60: 'CSE 30' }, { 60: when }, { 60: room })).rows.map((r) => [r.course, r.days, r.start, r.end, r.location, needsReview(r)])

  it.each([
    ['MWF|9:20 AM - 10:25 AM', [0, 2, 4], '09:20', '10:25'],
    ['FRI 9:20 AM - 10:25 AM', [4], '09:20', '10:25'],
    ['M₩F 9:20 AM - 10:25 AM', [0, 2, 4], '09:20', '10:25'],
    ['M | W | F | 1:20 PM - 2:25 PM', [0, 2, 4], '13:20', '14:25'],
    ['MO | WF | 9:20 AM - 10:25 AM', [2, 4], '09:20', '10:25'],
    ['SU, T. M 9:20 AM - 10:25 AM', [0], '09:20', '10:25'],
  ])('reads %s', (when, days, start, end) => {
    expect(card(when)).toEqual([['CSE 30', days, start, end, 'Kresge Acad 3201', false]])
  })

  it.each([
    ['MWE 9:20 AM - 10:25 AM', [0, 2, 4]],
    ['MO TuTh 9:20 AM - 10:25 AM', [1, 3]],
    ['M WF 9:20 AM - 10:25 AM', [0, 2, 4]],
    ['M - F 9:20 AM - 10:25 AM', [0, 1, 2, 3, 4]],
    ['Tu -Th 9:20 AM - 10:25 AM', [1, 2, 3]],
  ])('reads %s, to be checked', (when, days) => {
    expect(card(when).map((r) => [r[1], r[5]])).toEqual([[days, true]])
  })

  it.each(['•', '-', '.', '+', '«', 'e', 'e¢'])('has a room without the %s before it', (glyph) => {
    expect(card('MWF 9:20 AM - 10:25 AM', `${glyph} Oakes Acad 105`)).toEqual([['CSE 30', [0, 2, 4], '09:20', '10:25', 'Oakes Acad 105', false]])
  })
})

describe('a table', () => {
  const table = (days: string, who: string) =>
    parseSchedule(reading({ 40: 'Course', 220: 'Days', 420: 'Instructor', 600: 'Time', 900: 'Room' }, { 40: 'CSE 30', 220: days, 420: who, 600: '9:20 AM - 10:25 AM', 900: 'Kresge Acad 3201' })).rows.map((r) => [r.days, r.location, needsReview(r)])

  it.each(['SU, T.', 'Lee, M.', 'M. Lee', 'Tu, F'])('keeps the instructor %s out of the days', (who) => {
    expect(table('MWF', who)).toEqual([[[0, 2, 4], 'Kresge Acad 3201', false]])
    expect(table('Tu Th', who)).toEqual([[[1, 3], 'Kresge Acad 3201', false]])
  })

  it.each(['M, W, F', 'Mon, Wed, and Fri', 'M | W | F', 'M W F'])('keeps %s whole left of its heading', (days) => {
    const { rows } = parseSchedule(reading({ 40: 'Course', 360: 'Days', 600: 'Time' }, { 40: 'CSE 30', 300: days, 600: '9:20 AM - 10:25 AM' }))
    expect(rows.map((r) => [r.title, r.days, needsReview(r)])).toEqual([['', [0, 2, 4], false]])
  })
})

describe('field readers', () => {
  it('read times, days, courses, rooms and sections as the app does', () => {
    expect(findTimeRange('MWF 1:20-2:25 PM')).toMatchObject({ start: '13:20', end: '14:25' })
    expect(findTimeRange('8:00AM - 9:05AM')).toMatchObject({ start: '08:00', end: '09:05', certainty: 'exact' })
    expect(findTimeRange('1:20 - 2:25')).toMatchObject({ start: '13:20', end: '14:25', certainty: 'guessed' })
    expect(findDays('TuTh')?.days).toEqual([1, 3])
    expect(findDays('Mon, Wea, Fri')?.days).toEqual([0, 2, 4])
    expect(findCourse('CSE 2O')?.code).toBe('CSE 20')
    expect(cleanRoom('• Room: J Baskin Engr 152,')).toBe('J Baskin Engr 152')
    expect(sectionOfCell('O1A')).toBe('01A')
  })
})
