import { expect, it } from 'vitest'
import { hoursAt, isSnapshot, newestHours, type Hours, type Snapshot } from '../src/data/hours'
import bundled from '../public/data/hours.json'

const place: Hours = { source: 'https://dining.ucsc.edu/', provider: 'UCSC Dining', exceptions: {}, week: Array(7).fill([[420, 720], [780, 1200]]) }
const data: Snapshot = { read: '2026-01-01', through: '2026-12-31', places: { cafe: place } }
const at = (time: string, h = place) => hoursAt({ ...data, places: { cafe: h } }, 'cafe', new Date(time))?.text
it('validates the bundle and rejects damaged or unsafe data', () => {
  expect(isSnapshot(bundled)).toBe(true)
  for (const bad of [null, {}, { ...data, places: { cafe: { ...place, week: [] } } },
    { ...data, places: { cafe: { ...place, menu: 'javascript:bad' } } }, { ...data, places: { cafe: { ...place, menu: 'https://order.toasttab.com/online/other' } } },
    { ...data, places: { cafe: { ...place, menu: 'https://order.toasttab.com/online/iveta-campus/../other' } } },
    { ...data, places: { cafe: { ...place, read: '2099-01-01' } } }, { ...data, places: { cafe: { ...place, read: '' } } },
    { ...data, places: { cafe: { ...place, through: '2025-12-31' } } }]) expect(isSnapshot(bad)).toBe(false)
})
it('uses Pacific hours across both daylight changes', () => {
  for (const time of ['2026-03-08T14:00Z', '2026-11-01T15:00Z']) expect(at(time)).toBe('Open until 12 PM')
  expect(at('2026-11-01T19:00Z')).toBe('Closes soon, 12 PM')
  expect(at('2026-11-01T20:00Z')).toBe('Closed, opens 1 PM')
  expect(at('2026-11-02T04:00Z')).toBe('Closed, opens 7 AM tomorrow')
})
it('carries overnight service into a day with other hours', () => {
  const h: Hours = { ...place, week: Array(7).fill([[1200, 1560]]) }
  expect(at('2026-02-04T08:30Z', h)).toBe('Open until 2 AM')
  expect(at('2026-02-04T08:30Z', { ...h, exceptions: { '2026-02-04': [] } })).toBe('Open until 2 AM')
  expect(at('2026-02-04T08:30Z', { ...h, exceptions: { '2026-02-04': null } })).toBe('Open until 2 AM')
  expect(at('2026-02-04T10:30Z', { ...h, exceptions: { '2026-02-04': [] } })).toBe('Closed, opens 8 PM tomorrow')
  expect(at('2026-02-04T08:30Z', { ...h, exceptions: { '2026-02-03': [] } })).toBe('Closed, opens 8 PM')
})
it('gives dated hours precedence and never fills gaps during a break', () => {
  const h: Hours = { ...place, notice: { name: 'winter break', start: '2026-12-16', end: '2026-12-20' },
    exceptions: { '2026-12-16': [], '2026-12-17': [[480, 960]] } }
  expect(at('2026-12-15T18:00Z', h)).toBe('Open until 12 PM')
  expect(at('2026-12-16T18:00Z', h)).toBe('Closed, opens 8 AM tomorrow')
  const shut = { ...h, exceptions: Object.fromEntries([16, 17, 18, 19, 20].map(d => ['2026-12-' + d, []])) }
  expect(at('2026-12-16T18:00Z', shut)).toBe('Closed for winter break')
  expect(at('2026-12-20T18:00Z', shut)).toBe('Closed, opens 7 AM tomorrow')
  expect(at('2026-12-17T18:00Z', h)).toBe('Open until 4 PM')
  expect(at('2026-12-18T18:00Z', h)).toBe('Check hours')
  expect(at('2027-01-01T18:00Z')).toBe('Check hours')
  expect(at('2026-12-15T18:00Z', { ...place, closed: true })).toBe('Temporarily closed')
  expect(hoursAt(data, 'other', new Date())).toBeNull()
})

it('warns only when an open place is closed at arrival', async () => {
  const { statusAt, initialHours } = await import('../src/data/placeHours')
  const id = 'test-cafe'
  initialHours.places[id] = { ...place, week: Array(7).fill([[420, 720]]) }
  try {
    const day = initialHours.read
    const start = new Date(day + 'T17:50Z')
    const arrival = new Date(day + 'T20:00Z')
    expect(statusAt(id, arrival, start)?.text).toBe('Closes before you arrive')
    expect(statusAt(id, start, start)?.text).toContain('Open until')
    expect(statusAt('missing', arrival)).toBeNull()
  } finally {
    delete initialHours.places[id]
  }
})

it('does not substitute regular hours for an explicitly unknown date', () => {
  expect(at('2026-12-15T18:00Z', { ...place, exceptions: { '2026-12-15': null } })).toBe('Check hours')
})

it('follows a place that stays open through midnight in finals week', () => {
  const h: Hours = { ...place, week: Array(7).fill(null), notice: { name: 'finals week', start: '2026-12-07', end: '2026-12-11' },
    exceptions: { '2026-12-07': [[450, 1440]], '2026-12-08': [[0, 1440]], '2026-12-09': [[0, 1200]], '2026-12-10': [[450, 1440]], '2026-12-11': [[0, 120]] } }
  expect(at('2026-12-08T07:30Z', h)).toBe('Open until 8 PM Wednesday')
  expect(at('2026-12-08T18:00Z', h)).toBe('Open until 8 PM tomorrow')
  expect(at('2026-12-10T03:30Z', h)).toBe('Closes soon, 8 PM')
  expect(at('2026-12-11T07:30Z', h)).toBe('Open until 2 AM')
  expect(at('2026-12-08T18:00Z', { ...place, week: Array(7).fill([[0, 1440]]) })).toBe('Open 24 hours')
  expect(hoursAt({ ...data, places: { cafe: h } }, 'cafe', new Date('2026-12-08T18:00Z'))?.today).toBe('Open 24 hours')
})
it('goes on from last night into a day that never closes', () => {
  const h: Hours = { ...place, week: [[[1200, 1560]], [[1200, 1560]], [[1200, 1560]], [], [], [], []], exceptions: { '2027-01-05': [[0, 1440]] } }
  const status = (time: string, of = h) => hoursAt({ read: '2027-01-04', through: '2027-01-17', places: { cafe: of } }, 'cafe', new Date(time))
  expect(status('2027-01-05T08:30Z')).toMatchObject({ text: 'Open until 12 AM', today: 'Open 24 hours' })
  expect(status('2027-01-05T05:00Z')?.text).toBe('Open until 12 AM Wednesday')
  expect(status('2027-01-06T07:30Z')?.text).toBe('Closes soon, 12 AM')
  expect(status('2027-01-05T08:30Z', { ...h, exceptions: { '2027-01-05': [[60, 300], [240, 480]] } })?.text).toBe('Open until 8 AM')
})
it('says nothing after the last day that was read, also about the night before', () => {
  const h: Hours = { ...place, week: Array(7).fill([[1200, 1560]]), through: '2027-01-04' }
  const status = (time: string) => hoursAt({ read: '2027-01-04', through: '2027-01-17', places: { cafe: h } }, 'cafe', new Date(time))
  expect(status('2027-01-05T07:00Z')?.text).toBe('Open until 2 AM')
  expect(status('2027-01-05T08:30Z')).toMatchObject({ text: 'Check hours', today: 'Check hours' })
})
it('names the reopening day on a weekend that is always closed', () => {
  const h: Hours = { ...place, week: [...Array(5).fill([[420, 720]]), [], []], notice: { name: 'finals week', start: '2026-12-07', end: '2026-12-12' },
    exceptions: { '2026-12-12': [] } }
  expect(at('2026-12-12T18:00Z', h)).toBe('Closed, opens 7 AM Monday')
  expect(at('2026-12-14T21:00Z', { ...place, week: [[[420, 720]], [], [], [], [], [], []] })).toBe('Closed, opens 7 AM next Monday')
})
it('keeps the read date and the end of an entry that an older read left', () => {
  const kept = { ...place, read: '2026-02-01', through: '2026-02-14' }
  const snapshot = { read: '2026-02-10', through: '2026-02-23', places: { kept, cafe: place } }
  const status = (id: string, time: string) => hoursAt(snapshot, id, new Date(time))
  expect(status('kept', '2026-02-14T18:00Z')).toMatchObject({ text: 'Open until 12 PM', credit: 'Hours from UCSC Dining, read Feb 1' })
  expect(status('kept', '2026-02-15T18:00Z')?.text).toBe('Check hours')
  expect(status('cafe', '2026-02-15T18:00Z')).toMatchObject({ text: 'Open until 12 PM', credit: 'Hours from UCSC Dining, read Feb 10' })
  expect(isSnapshot(snapshot)).toBe(true)
  expect(isSnapshot({ ...snapshot, places: { kept: { ...kept, read: 'soon' } } })).toBe(false)
})
it('takes each place from the snapshot that read it last', () => {
  const base = { read: '2026-02-10', through: '2026-02-23', places: { a: place, b: place, c: place } }
  const other = { read: '2026-02-12', through: '2026-02-25', places: { a: { ...place, closed: true }, b: { ...place, closed: true, read: '2026-02-01', through: '2026-02-14' }, x: place } }
  const merged = newestHours(base, other)
  expect(merged).toMatchObject({ read: '2026-02-12', through: '2026-02-25', places: { a: { closed: true, read: '2026-02-12' }, b: { read: '2026-02-10', through: '2026-02-23' }, c: { read: '2026-02-10' } } })
  expect(Object.keys(merged.places)).toEqual(['a', 'b', 'c'])
  expect(merged.places.b!.closed).toBeUndefined()
  expect(isSnapshot(merged)).toBe(true)
})

it('follows overlapping hours in either order, including multiple overnight periods', () => {
  const h: Hours = { ...place, week: [[[1200, 1560]], [[240, 480], [60, 300]], [], [], [], [], []] }
  expect(at('2026-12-08T08:30Z', h)).toBe('Open until 8 AM')
  expect(at('2026-12-08T08:30Z', { ...h, exceptions: { '2026-12-08': [[60, 300], [240, 480]] } })).toBe('Open until 8 AM')
  expect(at('2026-12-08T08:30Z', { ...h, exceptions: { '2026-12-07': [[1200, 1560], [1260, 1980]] } })).toBe('Open until 9 AM')
  expect(at('2026-12-08T08:30Z', { ...h, exceptions: { '2026-12-07': [] } })).toBe('Closed, opens 1 AM')
})

it('reserves the exact Ivéta menu for its place', () => {
  const id = 'cafe-iveta-n395037306'
  const iveta = bundled.places[id]
  const valid = (key: string, menu?: string) => isSnapshot({ ...bundled, places: { [key]: { ...iveta, menu } } })
  expect(valid(id)).toBe(true)
  expect(valid(id, 'https://dining.ucsc.edu/locations-hours/oakes-cafe/')).toBe(false)
  expect(valid(id, '')).toBe(false)
  expect(valid('cafe', iveta.menu)).toBe(false)
})
