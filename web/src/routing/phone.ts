import { buildGraph, haversine, type Graph } from './graph'
import { formatDistance, formatDuration, planRoute, type Plan } from './plan'
import { prepareNetwork, type MetroFile, type Network } from '../transit/raptor'
import { rideSearch, savingWalks, type TripOption, type When } from '../transit/trip'
import type { GraphFile } from '../data/types'
import type { Planner, Point, Step } from './itinerary'

const flip = ([lat, lon]: Point): Point => [lon, lat]
const actions = ['Follow the path', 'Take the stairs', 'Walk along the road', 'Cross the bridge']

export function steps(plan: Plan, name: string): Step[] {
  const result: Step[] = []
  let last = -1
  let metres = 0
  for (const piece of plan.path) {
    if (piece.kind !== last) {
      result.push({ text: '', line: [] })
      last = piece.kind
      metres = 0
    }
    const step = result[result.length - 1]
    step.line.push(...piece.pts.map(flip))
    metres += piece.pts.slice(1).reduce((sum, p, i) => sum + haversine(...piece.pts[i], ...p), 0)
    step.text = actions[last] + ' · ' + formatDistance(metres)
  }
  if (!result.length) result.push({ text: 'Walk', line: [] })
  result[0].line.unshift(flip(plan.originPoint))
  const end = result[result.length - 1]
  end.line.push(flip(plan.destPoint))
  end.text += ' to ' + name
  return result
}

export function createPlanner(files: { campus: () => GraphFile; town: () => GraphFile; metro: () => MetroFile }): Planner {
  let campus: Graph, town: Graph, metro: Network
  return function* (start, end, at) {
    const from = { ...start, id: String([start.lat, start.lon]) }
    const to = { ...end, id: String([end.lat, end.lon]) }
    if (from.id === to.id) return {}
    campus ??= buildGraph(files.campus())
    yield
    let path = planRoute(campus, from, to)
    if ('error' in path) {
      town ??= buildGraph(files.town())
      yield
      path = planRoute(town, from, to)
    }
    const walk = 'error' in path ? undefined : { leave: at, arrive: at + path.seconds * 1000, steps: steps(path, to.name) }
    yield { walk }
    metro ??= prepareNetwork(files.metro())
    yield
    town ??= buildGraph(files.town())
    yield
    const when: When = { kind: 'leave', at }
    const work = rideSearch(metro, campus, from, to, when, false, town, !!walk, true)
    let next = work.next()
    while (!next.done) {
      yield
      next = work.next()
    }
    const soon = (t: TripOption) => t.leave - at <= 90 * 60_000
    const trip = ('error' in path ? next.value : savingWalks(next.value, path.seconds, when))[0]
    if (!trip && next.value.some(soon)) return { walk, busSavesNothing: true }
    const first = trip ?? next.value[0]
    if (!first) return { walk }
    const boarding = first.parts.find(p => p.kind === 'bus')
    if (!boarding) return { walk }
    if (!trip || !soon(trip)) return { walk, nextBus: boarding.departs }
    const ride = trip.parts.flatMap((p): Step[] => {
      if (p.kind === 'walk') return p.plan ? steps(p.plan, p.toName) : [{
        text: 'Walk to ' + p.toName + ' · about ' + formatDuration(p.seconds), line: [flip(p.from), flip(p.to)]
      }]
      const color = Object.values(metro.file.routes).find(([number]) => number === p.route)?.[2]
      return [{ text: p.route + ' toward ' + p.headsign + ' from ' + p.boardName + ' to ' + p.alightName,
        departs: p.departs, color: color ? '#' + color : '#007A61', line: p.line.map(flip) }]
    })
    return { walk, bus: { leave: trip.leave, arrive: trip.arrive, steps: ride } }
  }
}
