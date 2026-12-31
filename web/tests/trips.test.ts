import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildGraph } from '../src/routing/graph'
import { endpointOf, planRoute, type Plan } from '../src/routing/plan'
import { prepareNetwork, type MetroFile } from '../src/transit/raptor'
import { pacificClock } from '../src/transit/schedule'
import { planTrips, tripGeoJSON, tripSearch } from '../src/transit/trip'
import { parsePointId, pointId, searchAddresses } from '../src/data/geocode'
import type { GraphFile, PlacesFile } from '../src/data/types'
import { goesToCampus, walkingWins, wednesdayAt } from './season'

const g = buildGraph(JSON.parse(readFileSync('public/data/graph.json', 'utf8')) as GraphFile)
const places = (JSON.parse(readFileSync('public/data/places.json', 'utf8')) as PlacesFile).places
const metro = JSON.parse(readFileSync('public/data/metro.json', 'utf8')) as MetroFile
const net = prepareNetwork(metro)
const be152 = endpointOf(places.find((p) => p.id === 'baskin-engineering-152')!)
const downtown = { id: pointId(36.9719, -122.0263), name: 'Downtown', lat: 36.9719, lon: -122.0263 }
const at = (time: string) => new Date(wednesdayAt(time)).getTime()

describe('trips on the days when the clocks change', () => {
  const always = prepareNetwork({
    ...metro, feed: { ...metro.feed, end: '20281231' },
    services: metro.services.map((x) => ({ ...x, a: '20260101', z: '20281231', add: [], del: [] })),
  })
  const first = (iso: string) => {
    const work = tripSearch(always, g, downtown, be152, { kind: 'leave', at: Date.parse(iso) }, false, null, null, true)
    let next = work.next()
    while (!next.done) next = work.next()
    const bus = next.value[0].parts.find((p) => p.kind === 'bus')!
    return [next.value[0].leave, bus.departs, bus.arrives, next.value[0].arrive].map((ms) => pacificClock(new Date(ms)))
  }
  it.each([
    ['the evening before spring', '2027-03-13T23:59:00-08:00', '2027-03-20T23:59:00-07:00', '20270314'],
    ['the night of spring', '2027-03-14T01:55:00-08:00', '2027-03-21T01:55:00-07:00', '20270314'],
    ['the evening before fall', '2027-11-06T23:59:00-07:00', '2027-11-13T23:59:00-08:00', '20271107'],
    ['the night of fall', '2027-11-07T00:55:00-07:00', '2027-11-14T00:55:00-08:00', '20271107'],
  ])('%s, buses leave at the times of any other Sunday', (_, change, usual, date) => {
    const times = first(change)
    expect(times[1].date).toBe(date)
    expect(times.map((t) => t.secs)).toEqual(first(usual).map((t) => t.secs))
  })
})

describe('trips from off campus', () => {
  it('leave now: walk to a stop, ride, walk the campus paths to the room door', () => {
    const trips = planTrips(net, g, downtown, be152, { kind: 'leave', at: at('08:00') })
    expect(trips.length).toBeGreaterThan(0)
    const t = trips[0]
    expect(t.leave).toBeGreaterThanOrEqual(at('08:00'))
    expect(t.arrive - t.leave).toBeLessThan(60 * 60_000)
    expect(t.parts[0]).toMatchObject({ kind: 'walk', approximate: true })
    const last = t.parts[t.parts.length - 1]
    expect(last.kind).toBe('walk')
    if (last.kind === 'walk') expect(last.approximate).toBe(false)
    const kinds = tripGeoJSON(g, t).features.map((f) => f.properties?.kind)
    expect(kinds).toContain('bus')
    expect(kinds).toContain('connector')
  })
  it('arrive by a class: every option gets there in time, latest departure first, none already gone', () => {
    const by = at('09:20')
    const now = at('08:20')
    const trips = planTrips(net, g, downtown, be152, { kind: 'arrive', by, now })
    expect(trips.length).toBeGreaterThan(0)
    expect(trips.every((t) => t.arrive <= by && !t.late)).toBe(true)
    expect(trips.every((t) => t.leave >= now)).toBe(true)
    for (let i = 1; i < trips.length; i++) expect(trips[i - 1].leave).toBeGreaterThanOrEqual(trips[i].leave)
  })
  it('running late: shows the buses still to come, marked late, never ones that left', () => {
    const by = at('09:20')
    const now = at('09:10')
    const trips = planTrips(net, g, downtown, be152, { kind: 'arrive', by, now })
    expect(trips.length).toBeGreaterThan(0)
    expect(trips.every((t) => t.late && t.leave >= now - 60_000)).toBe(true)
    const buses = trips.flatMap((t) => t.parts.filter((p) => p.kind === 'bus'))
    expect(buses.every((b) => b.kind === 'bus' && b.departs >= now)).toBe(true)
  })
  it('after class has started: still the next buses, all late', () => {
    const by = at('09:20')
    const trips = planTrips(net, g, downtown, be152, { kind: 'arrive', by, now: at('09:40') })
    expect(trips.length).toBeGreaterThan(0)
    expect(trips.every((t) => t.late && t.leave >= at('09:39'))).toBe(true)
  })
  it('works the other way, from a room to home', () => {
    expect(planTrips(net, g, be152, downtown, { kind: 'leave', at: at('17:00') }).length).toBeGreaterThan(0)
  })
  it('names the sign the bus has where you get on, which changes at Science Hill', () => {
    const buses = (n: typeof net, from: typeof downtown, to: typeof downtown) => planTrips(n, g, from, to, { kind: 'leave', at: at('08:00') }).map((t) => t.parts.filter((p) => p.kind === 'bus'))
    const last = buses(net, downtown, be152).map((b) => b.at(-1)!)
    expect(last.length).toBeGreaterThan(0)
    expect(last.every((b) => goesToCampus(b.headsign))).toBe(true)
    const down = buses(net, be152, downtown).flat()
    const hill = down.filter((b) => b.boardName.includes('Science Hill'))
    expect(hill.length).toBeGreaterThan(0)
    expect(hill.some((b) => goesToCampus(b.headsign))).toBe(false)
    // an older file has one sign for the whole trip
    const { signs: _, ...old } = metro
    const before = buses(prepareNetwork({ ...old, patterns: metro.patterns.map(({ sg: _, ...p }) => p) }), be152, downtown).flat()
    expect(before.map((b) => b.tripId)).toEqual(down.map((b) => b.tripId))
    expect(before.every((b) => metro.patterns.some((p) => p.h === b.headsign && p.t.some((t) => t[3] === b.tripId)))).toBe(true)
  })
})

describe('address search', () => {
  it('reads Photon results into labelled points, and only searches real queries', async () => {
    const get = (async () =>
      new Response(
        JSON.stringify({
          features: [
            { geometry: { coordinates: [-122.0263, 36.9719] }, properties: { name: 'Santa Cruz Metro Center', housenumber: '920', street: 'Pacific Avenue', city: 'Santa Cruz' } },
            { geometry: { coordinates: ['x', 1] }, properties: { name: 'bad' } },
          ],
        }),
      )) as unknown as typeof fetch
    expect(await searchAddresses('metro center', undefined, get)).toEqual([{ label: 'Santa Cruz Metro Center, 920 Pacific Avenue, Santa Cruz', lat: 36.9719, lon: -122.0263 }])
    expect(await searchAddresses('ab', undefined, get)).toEqual([])
  })
  it('round-trips point ids', () => {
    expect(parsePointId(pointId(36.9719, -122.0263))).toEqual([36.9719, -122.0263])
    expect(parsePointId('baskin-engineering')).toBeNull()
  })
})

describe('walking in town', () => {
  const town = buildGraph(JSON.parse(readFileSync('public/data/town.json', 'utf8')) as GraphFile)
  it('routes the walk to the bus along the streets, and draws it', () => {
    const t0 = performance.now()
    const trips = planTrips(net, g, downtown, be152, { kind: 'leave', at: at('08:00') }, false, town)
    const ms = performance.now() - t0
    const walk = trips[0].parts[0]
    expect(walk.kind).toBe('walk')
    if (walk.kind !== 'walk') return
    expect(walk.on).toBe('town')
    expect(walk.approximate).toBe(false)
    expect(walk.plan?.path.length).toBeGreaterThan(0)
    // the only straight dotted bits left are the short stubs between a point and its street or path
    const stubs = tripGeoJSON(g, trips[0]).features.filter((f) => f.properties?.kind === 'connector')
    for (const f of stubs) {
      const [[lo1, la1], [lo2, la2]] = f.geometry.coordinates as [number, number][]
      expect(Math.hypot((la1 - la2) * 110540, (lo1 - lo2) * 88900)).toBeLessThan(60)
    }
    expect(ms).toBeLessThan(3000)
  })
  it('draws each bus along its route, through its stops', () => {
    const trips = planTrips(net, g, downtown, be152, { kind: 'leave', at: at('08:00') }, false, town)
    for (const part of trips[0].parts) {
      if (part.kind !== 'bus') continue
      expect(part.line.length).toBeGreaterThan(part.stops.length)
      const near = (p: [number, number]) => Math.min(...part.line.map((q) => Math.hypot((p[0] - q[0]) * 110540, (p[1] - q[1]) * 88900)))
      for (const s of part.stops) expect(near(s)).toBeLessThan(80)
    }
  })
})

describe('the bus for anyone who would rather ride', () => {
  const P = (id: string) => endpointOf(places.find((p) => p.id === id)!)
  const walked = (t: { parts: { kind: string; seconds?: number }[] }) => t.parts.reduce((s, p) => s + (p.kind === 'walk' ? p.seconds! : 0), 0)
  const wed10 = at('10:00')

  it('offers a bus even when walking gets there sooner, but never one that adds walking', () => {
    const [a, b] = [P('quarry-plaza'), P('baskin-engineering')]
    const start = Date.parse(walkingWins())
    const walk = planRoute(g, a, b) as Plan
    expect(planTrips(net, g, a, b, { kind: 'leave', at: start })).toEqual([])
    const trips = planTrips(net, g, a, b, { kind: 'leave', at: start }, false, null, { walkOnly: walk.seconds })
    expect(trips.length).toBeGreaterThan(0)
    expect(trips.some((t) => t.arrive > start + walk.seconds * 1000)).toBe(true)
    for (const t of trips) {
      expect(walked(t)).toBeLessThan(walk.seconds)
      expect(t.leave).toBeGreaterThanOrEqual(start)
      expect(t.parts.some((p) => p.kind === 'bus')).toBe(true)
    }
  })
  it('lists each bus once, from the stop that lets you leave latest', () => {
    const [a, b] = [P('crown-college-galileo-house'), P('baskin-engineering-152')]
    const walk = planRoute(g, a, b) as Plan
    const trips = planTrips(net, g, a, b, { kind: 'leave', at: wed10 }, false, null, { walkOnly: walk.seconds })
    const buses = trips.map((t) => t.parts.flatMap((p) => (p.kind === 'bus' ? [p.tripId] : [])).join('>'))
    expect(new Set(buses).size).toBe(buses.length)
  })
  it('offers nothing when no bus saves any walking', () => {
    const [a, b] = [P('stevenson-academic'), P('crown-college')]
    const walk = planRoute(g, a, b) as Plan
    expect(planTrips(net, g, a, b, { kind: 'leave', at: wed10 }, false, null, { walkOnly: walk.seconds })).toEqual([])
  })
})
