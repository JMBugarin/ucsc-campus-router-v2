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
    ['MW 1 2:40 PM - 3:45 PM', [0, 2], '14:40', '15:45'],
    ['MWI9:20 AM - 10:25 AM', [0, 2], '09:20', '10:25'],
    ['W17:10 PM - 8:45 PM', [2], '19:10', '20:45'],
    ['W12:00 PM - 1:05 PM', [2], '12:00', '13:05'],
    ['F7:10 PM - 8:45 PM', [4], '19:10', '20:45'],
    ['FRI 9:20 AM - 10:25 AM', [4], '09:20', '10:25'],
    ['M₩F 9:20 AM - 10:25 AM', [0, 2, 4], '09:20', '10:25'],
    ['TuTh[9:20 AM - 10:25 AM', [1, 3], '09:20', '10:25'],
    ['Thi4:00 PM - 5:05 PM', [3], '16:00', '17:05'],
    ['M|W]|11:40 AM - 1:15 PM', [0, 2], '11:40', '13:15'],
    ['T|IR[1:20 PM - 2:25 PM', [1, 3], '13:20', '14:25'],
    ['M | W | F | 1:20 PM - 2:25 PM', [0, 2, 4], '13:20', '14:25'],
    ['M+W+1:20 PM - 2:25 PM', [0, 2], '13:20', '14:25'],
    ['M/WI/F 7:10 PM - 8:45 PM', [0, 2, 4], '19:10', '20:45'],
    ['MO | WF | 9:20 AM - 10:25 AM', [2, 4], '09:20', '10:25'],
  ])('reads %s', (when, days, start, end) => {
    expect(card(when)).toEqual([['CSE 30', days, start, end, 'Kresge Acad 3201', false]])
  })

  it.each([
    ['SU, T. M 9:20 AM - 10:25 AM', [0]],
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

  it.each([
    ['- TBA', 'Oakes Acad 105', 'Oakes Acad 105'],
    ['e TBA', 'Oakes Acad 105', 'Oakes Acad 105'],
    ['- TBA', 'LIT 10', 'TBA'],
    ['- Online', 'Winter', 'Online'],
  ])('with `%s` after the time and `%s` below it is in %s', (end, below, room) => {
    expect(card(`MWF - 9:20 AM - 10:25 AM ${end}`, below)).toEqual([['CSE 30', [0, 2, 4], '09:20', '10:25', room, false]])
  })

  it('may be one line with bars', () => {
    const { rows } = parseSchedule(reading({ 60: 'CSE 30 | MWF | 9:20 AM - 10:25 AMI R Carson Acad 240' }))
    expect(rows.map((r) => [r.course, r.days, r.start, r.location])).toEqual([['CSE 30', [0, 2, 4], '09:20', 'R Carson Acad 240']])
  })

  it('keeps a 1 or an I that begins the room, unless the page has bars', () => {
    const rooms = (...rows: string[]) => parseSchedule(reading(...rows.flatMap((line) => [{ 60: 'CSE 30' }, { 60: line }]))).rows.map((r) => [r.location, needsReview(r)])
    for (const room of ['1 Main St Room 201', 'I Street Hall 5']) expect(rooms(`MWF 9:20 AM - 10:25 AM ${room}`)).toEqual([[room, false]])
    expect(rooms('MWF 9:20 AM - 10:25 AM 1 Oakes Acad 105', 'TuTh | 9:50 AM - 11:25 AM | Kresge Acad 3201')).toEqual([['Oakes Acad 105', true], ['Kresge Acad 3201', false]])
  })

  it('says that a 1 between the days and the time may be a bar', () => {
    const time = (...rows: string[]) => parseSchedule(reading(...rows.flatMap((when) => [{ 60: 'CSE 30' }, { 60: when }, { 60: 'Oakes Acad 105' }]))).rows.map((r) => [r.start, needsReview(r)])
    expect(time('MWF12:40 PM - 3:45 PM')).toEqual([['12:40', true]])
    expect(time('MWF12:40 PM - 3:45 PM', 'TuTh | 9:50 AM - 11:25 AM')).toEqual([['14:40', true], ['09:50', false]])
  })
})

describe('a table', () => {
  const table = (days: string, who: string) =>
    parseSchedule(reading({ 40: 'Course', 220: 'Days', 420: 'Instructor', 600: 'Time', 900: 'Room' }, { 40: 'CSE 30', 220: days, 420: who, 600: '9:20 AM - 10:25 AM', 900: 'Kresge Acad 3201' })).rows.map((r) => [r.days, r.location, needsReview(r)])

  it.each(['SU, T.', 'Lee, M.', 'M. Lee', 'T. Su', 'FR. Smith', 'Tu, F'])('keeps the instructor %s out of the days', (who) => {
    expect(table('MWF', who)).toEqual([[[0, 2, 4], 'Kresge Acad 3201', false]])
    expect(table('Tu Th', who)).toEqual([[[1, 3], 'Kresge Acad 3201', false]])
  })

  it('does not take a second reading of the same letter for a day', () => {
    const { rows } = parseSchedule(reading({ 40: 'Course', 360: 'Days', 600: 'Time' }, { 40: 'CSE 30', 356: 'TI', 360: 'F', 600: '9:20 AM - 10:25 AM' }))
    expect(rows.map((r) => r.days)).toEqual([[4]])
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

describe('days beside an instructor or room', () => {
  const time = '9:20 AM - 10:25 AM'
  it.each([
    [`${time} T R Carson, James`, [1], true],
    [`T Th, J. Carson, ${time}`, [1, 3], false],
    [`${time} TU TH 101 Thimann`, [1, 3], false],
    [`Smith, J. T. Th. ${time}`, [3], true],
    [`${time} T. R. Su, T.`, [1], true],
    [`${time} MWF, M. Su`, [0, 2, 4], true],
    [`Tu, W | ${time} | R. Carson`, [1, 2], true],
    [`${time} W | S. Moon`, [2], false],
    [`${time} Tu • F Garcia`, [1], false],
    [`${time} T R Carson Acad 240`, [1], true],
    [`${time} T, Th | S 12`, [1, 3], false],
    [`Tu, W | ${time} | FR 12`, [1, 2], true],
    [`${time} TH FR, F. R. Mohan`, [3, 4], true],
    [`Hu, T. W. T. Th. ${time}`, [3], true],
    [`${time} W · R. Patel`, [2], false],
    [`Tu, W ; ${time} ; FR 12`, [1, 2], true],
    [`Tu, W : ${time} : FR 12`, [1, 2], true],
    [`Tu, W @ ${time} @ FR 12`, [1, 2], true],
    [`Section M | W | ${time}`, [0, 2], true],
    [`${time} TUE | Sat Prep`, [1, 5], true],
    [`${time} Tue | Wed. Lab`, [1, 2], true],
    [`${time} M | R for Data`, [0, 3], true],
    [`The Sun ${time} MWF`, [6], true],
    [`Mo, F | ${time} | Dr. R. Lee`, [3], true],
    [`${time} We, W. Mo`, [0], true],
    [`R. Smith, M., ${time}`, [3], true],
    [`${time} Sa Su, J. Carson`, [5], true],
    [`${time} W S. Moon`, [2, 5], false],
    [`${time} T R Smith`, [1, 3], false],
    [`T. R. Su, T. ${time}`, [1], true],
    [`${time} Tu, W | Su Kim`, [6], true],
    [`Mo, F | ${time} | Th. Becker`, [3], true],
    [`TH 110; Th, F; ${time}`, [3], true],
    [`TuTh | We the People | ${time}`, [2], true],
    [`${time} We the People MWF`, [2], true],
    [`MWF | The Sun | ${time}`, [6], true],
    [`M 1/4/2027 - 3/12/2027 ${time}`, [0], false],
    [`Lec M | W | F ${time}`, [0, 2, 4], false],
    [`Reyes: M | W ${time}`, [0, 2], true],
    [`W | S. Moon ${time}`, [2], true],
    [`Fri Sat ${time}`, [4, 5], false],
    [`Fri/Sun ${time}`, [4, 6], false],
    [`Mon Thu Fri Sat ${time}`, [0, 3, 4, 5], false],
    [`MWF, J. Smith, ${time}`, [0, 2, 4], false],
    [`Mon Wed Fri, J. Smith, ${time}`, [0, 2, 4], false],
    [`TuTh J. Wei ${time}`, [1, 3], false],
    [`Section F1 ${time} TuTh`, [1, 3], false],
    [`MWF Room WI ${time}`, [0, 2, 4], false],
    [`MIT - ${time} - MWF`, [0, 2, 4], false],
    [`TI MWF ${time}`, [0, 2, 4], false],
    [`M RI ${time}`, [0], true],
    [`MI W ${time}`, [2], true],
    [`${time} TU TH SA 101A`, [1, 3], true],
    [`M W F 3 Thimann ${time}`, [0, 2, 4], false],
    [`${time}, M`, [0], false],
    [`${time} • Lecture T80: 01/04/2027 | Fri`, [4], false],
    ['TuTh Lab M1 10:20 AM - 11:25 AM', [1, 3], false],
    ['TuTh Media Theater M110: 12:00 PM - 1:05 PM', [1, 3], false],
    ['TuTh Media Theater M110;11 AM - 12:05 PM', [1, 3], true],
    ['9AM - 10AM M | W | F', [0, 2, 4], false],
    [`FRI, Kim, R., ${time}`, [4], true],
    [`${time} M | Tu, F.I Kresge 321`, [0], false],
    [`${time} MoI Fr`, [4], true],
    [`lWE/FR | ${time}`, [4], true],
    [`${time} Mo 1 We | Fr`, [0], true],
  ] as const)('%s', (text, days, review) => {
    const { rows } = parseSchedule(reading({ 60: 'CSE 30' }, { 60: text }, { 60: 'Classroom Unit 2' }))
    expect(rows.map((row) => [row.days, needsReview(row)])).toEqual([[days, review]])
  })

  it.each([
    ['TuTh | J. Wei| 11:40 AM - 1:15 PM', [1, 3], false],
    ['TuTh | J. Wei 11:40 AM - 1:15 PM', [2], true],
    ['Mori Wl 11:40 AM - 1:15 PM | TuTh', [2], true],
  ] as const)('%s on a page with bars', (text, days, review) => {
    const { rows } = parseSchedule(reading({ 60: 'MATH 19A' }, { 60: 'MWF | 9:20 AM - 10:25 AM' }, { 60: 'Thimann Lecture 003' }, { 60: 'CSE 30' }, { 60: text }, { 60: 'Classroom Unit 2' }))
    expect(rows.map((row) => [row.days, needsReview(row)])).toEqual([[[0, 2, 4], false], [days, review]])
  })
})
