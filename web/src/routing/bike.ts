import type { GraphFile } from '../data/types'
import type { BikePlanner, Rack } from './bike-types'
import { driveDistance } from './distances'
import { buildGraph, haversine, walkSpeed, type EdgeKind, type Graph } from './graph'
import type { Point, Step } from './itinerary'
import { steps as walkSteps } from './phone'
import { planRoute, walkSeconds, type Plan } from './plan'

/** Clear of the blue of a walk and the purple of a drive. */
export const BIKE_COLOR = '#E8590C'
/** To lock the bike. */
export const LOCK_MS = 60_000
/** A rack further than this from the door is not near it. */
export const RACK_WALK_S = 5 * 60
const WALK: EdgeKind = 1
const TRAIL: EdgeKind = 3

/** m/s of somebody who rides to class: about 10 mph on the flat, slow up the hill and with the brakes on down it. */
export function bikeSpeed(slope: number, kind: EdgeKind): number {
  if (kind === WALK) return walkSpeed(slope, false)
  const s = Math.max(-0.25, Math.min(0.25, slope))
  const flat = kind === TRAIL ? 3 : 4.6
  return Math.max(1.2, s > 0 ? flat / (1 + 16 * s) : Math.min(flat * 1.5, flat * (1 - 5 * s)))
}

const flip = ([lat, lon]: [number, number]): Point => [lon, lat]
const words = ['Ride the bike path', 'Walk your bike', 'Ride along the road', 'Ride the trail']

function rideSteps(plan: Plan, end: string): Step[] {
  const result: Step[] = []
  let last = ''
  let metres = 0
  for (const { kind, street, pts } of plan.path) {
    const text = kind !== WALK && street ? `Ride on ${street}` : words[kind]!
    if (text !== last) {
      result.push({ text, line: [], color: BIKE_COLOR })
      last = text
      metres = 0
    }
    const step = result.at(-1)!
    step.line.push(...pts.map(flip))
    for (let i = 1; i < pts.length; i++) metres += haversine(...pts[i - 1]!, ...pts[i]!)
    step.text = `${text} · ${driveDistance(metres)}`
  }
  if (!result.length) result.push({ text: 'Walk your bike', line: [], color: BIKE_COLOR })
  result[0]!.line.unshift(flip(plan.originPoint))
  result.at(-1)!.line.push(flip(plan.destPoint))
  result.at(-1)!.text += ` to ${end}`
  return result
}

export function createBikePlanner(files: { bike: () => GraphFile; campus: () => GraphFile; town: () => GraphFile; racks: () => readonly Rack[] }): BikePlanner {
  let bike: Graph, campus: Graph, town: Graph
  const turned = new Map<Graph, Graph>()
  /** The seconds from each of [spots] to [door], from one search that starts at the door with every slope turned. */
  const walksTo = (g: Graph, door: [number, number], spots: [number, number][]) => {
    if (!turned.has(g)) turned.set(g, { ...g, speed: (slope, kind) => walkSpeed(-slope, kind === WALK) })
    return walkSeconds(turned.get(g)!, door, spots)
  }
  return function* (start, end, at) {
    const from = { ...start, id: 'from' }
    const to = { ...end, id: 'to' }
    bike ??= { ...buildGraph(files.bike()), speed: bikeSpeed }
    yield
    campus ??= buildGraph(files.campus())
    yield
    const door: [number, number] = [to.lat, to.lon]
    const near = files.racks().filter((r) => haversine(r.lat, r.lon, ...door) < RACK_WALK_S * 1.5)
    const locked = (rack: Rack, ride: Plan, walkSeconds: number, steps: Step[]) => ({
      leave: at, arrive: at + Math.round((ride.seconds + walkSeconds) * 1000) + LOCK_MS, rack, metres: ride.meters, walkSeconds,
      steps: [...rideSteps(ride, 'the bike rack'), ...steps],
    })
    const atDoor = near.map((rack) => ({ rack, metres: haversine(rack.lat, rack.lon, ...door) }))
      .filter(({ metres }) => metres <= 3).sort((a, b) => a.metres - b.metres)
    for (const { rack, metres } of atDoor) {
      const ride = planRoute(bike, from, { id: 'rack', name: 'the bike rack', lat: rack.lat, lon: rack.lon })
      if ('error' in ride) continue
      return locked(rack, ride, metres / walkSpeed(0, false), [{ text: `Walk to ${to.name}`, line: [[rack.lon, rack.lat], flip(door)] }])
    }
    const spots = near.map((r): [number, number] => [r.lat, r.lon])
    let walks = spots.length ? walksTo(campus, door, spots) : []
    let feet = campus
    if (spots.length && !walks.some(Number.isFinite)) {
      yield
      feet = town ??= buildGraph(files.town())
      yield
      walks = walksTo(feet, door, spots)
    }
    yield
    if (Math.min(...walks) <= RACK_WALK_S) {
      const rides = walkSeconds(bike, [from.lat, from.lon], spots)
      yield
      const tried = near
        .map((rack, i) => ({ rack, walk: walks[i]!, ride: rides[i]! }))
        .filter((r) => r.walk <= RACK_WALK_S && Number.isFinite(r.ride))
        .sort((a, b) => a.walk - b.walk || a.ride - b.ride)
      for (const { rack } of tried) {
        const ride = planRoute(bike, from, { id: 'rack', name: 'the bike rack', lat: rack.lat, lon: rack.lon })
        const walk = planRoute(feet, { id: 'rack', name: 'the bike rack', lat: rack.lat, lon: rack.lon }, to)
        yield
        if ('error' in ride || 'error' in walk) continue
        return locked(rack, ride, walk.seconds, walkSteps(walk, to.name))
      }
    }
    const ride = planRoute(bike, from, to)
    if ('error' in ride) return null
    return { leave: at, arrive: at + Math.round(ride.seconds * 1000), metres: ride.meters, walkSeconds: 0, steps: rideSteps(ride, to.name) }
  }
}
