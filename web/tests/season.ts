import { readFileSync } from 'node:fs'
import type { GraphFile, PlacesFile } from '../src/data/types'
import { buildGraph } from '../src/routing/graph'
import { endpointOf } from '../src/routing/plan'
import { prepareNetwork, type MetroFile } from '../src/transit/raptor'
import { pacificClock, serviceRuns, shiftDay, type TransitData } from '../src/transit/schedule'
import { planTrips } from '../src/transit/trip'

const read = <T>(name: string): T => JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8'))
const data = read<TransitData>('transit')
const dashed = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`

let day = pacificClock(new Date(`${dashed(data.feed.start)}T20:00:00Z`))
day = shiftDay(day, (9 - day.dow) % 7)
let best = day
let most = 0
for (; day.date <= data.feed.end; day = shiftDay(day, 7)) {
  const running = data.trips.filter((t) => serviceRuns(data, t.s, day)).length
  if (running > most) [best, most] = [day, running]
}

/** The Wednesday with the most campus buses in the bundled METRO season, so the tests fit every season. */
export const wednesday = dashed(best.date)

/** That Wednesday at a Pacific time of day such as `08:00`, as an ISO time. */
export const wednesdayAt = (time: string) =>
  ['-08:00', '-07:00'].map((zone) => `${wednesday}T${time}:00${zone}`).find((iso) => pacificClock(new Date(iso)).secs === +time.slice(0, 2) * 3600 + +time.slice(3) * 60)!

/** METRO has printed both `UCSC Main Gate via Mission` and `Mission to UCSC via Main Gate`. `UCSC to Capitola Mall` leaves campus. */
export const goesToCampus = (sign: string) => /^UCSC(?! to )|to UCSC/.test(sign)

/** The first five minutes from 10:00 that Wednesday when no bus from Quarry Plaza to Baskin Engineering beats walking. */
export function walkingWins(): string {
  const [g, net, { places }] = [buildGraph(read<GraphFile>('graph')), prepareNetwork(read<MetroFile>('metro')), read<PlacesFile>('places')]
  const [from, to] = ['quarry-plaza', 'baskin-engineering'].map((id) => endpointOf(places.find((p) => p.id === id)!))
  let iso = wednesdayAt('10:00')
  while (planTrips(net, g, from, to, { kind: 'leave', at: Date.parse(iso) }).length) iso = new Date(Date.parse(iso) + 300_000).toISOString()
  return iso
}
