import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { DRIVE_COLOR, PARK_MS, createDrivePlanner } from '../src/routing/drive'
import type { DrivePlan, DriveRequest, Lot, Parking, ParkingSource, SpeedFactor } from '../src/routing/drive-types'
import { haversine } from '../src/routing/graph'
import { BACK, FORWARD, FREEWAY, LOCAL, PRIVATE, addRoads, after, drives, emptyRoads, headOf, lineOf, linkRoads, mayTurn, roadsNear, snap, startsOf, tailOf, tilesNear } from '../src/routing/roads'
import { canPark, clockOf, lotsOf, parkingAt } from '../src/data/parking'
import demanded from './fixtures/demanded-turns.json'
import pairs from './fixtures/drive-pairs.json'

const roadsDir = '../mobile/assets/roads/'
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const file = (id: string): ArrayBuffer => {
  const b = readFileSync(roadsDir + id + '.bin')
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer
}
const files = { index: () => json(roadsDir + 'index.json'), roads: async (id: string) => file(id), campus: () => json('public/data/graph.json'), town: () => json('public/data/town.json') }

const lots: Lot[] = [
  { id: 'east', name: 'East Remote', lat: 36.9912, lng: -122.053 },
  { id: 'core', name: 'Core West', lat: 36.999, lng: -122.0637 },
  { id: 'crown', name: 'Crown Merrill', lat: 37.001, lng: -122.0545 },
  { id: 'arts', name: 'Performing Arts', lat: 36.9939, lng: -122.061 },
  { id: 'hahn', name: 'Hahn', lat: 36.9962, lng: -122.056 },
]
type Rule = Parking | ((arrive: Date, leave: Date) => Parking)
const pay: Parking = { kind: 'pay', label: 'Pay with AMP Park', cost: 11 }
const permit: Parking = { kind: 'permit', label: 'Permit needed' }
const source = (rules: Record<string, Rule>, other: Rule = permit): ParkingSource => ({
  lots: () => lots,
  parkingAt: (lot, arrive, leave) => {
    const rule = rules[lot.id] ?? other
    return typeof rule === 'function' ? rule(arrive, leave) : rule
  },
  canPark: (p) => p.kind === 'free' || p.kind === 'pay',
})
const sanJose = { name: 'San Jose', lat: 37.3382, lon: -121.8863 }
const library = { name: 'McHenry Library', lat: 36.99572, lon: -122.058931 }
const leave = Date.parse('2027-01-13T08:00:00-08:00')

let longest = 0
async function plan(parking: ParkingSource, o: Partial<DriveRequest> = {}, speedFactor?: SpeedFactor, planner = createDrivePlanner(files, parking, speedFactor)): Promise<DrivePlan> {
  const work = planner({ from: sanJose, to: library, leave, permit: null, ...o })
  for (;;) {
    const before = performance.now()
    const step = work.next()
    longest = Math.max(longest, performance.now() - before)
    if (step.done) return step.value
    await step.value
  }
}
const ready = (p: DrivePlan) => {
  if (p.kind !== 'ready') throw Error(p.kind)
  return p
}

it('drives, parks and walks, with all three in the times', async () => {
  const { routes, noneAllowed } = ready(await plan(source({}, pay)))
  expect(noneAllowed).toBe(false)
  expect(routes).toHaveLength(3)
  const [best] = routes
  const seconds = best.drive.reduce((sum, s) => sum + s.seconds, 0)
  expect(best.leave).toBe(leave)
  expect(best.parked - leave).toBeCloseTo(seconds * 1000, -1)
  expect(best.arrive).toBeGreaterThan(best.parked + PARK_MS)
  expect(best.arrive - best.parked - PARK_MS).toBeLessThan(25 * 60_000)
  expect(best.steps).toHaveLength(best.drive.length + best.walk.length)
  expect(best.steps.slice(0, best.drive.length).every((s) => s.color === DRIVE_COLOR)).toBe(true)
  expect(best.steps.slice(best.drive.length).every((s) => s.color === undefined)).toBe(true)
  const line = best.steps.flatMap((s) => s.line)
  expect(haversine(line[0][1], line[0][0], sanJose.lat, sanJose.lon)).toBeLessThan(60)
  expect(haversine(line.at(-1)![1], line.at(-1)![0], library.lat, library.lon)).toBeLessThan(5)
  for (let i = 1; i < routes.length; i++) expect(routes[i].arrive).toBeGreaterThanOrEqual(routes[i - 1].arrive)
})

it('puts lots where this person may park before nearer ones where they may not', async () => {
  const { routes, noneAllowed } = ready(await plan(source({ east: pay, core: { kind: 'unknown', label: 'Check the sign' }, crown: { kind: 'closed', label: 'Closed' } })))
  expect(noneAllowed).toBe(false)
  expect(routes.map((r) => [r.lot.id, r.allowed])).toEqual([['east', true], ['core', false]])
})

it('says so when no lot fits, and shows the nearest paid one first', async () => {
  const nobody = { ...source({ core: pay, crown: pay }), canPark: () => false }
  const { routes, noneAllowed } = ready(await plan(nobody))
  expect(noneAllowed).toBe(true)
  expect(routes[0].parking.kind).toBe('pay')
  expect(ready(await plan(source({}))).routes).toHaveLength(1)
})

it('asks for the stay from arrival to the end of the class, or two hours', async () => {
  const stays: [number, number][] = []
  const rule: Rule = (a, b) => (stays.push([a.getTime(), b.getTime()]), pay)
  const until = leave + 3 * 3_600_000
  const [r] = ready(await plan(source({}, rule), { until })).routes
  expect(stays).toContainEqual([r.parked, until])
  stays.length = 0
  const evening = leave + 11 * 3_600_000
  const [late] = ready(await plan(source({}, rule), { until: evening })).routes
  expect(stays).toContainEqual([late.parked, evening])
  stays.length = 0
  await plan(source({}, rule), { until: leave + 60_000 })
  await plan(source({}, rule), { until: leave + 24 * 3_600_000 })
  expect(stays.every(([a, b]) => b - a === 2 * 3_600_000)).toBe(true)
})

it('keeps to one lot for a new route', async () => {
  const { routes } = ready(await plan(source({}, pay), { lot: 'crown', from: { name: '', lat: 36.9741, lon: -122.0308 }, heading: 300 }))
  expect(routes.map((r) => r.lot.id)).toEqual(['crown'])
})

it('ends at a lot that is the place itself, whatever its rule', async () => {
  const crown = { name: 'Crown Merrill', lat: 37.001, lon: -122.0545, lot: 'crown' }
  for (const rule of [pay, permit, { kind: 'closed', label: 'No parking at night' } as Parking]) {
    const { routes } = ready(await plan(source({ crown: rule }, pay), { to: crown }))
    expect(routes.map((r) => [r.lot.id, r.parking.kind, r.walk.length, r.arrive - r.parked])).toEqual([['crown', rule.kind, 0, 0]])
  }
})

it('drives to the entrance of a lot', async () => {
  const entrance = { lat: 36.99052, lng: -122.05231 }
  const parking = { ...source({}, pay), lots: () => [{ ...lots[0], entrance }] }
  const [r] = ready(await plan(parking)).routes
  const [lon, lat] = r.drive.at(-1)!.line[0]
  expect(haversine(lat, lon, entrance.lat, entrance.lng)).toBeLessThan(15)
})

it('names a map reference without promising parking outside the roads', async () => {
  const parking = source({ crown: pay })
  for (const from of [{ name: '', lat: 34.05, lon: -118.24 }, { name: '', lat: 36.9, lon: -122.5 }]) {
    const p = await plan(parking, { from })
    expect(p).toMatchObject({ kind: 'outside', lot: { id: 'crown' }, arrivalUnknown: true })
  }
})

it('has no drive to a place far from every lot', async () => {
  expect((await plan(source({}, pay), { to: { name: 'Capitola', lat: 36.972, lon: -121.9535 } })).kind).toBe('none')
})

it('loads what is missing for a second start, also after a plan that stopped half way', async () => {
  const planner = createDrivePlanner(files, source({}, pay))
  const half = planner({ from: sanJose, to: library, leave, permit: null })
  for (let i = 0; i < 12; i++) await half.next().value
  const hollister = { name: '', lat: 36.8525, lon: -121.4016 }
  const again = ready(await plan(source({}), { from: hollister }, undefined, planner)).routes[0]
  const fresh = ready(await plan(source({}, pay), { from: hollister })).routes[0]
  expect(again.arrive).toBe(fresh.arrive)
})

it('arrives later in traffic', async () => {
  const [free] = ready(await plan(source({}, pay))).routes
  const [slow] = ready(await plan(source({}, pay), {}, (road) => (road.ref === 'CA 17' ? 0.4 : 1))).routes
  expect(slow.arrive - free.arrive).toBeGreaterThan(10 * 60_000)
})

it('plans the longest ride within a second, in short steps', async () => {
  const from = { name: '', lat: 37.7599, lon: -122.4148 }
  longest = 0
  const before = performance.now()
  ready(await plan(source({}, pay), { from }))
  const total = performance.now() - before
  console.info('longest ride', Math.round(total), 'ms, longest step', Math.round(longest), 'ms')
  expect(total).toBeLessThan(1000)
  expect(longest).toBeLessThan(process.env.CI ? 150 : 50)
})

/** Longer than another free router by more than 15 percent, with the reason. */
const known: Record<string, string> = {
  'Felton > Crown Merrill': 'as fast by Highway 17 as by Highway 9',
  'Live Oak 17th Ave > Quarry Plaza': 'Highway 1 instead of the lights of Soquel Avenue',
  'Beach Boardwalk > Village': 'starts on the one-way Beach Street, not in the car park beside it',
}

it.each(pairs)('$from > $to is legal, joined and about as long as another router says', ({ from, to, a, b, metres }) => {
  const index = files.index()
  const r = emptyRoads(index)
  const finish = <T>(work: Generator<undefined, T>): T => {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  for (const id of new Set(['frame', ...tilesNear(index, a[0], a[1]), ...tilesNear(index, b[0], b[1])])) finish(addRoads(r, id, file(id)))
  finish(linkRoads(r))
  const near = (p: number[], avoid: number) => snap(r, finish(roadsNear(r, [p[0], p[1], p[0], p[1]], 500, avoid)), p[0], p[1], 500)
  const [drive] = finish(drives(r, { spots: near(a, 0) }, [near(b, PRIVATE | FREEWAY)], { leave }))
  if (!drive) throw Error('no drive')
  const { segments } = drive
  let x = -1
  segments.forEach((d, i) => {
    expect(r.flags[d >> 1] & (d & 1 ? BACK : FORWARD)).toBeTruthy()
    if (i === 0) return void (x = d)
    expect(tailOf(r, d)).toBe(headOf(r, segments[i - 1]))
    expect(mayTurn(r, x, d, clockOf(leave))).toBe(true)
    x = after(r, x, d)
  })
  const off = Math.abs(drive.metres / metres - 1)
  expect(off > 0.15 ? `${from} > ${to}` in known : true, `${Math.round(off * 100)}%`).toBe(true)
})

it('takes only the exit that a sign demands after a middle road', () => {
  const index = files.index()
  const r = emptyRoads(index)
  const finish = <T>(work: Generator<undefined, T>): T => {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  for (const id of ['frame', ...index.tiles.map((t: { id: string }) => t.id)]) finish(addRoads(r, id, file(id)))
  finish(linkRoads(r))
  const at = (n: number, [lat, lon]: number[]) => Math.abs(r.lat[n] - lat * 1e5) < 2 && Math.abs(r.lon[n] - lon * 1e5) < 2
  let forbidden = 0
  for (const { relation, path, metres } of demanded) {
    // The source has the junctions, and the files what joins them.
    const joins = (p: number[], q: number[], long: number) => {
      for (const s of r.a.keys()) {
        if (Math.abs(r.metres[s] - long) > 0.2) continue
        if (at(r.a[s], p) && at(r.b[s], q) && r.flags[s] & FORWARD) return 2 * s
        if (at(r.b[s], p) && at(r.a[s], q) && r.flags[s] & BACK) return 2 * s + 1
      }
      throw Error(`${relation}: no road`)
    }
    const want = path.slice(1).map((q, i) => joins(path[i], q, metres[i]))
    const before = want.slice(0, -1)
    const node = headOf(r, before.at(-1)!)
    for (const d of r.out.slice(r.off[node], r.off[node + 1])) {
      const spot = (x: number) => [{ segment: x >> 1, t: 0.5, metres: 0 }]
      const [drive] = finish(drives(r, { spots: spot(want[0]) }, [spot(d)], { leave }))
      const taken = drive?.segments.slice(0, want.length).join()
      if (d === want.at(-1)) expect(taken, String(relation)).toBe(want.join())
      else if (d >> 1 !== before.at(-1)! >> 1) {
        forbidden++
        expect(taken, String(relation)).not.toBe([...before, d].join())
      }
    }
  }
  expect(forbidden).toBeGreaterThanOrEqual(demanded.length)
}, 60_000)

it('gives a class that ends in the evening its whole stay', async () => {
  const all = lotsOf(json('public/data/parking.json'))
  const ruleOf: ParkingSource['parkingAt'] = (lot, arrive, end, permit) => parkingAt(all.find((l) => l.id === lot.id)!, arrive, end, permit)
  const parking: ParkingSource = { lots: () => all, parkingAt: ruleOf, canPark }
  const morning = Date.parse('2027-01-11T09:00:00-08:00')
  const p = await plan(parking, { from: { name: 'Morrissey', lat: 36.98146, lon: -122.01155 }, leave: morning, until: morning + 10 * 3_600_000 })
  if (p.kind === 'ready') for (const { lot, parked, parking: rule } of p.routes) expect(rule).toEqual(ruleOf(lot, new Date(parked), new Date(morning + 10 * 3_600_000), null))
  expect(p.kind).toBe('ready')
})

it('never drives to a closed lot', async () => {
  const closed: Parking = { kind: 'closed', label: 'No parking at night' }
  expect(await plan(source({}, closed))).toEqual({ kind: 'none', near: true })
  expect(await plan(source({ crown: closed }, pay), { lot: 'crown' })).toEqual({ kind: 'none', near: true })
  const from = { name: '', lat: 34.05, lon: -118.24 }
  expect(await plan(source({}, closed), { from })).toEqual({ kind: 'none', near: true, current: 'closed' })
  expect(await plan(source({}, permit), { from })).toEqual({ kind: 'none', near: true, current: 'no-match' })
  expect(await plan(source({ crown: permit }, closed), { from })).toEqual({ kind: 'none', near: true, current: 'no-match' })
})

it('says to park only where this person may', async () => {
  const last = async (rule: Parking) => ready(await plan(source({}, rule))).routes[0].drive.at(-1)!.text
  expect(await last(pay)).toMatch(/^Park at /)
  expect(await last({ kind: 'unknown', label: 'Check the sign' })).toMatch(/^Arrive at .*\. Check the sign$/)
  expect(await last(permit)).toMatch(/^Arrive at .*\. Permit needed$/)
})

it('keeps every bundled ban on approaches up to sixty metres long', () => {
  const index = files.index()
  const r = emptyRoads(index)
  function finish<T>(work: Generator<undefined, T>): T {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  for (const id of ['frame', ...index.tiles.map((t: { id: string }) => t.id)]) finish(addRoads(r, id, file(id)))
  finish(linkRoads(r))
  for (const [lat, lon, bearing, approach, exit] of [
    [37.5439244093, -122.2892221689, 130.78125, 24400, 129510],
    [37.6022226505, -122.0157504218, 47.8125, 123232, 123228],
    [37.7855323949, -122.3968584456, 60.46875, 201692, 144636],
  ]) {
    const spots = snap(r, finish(roadsNear(r, [lat, lon, lat, lon], 1000, 0)), lat, lon, 1000)
    for (const heading of [undefined, bearing]) {
      const [drive] = finish(drives(r, { spots, heading, accuracy: 5 }, [[{ segment: exit >> 1, t: 0.5, metres: 0 }]], { leave }))
      if (!drive) continue
      expect(drive.segments[0] >> 1).toBe(approach >> 1)
      let x = drive.segments[0]
      for (const next of drive.segments.slice(1)) {
        expect(mayTurn(r, x, next, clockOf(leave))).toBe(true)
        x = after(r, x, next)
      }
    }
  }
  let checked = 0
  for (const { bans } of r.parts) {
    for (let i = 0; i < bans.length; i += 1 + (bans[i] & 255)) {
      const path = Array.from(bans.slice(i + 1, i + 1 + (bans[i] & 255)))
      const d = path[0]
      const node = headOf(r, d)
      const roads = [...new Set([...path, ...r.out.slice(r.off[node], r.off[node + 1])].map((x) => x >> 1))]
      for (const m of [0, 2, 6, 15, 25, 60]) {
        if (m >= r.metres[d >> 1]) continue
        const [lon, lat] = lineOf(r, d, 1 - m / r.metres[d >> 1])[0]
        const spots = snap(r, roads, lat, lon, 1000)
        const heading = spots.find((s) => s.segment === d >> 1)!.bearing! + 180 * (d & 1)
        for (const h of [undefined, heading]) {
          const matches = startsOf(r, { spots, heading: h, accuracy: 5 })
          if (matches.some((s) => s.d >> 1 !== d >> 1)) throw Error([d, m, h, JSON.stringify(spots)].join(' '))
          if (matches.some((s) => s.d === d)) checked++
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(50000)
}, 60000)

it('does not cross bundled visitor roads for a second, public destination', () => {
  const index = files.index()
  const r = emptyRoads(index)
  function finish<T>(work: Generator<undefined, T>): T {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  for (const id of ['frame', ...index.tiles.map((t: { id: string }) => t.id)]) finish(addRoads(r, id, file(id)))
  finish(linkRoads(r))
  const publicAt = (n: number) => r.out.slice(r.off[n], r.off[n + 1]).find((x) => !(r.flags[x >> 1] & (PRIVATE | LOCAL)))
  const spot = (d: number) => [{ segment: d >> 1, metres: 0, t: 0.5 }]
  let checked = 0
  for (const d of r.out) {
    if (!(r.flags[d >> 1] & LOCAL)) continue
    const a = publicAt(tailOf(r, d))
    const b = publicAt(headOf(r, d))
    if (a === undefined || b === undefined || a >> 1 === b >> 1) continue
    const [, through] = finish(drives(r, { spots: spot(a) }, [spot(d), spot(b)], { leave }))
    expect(through?.segments.some((x) => r.flags[x >> 1] & LOCAL) ?? false).toBe(false)
    if (++checked === 12) break
  }
  expect(checked).toBe(12)
}, 60000)

it('keeps the true direction with noisy town and freeway positions', () => {
  const index = files.index()
  const r = emptyRoads(index)
  function finish<T>(work: Generator<undefined, T>): T {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  for (const id of ['frame', ...index.tiles.map((t: { id: string }) => t.id)]) finish(addRoads(r, id, file(id)))
  finish(linkRoads(r))
  const town: number[] = []
  const freeway: number[] = []
  for (let s = 0; s < r.flags.length; s++) {
    const flags = r.flags[s]
    if (!(flags & (FORWARD | BACK)) || flags & (PRIVATE | LOCAL) || r.metres[s] < 30) continue
    const lat = r.lat[r.a[s]] / 1e5
    const lon = r.lon[r.a[s]] / 1e5
    if (flags & FREEWAY) freeway.push(s)
    if (lat > 36.93 && lat < 37.06 && lon > -122.15 && lon < -121.9) town.push(s)
  }
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const noise = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random())
  for (const roads of [town, freeway]) {
    for (const error of [4, 8]) {
      const misses = [0, 0]
      for (let i = 0; i < 200; i++) {
        const s = roads[Math.floor(random() * roads.length)]
        const flags = r.flags[s]
        const d = 2 * s + Number(!(flags & FORWARD) || ((flags & BACK) && random() < 0.5))
        const [[x, y], [nextX, nextY]] = lineOf(r, d, 0.5)
        const k = Math.cos(y * Math.PI / 180)
        const bearing = Math.atan2((nextX - x) * k, nextY - y) * 180 / Math.PI
        const lat = y + noise() * error / 111320
        const lon = x + noise() * error / (111320 * k)
        const spots = snap(r, finish(roadsNear(r, [lat, lon, lat, lon], 100, 0)), lat, lon, 100)
        for (const [j, heading] of [bearing + noise() * 6, undefined].entries()) {
          if (!startsOf(r, { spots, heading, accuracy: 1.5 * error }).some((m) => m.d === d)) misses[j]++
        }
      }
      expect(Math.max(...misses)).toBeLessThanOrEqual(error === 4 ? 4 : 6)
    }
  }
}, 60000)
