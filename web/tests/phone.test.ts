import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createPlanner } from '../src/routing/phone'
import { buildGraph } from '../src/routing/graph'
import { planRoute } from '../src/routing/plan'
import { prepareNetwork } from '../src/transit/raptor'
import { planTrips } from '../src/transit/trip'
import { wednesdayAt } from './season'

const data = (name: string) => JSON.parse(readFileSync('public/data/' + name + '.json', 'utf8'))
const files = { campus: () => data('graph'), metro: () => data('metro'), town: () => data('town') }
const phone = createPlanner(files)
const a = { id: 'a', name: 'Oakes', lat: 36.990054, lon: -122.062971 }
const b = { id: 'b', name: 'Crown', lat: 37.000273, lon: -122.054696 }

it.each([[a, b], [b, a]])('matches web times from $name', (from, to) => {
  const at = Date.parse(wednesdayAt('12:00'))
  const graph = buildGraph(files.campus())
  const walk = planRoute(graph, from, to)
  if ('error' in walk) throw Error(walk.error)
  const [trip] = planTrips(prepareNetwork(files.metro()), graph, from, to, { kind: 'leave', at }, false, buildGraph(files.town()), { walkOnly: walk.seconds })
  const work = phone(from, to, at)
  let result = work.next()
  while (!result.done) result = work.next()
  expect(result.value.walk?.arrive).toEqual(at + walk.seconds * 1000)
  expect(result.value.bus?.leave).toEqual(trip?.leave)
  expect(result.value.bus?.arrive).toEqual(trip?.arrive)
})
