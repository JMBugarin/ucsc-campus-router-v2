import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { clockText, departures, upcoming, shiftDay, pacificClock, serviceRuns, signAt, previousDay, stopsNamed, type TransitData } from '../src/transit/schedule'
import { parseFeed, delayAt } from '../src/transit/realtime'
import { goesToCampus, wednesdayAt } from './season'

const data: TransitData = JSON.parse(readFileSync('public/data/transit.json', 'utf8'))
const fixture = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}.pb`))

describe('schedule', () => {
  it('reads Pacific time whatever the machine zone', () => {
    // 2026-11-02 18:30 UTC is 10:30 in Santa Cruz (PST, UTC-8)
    const c = pacificClock(new Date('2026-11-02T18:30:00Z'))
    expect(c).toEqual({ date: '20261102', secs: 10 * 3600 + 30 * 60, dow: 0 })
  })
  it('steps back a day across a month end', () => {
    expect(previousDay({ date: '20261201', secs: 0, dow: 1 }).date).toBe('20261130')
  })
  it('lists the next departures in order from the real feed', () => {
    const now = pacificClock(new Date(wednesdayAt('10:00')))
    const sci = data.stops.flatMap((s, i) => (s.name === 'Science Hill' ? [i] : []))
    const deps = departures(data, sci, now, 6)
    expect(deps.length).toBeGreaterThan(3)
    for (let i = 1; i < deps.length; i++) expect(deps[i].secs).toBeGreaterThanOrEqual(deps[i - 1].secs)
    expect(deps[0].secs).toBeGreaterThanOrEqual(now.secs)
    expect(serviceRuns(data, deps[0].trip.s, now)).toBe(true)
  })
  it('names where the bus goes from this stop on, which changes at Science Hill', () => {
    const now = { ...pacificClock(new Date(wednesdayAt('10:00'))), secs: 0 }
    const toCampus = (stop: string) => departures(data, stopsNamed(data, stop), now, 1000).map((d) => goesToCampus(signAt(data, d)))
    expect(toCampus('Kerr Hall')).toContain(true)
    expect(toCampus('Science Hill').length).toBeGreaterThan(20)
    expect(toCampus('Science Hill')).not.toContain(true)
    // both ways stop here
    expect(new Set(toCampus('Kresge College'))).toEqual(new Set([true, false]))
  })
  it('falls back to the one sign of the trip in an older file', () => {
    const { signs: _, ...rest } = data
    const old = { ...rest, trips: data.trips.map((t) => ({ ...t, t: t.t.map(([stop, secs]): [number, number] => [stop, secs]) })) }
    const [d] = departures(old, stopsNamed(old, 'Science Hill'), pacificClock(new Date(wednesdayAt('10:00'))))
    expect(signAt(old, d)).toBe(d.trip.h)
  })
  it('has no weekday service on a service exception that removes it', () => {
    const del = data.services.find((s) => s.del.length)
    if (del) expect(serviceRuns(data, data.services.indexOf(del), { date: del.del[0], secs: 0, dow: 0 })).toBe(false)
  })
})

describe('next service', () => {
  it('moves to the next running day when today has no more buses', () => {
    const sat = shiftDay(pacificClock(new Date(wednesdayAt('23:50'))), 3)
    const sci = data.stops.flatMap((s, i) => (s.name === 'Science Hill' ? [i] : []))
    const r = upcoming(data, sci, sat)
    expect(r.list.length).toBeGreaterThan(0)
    if (!r.today) expect(r.day.date > sat.date).toBe(true)
  })
  /** One stop with buses that run every day, named by their time. */
  const daily = (...times: string[]): TransitData => ({
    attribution: '',
    feed: { version: '', start: '20270101', end: '20271231' },
    stops: [{ id: 's', name: 'S', full: 'S', lat: 0, lon: 0 }],
    routes: {},
    services: [{ d: [1, 1, 1, 1, 1, 1, 1], a: '20270101', z: '20271231', add: [], del: [] }],
    trips: times.map((i) => ({ i, r: '18', h: '', s: 0, t: [[0, +i.slice(0, 2) * 3600 + +i.slice(3) * 60]] })),
  })
  it('keeps a late bus until it comes, and drops one that left early', () => {
    const at10 = { date: '20270106', secs: 36_000, dow: 2 }
    const list = (late: Record<string, number>) => upcoming(daily('09:50', '10:05', '10:15'), [0], at10, 8, (d) => late[d.trip.i] ?? null).list.map((d) => d.trip.i)
    expect(list({})).toEqual(['10:05', '10:15'])
    expect(list({ '09:50': 599 })).toEqual(['10:05', '10:15'])
    expect(list({ '09:50': 600 })).toEqual(['09:50', '10:05', '10:15'])
    expect(list({ '09:50': 1300 })).toEqual(['10:05', '09:50', '10:15'])
    expect(list({ '10:05': -301 })).toEqual(['10:15'])
    expect(list({ '09:50': 599 + 3 * 3600 })).toEqual(['10:05', '10:15', '09:50'])
    // three hours and ten minutes late, one second before it comes
    const early = upcoming(daily('06:50', '10:05'), [0], at10, 8, (d) => (d.trip.i === '06:50' ? 11_401 : null))
    expect(early.list.map((d) => d.trip.i)).toEqual(['06:50', '10:05'])
  })
  it('lists the buses of the evening before after midnight, late ones too', () => {
    const { list } = upcoming(daily('23:50', '24:20'), [0], { date: '20270106', secs: 300, dow: 2 }, 8, (d) => (d.secs < 0 ? 1200 : null))
    expect(list.map((d) => [clockText(d.secs), d.secs])).toEqual([['11:50 PM', -600], ['12:20 AM', 1200], ['11:50 PM', 85_800], ['12:20 AM', 87_600]])
  })
  it('shifts dates and weekdays together', () => {
    expect(shiftDay({ date: '20261231', secs: 0, dow: 3 }, 2)).toEqual({ date: '20270102', secs: 0, dow: 5 })
  })
})

describe('GTFS realtime decoding (feeds recorded from rt.scmetro.org)', () => {
  it('decodes trip updates with stop delays', () => {
    const f = parseFeed(fixture('trips'))
    expect(f.timestamp).toBeGreaterThan(1.7e9)
    expect(f.trips.length).toBeGreaterThan(5)
    const withStops = f.trips.find((t) => t.updates.length)
    expect(withStops?.tripId).toBeTruthy()
    expect(typeof withStops!.updates[0].stop).toBe('string')
    expect(delayAt(withStops, withStops!.updates[0].stop!)).not.toBeUndefined()
  })
  it('decodes vehicle positions inside Santa Cruz County', () => {
    const f = parseFeed(fixture('vehicles'))
    expect(f.vehicles.length).toBeGreaterThan(0)
    for (const v of f.vehicles) {
      expect(v.lat).toBeGreaterThan(36.5)
      expect(v.lat).toBeLessThan(37.5)
      expect(v.lon).toBeGreaterThan(-122.5)
      expect(v.lon).toBeLessThan(-121.5)
    }
  })
  it('decodes alerts', () => {
    const f = parseFeed(fixture('alerts'))
    expect(f.alerts.length).toBeGreaterThan(0)
    expect(f.alerts[0].header.length).toBeGreaterThan(3)
  })
})
