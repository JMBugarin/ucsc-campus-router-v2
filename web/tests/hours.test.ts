import { expect, it } from 'vitest'
import { hoursAt, isSnapshot, type Hours, type Snapshot } from '../src/data/hours'
import bundled from '../public/data/hours.json'

const place: Hours = { source: 'https://dining.ucsc.edu/', provider: 'UCSC Dining', exceptions: {}, week: Array(7).fill([[420, 720], [780, 1200]]) }
const data: Snapshot = { read: '2026-01-01', through: '2026-12-31', places: { cafe: place } }
const at = (time: string, h = place) => hoursAt({ ...data, places: { cafe: h } }, 'cafe', new Date(time))?.text
it('validates the bundle and rejects damaged or unsafe data', () => {
  expect(isSnapshot(bundled)).toBe(true)
  for (const bad of [null, {}, { ...data, places: { cafe: { ...place, week: [] } } },
    { ...data, places: { cafe: { ...place, menu: 'javascript:bad' } } }]) expect(isSnapshot(bad)).toBe(false)
})
it('uses Pacific hours across both daylight changes', () => {
  for (const time of ['2026-03-08T14:00Z', '2026-11-01T15:00Z']) expect(at(time)).toBe('Open until 12 PM')
  expect(at('2026-11-01T19:00Z')).toBe('Closes soon, 12 PM')
  expect(at('2026-11-01T20:00Z')).toBe('Closed, opens 1 PM')
  expect(at('2026-11-02T04:00Z')).toBe('Closed, opens 7 AM tomorrow')
})
it('carries overnight service unless an exception overrides it', () => {
  const h: Hours = { ...place, week: Array(7).fill([[1200, 1560]]) }
  expect(at('2026-02-04T08:30Z', h)).toBe('Open until 2 AM')
  expect(at('2026-02-04T08:30Z', { ...h, exceptions: { '2026-02-04': [] } })).toBe('Closed, opens 8 PM tomorrow')
})
it('gives dated hours precedence and never fills gaps during a break', () => {
  const h: Hours = { ...place, notice: { name: 'winter break', start: '2026-12-16', end: '2026-12-20' },
    exceptions: { '2026-12-16': [], '2026-12-17': [[480, 960]] } }
  expect(at('2026-12-15T18:00Z', h)).toBe('Open until 12 PM')
  expect(at('2026-12-16T18:00Z', h)).toBe('Closed for winter break')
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
