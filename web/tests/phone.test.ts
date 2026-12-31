import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createPlanner } from '../src/routing/phone'
import { buildGraph } from '../src/routing/graph'
import { planRoute } from '../src/routing/plan'
import { prepareNetwork } from '../src/transit/raptor'
import { planTrips } from '../src/transit/trip'
import type { Place } from '../src/data/types'
import { wednesdayAt } from './season'

const data = (name: string) => JSON.parse(readFileSync('public/data/' + name + '.json', 'utf8'))
const files = { campus: () => data('graph'), metro: () => data('metro'), town: () => data('town') }
const phone = createPlanner(files)
const places: Place[] = data('places').places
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

const answer = (from: typeof a, to: typeof a, at: number) => {
  const work = phone(from, to, at)
  let result = work.next()
  while (!result.done) result = work.next()
  return result.value
}
const academic = (name: string) => {
  const { id, lat, lon } = places.find(p => p.name === name)!
  return { id, name, lat, lon }
}

it('offers a ride that saves walking, though it is not among the first buses', () => {
  const at = Date.parse('2027-01-11T12:00:00-08:00')
  const { bus } = answer({ id: 'c', name: 'Stevenson', lat: 36.997208, lon: -122.05189 }, { id: 'd', name: 'Theater Arts', lat: 36.994619, lon: -122.061357 }, at)
  expect(bus?.steps.find(s => s.departs)?.departs).toBeGreaterThan(at)
  expect(bus?.steps.find(s => s.departs)?.departs).toBeLessThanOrEqual(at + 90 * 60_000)
})

it('says that buses run when only those after 90 minutes save walking', () => {
  const at = Date.parse('2027-01-11T05:15:00-08:00')
  const early = answer(academic('Crown College Classroom Building'), academic('Humanities Lecture Hall'), at)
  expect(early).toMatchObject({ busSavesNothing: true })
  expect([early.bus, early.nextBus]).toEqual([undefined, undefined])
})

it('tells a useless bus from no bus', () => {
  const plan = (time: string) => {
    const work = phone(a, { ...b, lat: 36.9908, lon: -122.0641 }, Date.parse(wednesdayAt(time)))
    let result = work.next()
    while (!result.done) result = work.next()
    return result.value
  }
  const noon = plan('12:00')
  expect([noon.bus, noon.busSavesNothing, noon.nextBus]).toEqual([undefined, true, undefined])
  const night = plan('03:00')
  expect([night.bus, night.busSavesNothing]).toEqual([undefined, undefined])
  expect(night.nextBus).toBeGreaterThan(Date.parse(wednesdayAt('05:00')))
})
