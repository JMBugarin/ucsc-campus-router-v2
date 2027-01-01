import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { GraphFile } from '../src/data/types'
import { BIKE_COLOR, LOCK_MS, RACK_WALK_S, bikeSpeed, createBikePlanner } from '../src/routing/bike'
import type { Rack } from '../src/routing/bike-types'
import { buildGraph, edgeIndex, haversine } from '../src/routing/graph'
import { planRoute, walkSeconds } from '../src/routing/plan'

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const data = (name: string) => json(`public/data/${name}.json`)
const racks: Rack[] = json('../mobile/assets/data/bikes.json').racks
const planner = (list = racks) => createBikePlanner({ bike: () => data('bike'), campus: () => data('graph'), town: () => data('town'), racks: () => list })
const noon = Date.parse('2027-01-11T12:00:00-08:00')
const hilltop = { name: 'Hilltop Apartments', lat: 36.963385, lon: -122.058095 }
const baskin = { name: 'Baskin Engineering', lat: 37.000427, lon: -122.063184 }

function ride(from: typeof hilltop, to: typeof hilltop, list?: Rack[]) {
  const work = planner(list)(from, to, noon)
  for (;;) {
    const { value, done } = work.next()
    if (done) return value
  }
}
const minutes = (r: { leave: number; arrive: number }) => (r.arrive - r.leave) / 60_000

it('rides from home to the rack by the door, locks the bike and walks', () => {
  const up = ride(hilltop, baskin)!
  expect(up.rack?.id).toBe('rack-n506391357')
  expect(up.walkSeconds).toBeLessThan(RACK_WALK_S)
  const rides = up.steps.filter((s) => s.color)
  expect(rides.every((s) => s.color === BIKE_COLOR)).toBe(true)
  const [lon, lat] = rides.at(-1)!.line.at(-1)!
  expect(haversine(lat, lon, up.rack!.lat, up.rack!.lon)).toBeLessThan(5)
  const nearest = Math.min(...racks.map((r) => haversine(r.lat, r.lon, baskin.lat, baskin.lon)))
  expect(haversine(up.rack!.lat, up.rack!.lon, baskin.lat, baskin.lon)).toBeLessThan(nearest + 100)
  expect(up.steps.some((s) => /Ride on .*(Street|Drive|Road)/.test(s.text))).toBe(true)
  expect(minutes(up)).toBeGreaterThan(20)
  expect(minutes(up)).toBeLessThan(50)
  const down = ride(baskin, hilltop)!
  expect(minutes(down)).toBeLessThan(minutes(up) * 0.75)
})

it('goes to the door where no rack is near', () => {
  const route = ride(hilltop, baskin, [])!
  expect(route.rack).toBeUndefined()
  expect(route.steps.every((s) => s.color)).toBe(true)
  const [lon, lat] = route.steps.at(-1)!.line.at(-1)!
  expect(haversine(lat, lon, baskin.lat, baskin.lon)).toBeLessThan(1)
  expect(ride(hilltop, baskin, [{ id: 'far', lat: 36.9774, lon: -122.0536 }])!.rack).toBeUndefined()
})

it('takes the rack with the shortest walk to the door', () => {
  const near: Rack = { id: 'near', lat: baskin.lat, lon: baskin.lon }
  const far: Rack = { id: 'far', lat: 36.9985, lon: -122.0615 }
  expect(ride(hilltop, baskin, [far, near])!.rack!.id).toBe('near')
  const route = ride(hilltop, baskin, [near])!
  expect(route.arrive - noon).toBeGreaterThan(LOCK_MS)
})

it.each(['rack-n2054080159', 'rack-n1206758239', 'rack-n2326461966'])('goes to the chosen rack %s', (id) => {
  const rack = racks.find((r) => r.id === id)!
  const route = ride(hilltop, { name: 'Bike rack', lat: rack.lat, lon: rack.lon })!
  expect(route.rack!.id).toBe(rack.id)
  expect(route.walkSeconds).toBeLessThan(10)
})

it('keeps the rack for Social Sciences 1 110 near a different rack', () => {
  const room = data('places').places.find((p: { id: string }) => p.id === 'social-sciences-1-110')
  expect(ride(hilltop, room)?.rack?.id).toBe('rack-n2278945884')
})

it('has no ride from far outside the streets it knows', () => {
  expect(ride({ name: 'San Jose', lat: 37.3382, lon: -121.8863 }, baskin)).toBeNull()
})

describe('the network', () => {
  const tiny: GraphFile = {
    undirected: true, lat: [37, 37, 37.001], lon: [-122, -121.999, -121.999], ele: [0, 0, 0],
    edges: [0, 1, 89, 2, 2, 1, 111, 2], oneway: [1], names: ['Bay Street'], name: [0, -1],
  }
  it('lets a bike ride a one-way street as drawn, and walk it the other way', () => {
    const g = buildGraph(tiny)
    expect([g.kind[edgeIndex(g, 2, 1)], g.kind[edgeIndex(g, 1, 2)]]).toEqual([2, 1])
    expect([g.kind[edgeIndex(g, 0, 1)], g.kind[edgeIndex(g, 1, 0)]]).toEqual([2, 2])
    const at = (i: number) => ({ id: String(i), name: '', lat: tiny.lat[i], lon: tiny.lon[i] })
    const bike = { ...g, speed: bikeSpeed }
    const [with_, against] = [planRoute(bike, at(2), at(0)), planRoute(bike, at(0), at(2))]
    if ('error' in with_ || 'error' in against) throw Error('no route')
    expect(against.seconds).toBeGreaterThan(with_.seconds * 2)
    expect(with_.path.map((p) => [p.kind, p.street])).toEqual([[2, undefined], [2, 'Bay Street']])
    expect(against.path.map((p) => p.kind)).toEqual([2, 1])
  })
  it('goes only one way where nobody may walk back', () => {
    for (const flip of [false, true]) {
      const edges = flip ? [0, 1, 89, 2, 1, 2, 111, 2] : tiny.edges
      const g = { ...buildGraph({ ...tiny, edges, noback: [1] }), speed: bikeSpeed }
      const at = (lat: number, i: number) => ({ id: `${lat}${i}`, name: '', lat, lon: tiny.lon[i] })
      const [low, high] = [at(37.0002, 2), at(37.0008, 2)]
      const [with_, against] = flip ? [[low, high], [high, low]] : [[high, low], [low, high]]
      const direct = planRoute(g, with_[0], with_[1])
      if ('error' in direct) throw Error('no route')
      const batch = ([a, b]: typeof with_) => walkSeconds(g, [a.lat, a.lon], [[b.lat, b.lon]])[0]
      expect(batch(with_)).toBeCloseTo(direct.seconds)
      expect(batch(against)).toBe(Infinity)
      expect(planRoute(g, against[0], against[1])).toEqual({ error: 'no-route' })
      expect('error' in planRoute(g, at(37, 0), at(37.001, 2))).toBe(!flip)
      expect('error' in planRoute(g, at(37.001, 2), at(37, 0))).toBe(flip)
    }
  })
  it('is slow up a hill, quick down it, and walks where it must', () => {
    expect(bikeSpeed(0.08, 2)).toBeLessThan(bikeSpeed(0, 2) / 2)
    expect(bikeSpeed(-0.05, 2)).toBeGreaterThan(bikeSpeed(0, 2))
    expect(bikeSpeed(-0.3, 2)).toBeLessThan(8)
    expect(bikeSpeed(0, 1)).toBeLessThan(1.5)
  })
  it('gives every rack on campus a way in', () => {
    const g = { ...buildGraph(data('bike')), speed: bikeSpeed }
    const campus = racks.filter((r) => r.lat > 36.976 && r.lat < 37.004 && r.lon < -122.048 && r.lon > -122.07)
    expect(campus.length).toBeGreaterThan(150)
    for (const r of campus) expect([r.id, 'error' in planRoute(g, { id: 'home', ...hilltop }, { id: r.id, name: '', lat: r.lat, lon: r.lon })]).toEqual([r.id, false])
  }, 60_000)
})
