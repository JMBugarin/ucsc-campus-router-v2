import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { readLiveSpeeds, speedFactorFrom, type Live, type LiveSpeeds, type TrafficFile } from '../src/routing/traffic'

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const real: TrafficFile = json('../public/data/traffic.json')
const cases: { id: string; ref: string; lat: number; lng: number; bearing: number; now: string; measured: string; mph: number; at: string; factor: number; average: number }[] = json('./fixtures/traffic_cases.json')

const day = (at8: number, other = 100) => Array.from({ length: 96 }, (_, q) => (q === 32 ? at8 : other))
const file: TrafficFile = {
  source: '',
  days: ['2026-11-01', '2026-12-14'],
  fadeMinutes: 60,
  holidays: ['2027-01-18'],
  stations: [
    { id: 'west', ref: '1', lat: 36.98, lng: -121.95, bearing: 270, free: 60, average: [day(50), day(80), day(100)] },
    { id: 'east', ref: '1', lat: 36.9801, lng: -121.95, bearing: 90, free: 60, average: [day(25), day(80), day(100)] },
  ],
}
const west = { ref: 'CA 1', lat: 36.98, lng: -121.95, bearing: 270 }
const usual = speedFactorFrom(file)
const winter = new Date('2027-01-12T16:05:00Z') // Tuesday 08:05 PST
const minutes = (d: Date, n: number) => new Date(d.getTime() + n * 60_000)
const live = (speeds: Record<string, number>, late = 0): Live => ({ now: minutes(winter, late), feeds: [{ measured: winter, speeds }] })

describe('which sensor', () => {
  test('traffic of the same direction only', () => {
    expect(usual(west, winter)).toBeCloseTo(0.5)
    expect(usual({ ...west, bearing: 90 }, winter)).toBeCloseTo(0.25)
    expect(usual({ ...west, bearing: 330 }, winter)).toBeCloseTo(0.5)
    expect(usual({ ...west, bearing: -100 }, winter)).toBeCloseTo(0.5)
    expect(usual({ ...west, bearing: 0 }, winter)).toBe(1)
  })
  test('the direction may cross north', () => {
    const north = { ...file, stations: [{ ...file.stations[0], bearing: 350 }] }
    expect(speedFactorFrom(north)({ ...west, bearing: 10 }, winter)).toBeCloseTo(0.5)
    expect(speedFactorFrom(north)({ ...west, bearing: 170 }, winter)).toBe(1)
  })
  test('the same highway only', () => {
    for (const ref of ['CA 1', 'SR 1', 'CA-1', '1', 'CA 1;CA 17', 'CA 17; CA 1']) expect(usual({ ...west, ref }, winter), ref).toBeCloseTo(0.5)
    for (const ref of [undefined, '', 'CA 17', 'CA 1 Business', 'CA 11', 'I 1', 'CR 1']) expect(usual({ ...west, ref }, winter), ref).toBe(1)
  })
  test('nothing beyond 0.6 miles', () => {
    expect(usual({ ...west, lat: 36.98 + 0.0086 }, winter)).toBeCloseTo(0.5)
    expect(usual({ ...west, lat: 36.98 + 0.0088 }, winter)).toBe(1)
  })
})

describe('time', () => {
  test('Pacific time in winter and summer', () => {
    expect(usual(west, new Date('2027-07-13T15:05:00Z'))).toBeCloseTo(0.5)
    expect(usual(west, new Date('2027-07-13T16:05:00Z'))).toBe(1)
    expect(usual(west, new Date('2027-01-12T15:05:00Z'))).toBe(1)
  })
  test('the days on which the clocks change', () => {
    const flat = { ...file, stations: [{ ...file.stations[0], average: [day(50), day(50), Array.from({ length: 96 }, (_, q) => (q === 4 ? 40 : q === 12 ? 60 : 100))] }] }
    const f = speedFactorFrom(flat)
    expect(f(west, new Date('2027-03-14T09:05:00Z'))).toBeCloseTo(0.4)
    expect(f(west, new Date('2027-03-14T10:05:00Z'))).toBeCloseTo(0.6)
    expect(f(west, new Date('2027-11-07T08:05:00Z'))).toBeCloseTo(0.4)
    expect(f(west, new Date('2027-11-07T09:05:00Z'))).toBeCloseTo(0.4)
    expect(f(west, new Date('2027-11-07T11:05:00Z'))).toBeCloseTo(0.6)
  })
  test('day types and holidays', () => {
    expect(usual(west, new Date('2027-01-16T16:05:00Z'))).toBeCloseTo(0.8)
    expect(usual(west, new Date('2027-01-17T16:05:00Z'))).toBe(1)
    expect(usual(west, new Date('2027-01-18T16:05:00Z'))).toBe(1)
    expect(usual(west, new Date('2027-01-25T16:05:00Z'))).toBeCloseTo(0.5)
  })
  test('a bad date changes nothing', () => {
    expect(usual(west, new Date(NaN))).toBe(1)
  })
})

describe('live speeds', () => {
  test('fade into the average', () => {
    const f = speedFactorFrom(file, live({ west: 15 }))
    expect(f(west, winter)).toBeCloseTo(0.25)
    expect(f(west, minutes(winter, 9))).toBeCloseTo(1 / (2 + 2 * Math.exp(-9 / 60)))
    expect(f(west, minutes(winter, 60))).toBeCloseTo(1 / (1 + 2 * Math.exp(-1)))
  })
  test('a clear road lifts the average, never above free', () => {
    const f = speedFactorFrom(file, live({ west: 80 }))
    expect(f(west, winter)).toBe(1)
    expect(f(west, minutes(winter, 60))).toBe(1)
  })
  test('old, future or unusable values give the average', () => {
    for (const l of [live({ west: 15 }, 46), live({ west: 15 }, -2), live({ west: 0 }), live({ west: NaN }), live({ east: 15 }), { now: winter, feeds: [{ measured: new Date(NaN), speeds: { west: 15 } }] }, { now: winter, feeds: [] }])
      expect(speedFactorFrom(file, l)(west, winter)).toBeCloseTo(0.5)
    expect(speedFactorFrom(file, live({ west: 15 }, 45))(west, winter)).toBeCloseTo(0.25)
  })
  test('each feed keeps its own time', () => {
    const now = minutes(winter, 40)
    const feeds: LiveSpeeds[] = [{ measured: winter, speeds: { west: 15 } }, { measured: minutes(winter, -20), speeds: { east: 10 } }]
    const f = speedFactorFrom(file, { now, feeds })
    expect(f(west, now)).toBeCloseTo(1 / (1 + 2 * Math.exp(-40 / 60)))
    expect(f({ ...west, bearing: 90 }, now)).toBe(1)
  })
  test('the newest value of a sensor counts, in either order of the files', () => {
    const now = minutes(winter, 40)
    const feeds: LiveSpeeds[] = [{ measured: winter, speeds: { west: 10 } }, { measured: minutes(winter, 25), speeds: { west: 60 } }]
    for (const f of [feeds, [...feeds].reverse()]) expect(speedFactorFrom(file, { now, feeds: f })(west, now)).toBe(1)
  })
  test('say nothing about the past or later today', () => {
    const f = speedFactorFrom(file, live({ west: 15 }))
    expect(f(west, minutes(winter, -10))).toBe(1)
    expect(f(west, minutes(winter, 120))).toBeLessThan(1)
    expect(f(west, minutes(winter, 121))).toBe(1)
  })
})

describe('the Caltrans file', () => {
  const rows = ['500010022,14,.0147,65,9.772,.2,65,,0,0,0', '500010031,30,.0239,64.3,24.93,.4,64.3,,0,20,100', '500010053,,,,,,,,0,0,0', '500010061,16,.0165,,,,,,0,10,100', '500010071,0,0,61,,,,,0,20,100', '']
  test('keeps what was measured', () => {
    expect(readLiveSpeeds(['12/30/2026 20:10:00', ...rows].join('\n'))).toEqual({ measured: new Date('2026-12-31T04:10:00Z'), speeds: { 500010031: 64.3 } })
    expect(readLiveSpeeds('07/13/2027 08:05:00\r\n')?.measured).toEqual(new Date('2027-07-13T15:05:00Z'))
  })
  test('the repeated hour in autumn reads as the first one', () => {
    expect(readLiveSpeeds('11/07/2027 01:30:00\n')?.measured).toEqual(new Date('2027-11-07T08:30:00Z'))
    expect(readLiveSpeeds('03/14/2027 02:30:00\n')).toBeNull()
  })
  test('rejects anything else', () => {
    expect(readLiveSpeeds('<html>')).toBeNull()
    expect(readLiveSpeeds('')).toBeNull()
  })
})

describe('the shipped file', () => {
  test('is complete and small', () => {
    expect(JSON.stringify(real).length).toBeLessThan(200_000)
    expect(real.days[1] < '2026-12-15').toBe(true)
    for (const s of real.stations) {
      expect(s.average.map((d) => d.length)).toEqual([96, 96, 96])
      expect(Math.min(...s.average.flat())).toBeGreaterThan(0)
      expect(Math.max(...s.average.flat())).toBeLessThanOrEqual(100)
      expect(s.free).toBeGreaterThan(50)
      expect(speedFactorFrom(real)({ ref: `CA ${s.ref}`, lat: s.lat, lng: s.lng, bearing: s.bearing }, winter)).toBeLessThanOrEqual(1)
    }
  })
  test('gives the forecasts that were scored', () => {
    expect(cases.length).toBeGreaterThan(200)
    for (const c of cases) {
      const road = { ref: `CA ${c.ref}`, lat: c.lat, lng: c.lng, bearing: c.bearing }
      const l = { now: new Date(c.now), feeds: [{ measured: new Date(c.measured), speeds: { [c.id]: c.mph } }] }
      expect(speedFactorFrom(real)(road, new Date(c.at)), c.id + c.at).toBeCloseTo(c.average, 2)
      expect(speedFactorFrom(real, l)(road, new Date(c.at)), c.id + c.at).toBeCloseTo(c.factor, 2)
    }
  })
})
