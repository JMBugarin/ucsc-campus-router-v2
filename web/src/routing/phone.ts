import { driveDistance } from './distances'
import { buildGraph, haversine, type Graph } from './graph'
import { formatDuration, planRoute, type Plan } from './plan'
import { prepareNetwork, type MetroFile, type Network } from '../transit/raptor'
import { rideSearch, savingWalks, SOON_MS, type TripOption, type When } from '../transit/trip'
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
    step.text = actions[last] + ' · ' + driveDistance(metres)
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
    const work = rideSearch(metro, campus, from, to, when, false, town, 'error' in path ? undefined : path.seconds, true)
    let next = work.next()
    while (!next.done) {
      yield
      next = work.next()
    }
    const boards = (t: TripOption) => t.parts.find(p => p.kind === 'bus')?.departs ?? Infinity
    const useful = (all: TripOption[]) => ('error' in path ? all : savingWalks(all, path.seconds, when))[0]
    const soon = next.value.filter(t => boards(t) <= at + SOON_MS)
    const trip = useful(soon)
    if (!trip && soon.length) return { walk, busSavesNothing: true }
    if (!trip) {
      const later = useful(next.value) ?? next.value[0]
      return later ? { walk, nextBus: boards(later) } : { walk }
    }
    const ride = trip.parts.flatMap((p): Step[] => {
      if (p.kind === 'walk') return p.plan ? steps(p.plan, p.toName) : [{
        text: 'Walk to ' + p.toName + ' · about ' + formatDuration(p.seconds), line: [flip(p.from), flip(p.to)]
      }]
      const color = Object.values(metro.file.routes).find(([number]) => number === p.route)?.[2]
      return [{ text: p.route + ' toward ' + p.headsign + ' from ' + p.boardName + ' to ' + p.alightName,
        bus: p.route, stop: p.boardName, departs: p.departs, arrives: p.arrives, color: color ? '#' + color : '#007A61', line: p.line.map(flip) }]
    })
    return { walk, bus: { leave: trip.leave, arrive: trip.arrive, steps: ride } }
  }
}
