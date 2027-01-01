import type { DriveFiles, DrivePlan, DrivePlanner, DriveRoute, Lot, ParkingSource, SpeedFactor } from './drive-types'
import { driveDistance } from './distances'
import { buildGraph, type Graph } from './graph'
import { steps as walkSteps } from './phone'
import { planRoute, walkSeconds } from './plan'
import { FREEWAY, PRIVATE, addRoads, drives, emptyRoads, inArea, linkRoads, roadsNear, snap, startsOf, tilesNear, type RoadSpot, type Roads } from './roads'
import { arrivalText, ruleAt } from './stay'
import { driveSteps } from './turns'

/** From the lot's entrance to standing beside a parked car. */
export const PARK_MS = 4 * 60_000
const LONGEST_WALK_S = 30 * 60
const LOTS_TRIED = 40
const LOTS_SHOWN = 3
const START_M = 1000
const LOT_M = 250
/** Unlike the blue of a walk in light and dark, and clear of the land in both. */
export const DRIVE_COLOR = '#A855F7'

export function createDrivePlanner(files: DriveFiles, parking: ParkingSource, speedFactor?: SpeedFactor): DrivePlanner {
  let roads: Roads | undefined
  let campus: Graph | undefined
  let town: Graph | undefined

  return function* ({ from, to, leave, permit, until, lot: only, heading, accuracy }): Generator<Promise<unknown> | undefined, DrivePlan> {
    campus ??= buildGraph(files.campus())
    yield
    const lots: readonly Lot[] = to.ownParking !== undefined ? [{ id: 'own', name: to.name, lat: to.lat, lng: to.lon, own: to.ownParking }] : parking.lots().filter((l) => (to.lot ?? only) === undefined || l.id === (to.lot ?? only))
    const isPlace = (lot: Lot) => lot.own !== undefined || lot.id === to.lot
    const door: [number, number] = [to.lat, to.lon]
    const spots = lots.map((l): [number, number] => [l.lat, l.lng])
    let graph = campus
    let walks = walkSeconds(graph, door, spots)
    yield
    if (!walks.some(Number.isFinite)) {
      graph = town ??= buildGraph(files.town())
      yield
      walks = walkSeconds(graph, door, spots)
      yield
    }
    const near = lots
      .map((lot, i) => ({ lot, walk: walks[i] }))
      .filter(({ walk }) => walk <= LONGEST_WALK_S)
      .sort((a, b) => a.walk - b.walk)
    if (!near.length) return { kind: 'none', near: false }

    const rules = (lot: Lot, arrive: number) => ruleAt(parking, lot, arrive, until, permit)
    const outside = (): DrivePlan => {
      const known = near.map(({ lot }) => ({ lot, ...rules(lot, leave) }))
      const fits = known.find((l) => l.allowed) ?? known.find((l) => l.parking.kind === 'unknown')
      if (fits) return { kind: 'outside', lot: fits.lot, arrivalUnknown: true }
      return { kind: 'none', near: true, current: known.every((l) => l.parking.kind === 'closed') ? 'closed' : 'no-match' }
    }

    const index = files.index()
    if (!inArea(index, from.lat, from.lon)) return outside()
    const r = (roads ??= emptyRoads(index))
    const wanted = new Set(['frame', ...tilesNear(index, from.lat, from.lon), ...tilesNear(index, to.lat, to.lon)])
    const missing = [...wanted].filter((id) => !r.loaded.has(id))
    for (const id of missing) {
      let file: ArrayBuffer | undefined
      yield files.roads(id).then((f) => {
        file = f
      })
      if (!file) throw new Error('Road file ' + id + ' did not load')
      yield* addRoads(r, id, file)
      yield
    }
    if (r.linked < r.loaded.size) yield* linkRoads(r)

    const around = yield* roadsNear(r, [from.lat, from.lon, from.lat, from.lon], START_M, 0)
    const start = snap(r, around, from.lat, from.lon, START_M, Math.min(60, Math.max(25, accuracy ?? 0)))
    if (!start.length) return outside()
    if (!startsOf(r, { spots: start, heading, accuracy }).length) return { kind: 'rematch' }
    const tried = near.slice(0, LOTS_TRIED).map((l) => ({ ...l, at: l.lot.entrance ?? l.lot }))
    const lats = tried.map(({ at }) => at.lat)
    const lngs = tried.map(({ at }) => at.lng)
    const beside = yield* roadsNear(r, [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)], LOT_M, PRIVATE | FREEWAY)
    const ends: RoadSpot[][] = []
    for (const { at } of tried) {
      ends.push(snap(r, beside, at.lat, at.lng, LOT_M))
      yield
    }
    const found = yield* drives(r, { spots: start, heading, accuracy }, ends, { leave, speedFactor })
    const reached = tried.flatMap((l, i) => {
      const drive = found[i]
      if (!drive) return []
      const parked = leave + Math.round(drive.seconds * 1000)
      return [{ ...l, drive, parked, total: drive.seconds + l.walk, ...rules(l.lot, parked) }]
    })
    if (!reached.length) return outside()

    const open = reached.filter((l) => l.parking.kind !== 'closed' || isPlace(l.lot)).sort((a, b) => a.total - b.total)
    if (!open.length) return { kind: 'none', near: true, partial: reached.length < near.length || undefined }
    const mine = open.filter((l) => l.allowed)
    let offered = [...mine, ...open.filter((l) => !l.allowed && l.parking.kind === 'unknown')].slice(0, LOTS_SHOWN)
    if (!mine.length) {
      const paid = open.find((l) => l.parking.kind === 'pay')
      if (paid) offered = [paid, ...offered.filter((l) => l !== paid)].slice(0, LOTS_SHOWN)
    }
    if (only !== undefined || !offered.length) offered = open.slice(0, 1)

    const routes: DriveRoute[] = []
    for (const { lot, parking: rule, allowed, drive, parked, walk } of offered) {
      const begin = parked + (isPlace(lot) ? 0 : PARK_MS)
      const plan = planRoute(graph, { id: 'lot', name: lot.name, lat: lot.lat, lon: lot.lng }, { ...to, id: 'to' })
      yield
      const onFoot = isPlace(lot) ? [] : 'error' in plan ? [{ text: 'Walk to ' + to.name, line: [[lot.lng, lot.lat], [to.lon, to.lat]] as [number, number][] }] : walkSteps(plan, to.name)
      const walkS = isPlace(lot) ? 0 : 'error' in plan ? walk : plan.seconds
      const turns = driveSteps(r, drive, arrivalText(lot, { parking: rule, allowed }))
      yield
      routes.push({
        lot, parking: rule, allowed, parked, drive: turns, walk: onFoot, walkSeconds: walkS, metres: drive.metres, leave,
        arrive: begin + Math.round(walkS * 1000),
        steps: [
          ...turns.map((s) => ({ text: s.turn === 'arrive' ? s.text : `${s.text} · ${driveDistance(s.metres)}`, line: s.line, color: DRIVE_COLOR })),
          ...onFoot,
        ],
      })
    }
    // The walk back from a hill takes longer than the walk there, so the exact walks can change the order.
    const rank = (x: DriveRoute) => (x.allowed ? 0 : x.parking.kind === 'pay' ? 1 : 2)
    routes.sort((a, b) => rank(a) - rank(b) || a.arrive - b.arrive)
    return { kind: 'ready', routes, noneAllowed: !mine.length }
  }
}
