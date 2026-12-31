import { expect, it } from 'vitest'
import { BACK, FORWARD, LINK, LOCAL, PRIVATE, ROUNDABOUT, SERVICE, addRoads, drives, emptyRoads, linkRoads, nameOf, roadsNear, snap, startsOf, type Drive, type Start } from '../src/routing/roads'
import { driveDistance, spokenDistance } from '../src/routing/distances'
import { driveSteps } from '../src/routing/turns'
import type { SpeedFactor } from '../src/routing/drive-types'

type Way = [from: number, to: number, name: string, o?: { flags?: number; kmh?: number; ref?: string }]
const both = FORWARD | BACK

/** A file as data-pipeline/build_road_graph.py writes it, for nodes on a grid of about 100 m. */
function town(nodes: [x: number, y: number][], ways: Way[], bans: number[][] = [], hours?: [number, number, number][][]) {
  const names = [...new Set(['', ...ways.flatMap(([, , name, o]) => [name, o?.ref ?? ''])])]
  const text = new TextEncoder().encode(JSON.stringify(names))
  const at = ([x, y]: [number, number]) => [3700000 + y * 90, -12200000 + x * 112]
  const turn = (a: number, b: number) => {
    const [dy, dx] = [nodes[b][1] - nodes[a][1], nodes[b][0] - nodes[a][0]]
    return Math.round((Math.atan2(dx, dy) / (2 * Math.PI)) * 256) & 255
  }
  const ban = bans.flatMap((b) => [b.length | (hours ? 256 : 0), ...b])
  const n = ways.length
  const parts: ArrayBufferView[] = [
    new Uint32Array([0x31445257, nodes.length, n, 0, ban.length, text.length, 0, 0]),
    new Int32Array(nodes.map((p) => at(p)[0])), new Int32Array(nodes.map((p) => at(p)[1])),
    new Uint32Array(ways.map((w) => w[0])), new Uint32Array(ways.map((w) => w[1])),
    new Float32Array(ways.map(([a, b]) => 100 * Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]))),
    new Uint32Array(n + 1), new Uint32Array(ban), new Int16Array(0),
    new Uint16Array(ways.map((w) => names.indexOf(w[2]))), new Uint16Array(ways.map((w) => names.indexOf(w[3]?.ref ?? ''))),
    new Uint8Array(ways.map((w) => w[3]?.kmh ?? 36)), new Uint8Array(ways.map((w) => w[3]?.flags ?? both)),
    new Uint8Array(ways.map(([a, b]) => turn(a, b))), new Uint8Array(ways.map(([a, b]) => turn(a, b))),
    new Uint8Array(nodes.length), text,
  ]
  const file = new Uint8Array(parts.reduce((sum, p) => sum + p.byteLength, 0))
  let o = 0
  for (const p of parts) {
    file.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o)
    o += p.byteLength
  }
  const r = emptyRoads({ source: '', date: '', area: [-123, 36, -121, 38], nodes: nodes.length, segments: n, tiles: [], hours })
  finish(addRoads(r, 'frame', file.buffer))
  finish(linkRoads(r))
  const segment = (name: string) => ways.findIndex((w) => w[2] === name)
  const go = (from: string, to: string, o: { t?: number; end?: number; heading?: number; speedFactor?: SpeedFactor; leave?: number } = {}): Drive | null => {
    const start: Start = { spots: [{ segment: segment(from), t: o.t ?? 0.5, metres: 0 }], heading: o.heading }
    return finish(drives(r, start, [[{ segment: segment(to), t: o.end ?? 0.5, metres: 0 }]], { leave: o.leave ?? 0, speedFactor: o.speedFactor }))[0]
  }
  const names2 = (d: Drive | null) => d?.segments.map((s) => nameOf(r, s >> 1).name)
  return { r, go, names: names2, file: file.buffer }
}
function finish<T>(work: Generator<unknown, T>): T {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

// 0-1-2 along the bottom, 3-4-5 along the top; 6 hangs on 5
const grid: [number, number][] = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [3, 1]]
const streets: Way[] = [[0, 1, 'Low West'], [1, 2, 'Low East'], [3, 4, 'Top West'], [4, 5, 'Top East'], [0, 3, 'West'], [1, 4, 'Mid'], [2, 5, 'East'], [5, 6, 'End']]
const changed = (name: string, o: NonNullable<Way[3]>) => streets.map((w): Way => (w[2] === name ? [w[0], w[1], w[2], o] : w))

it('takes the short way', () => {
  const t = town(grid, streets)
  expect(t.names(t.go('Low West', 'Mid'))).toEqual(['Low West', 'Mid'])
  expect(t.go('Low West', 'Mid')!.metres).toBeCloseTo(100)
})

it('drives a one-way road in its direction only', () => {
  const t = town(grid, changed('Mid', { flags: BACK }))
  expect(t.names(t.go('Low West', 'Mid'))).toEqual(['Low West', 'West', 'Top West', 'Mid'])
})

it('stays on one road when the end is ahead, and goes round when it is behind on a one-way', () => {
  const t = town(grid, changed('Low West', { flags: FORWARD }))
  expect(t.go('Low West', 'Low West', { t: 0.2, end: 0.7 })!.metres).toBeCloseTo(50)
  expect(t.names(t.go('Low West', 'Low West', { t: 0.7, end: 0.2 }))).toEqual(['Low West', 'Mid', 'Top West', 'West', 'Low West'])
})

it('obeys a forbidden turn, and one forbidden only after another road', () => {
  const [low, mid, top] = [0, 5, 3]
  expect(town(grid, streets, [[2 * low, 2 * mid]]).go('Low West', 'Mid', { heading: 90 })!.segments).not.toEqual([2 * low, 2 * mid])
  const chain = town(grid, streets, [[2 * low, 2 * mid, 2 * top]])
  expect(chain.names(chain.go('Low West', 'Top East', { t: 0.9 }))).not.toEqual(['Low West', 'Mid', 'Top East'])
  expect(chain.names(chain.go('Low East', 'Top East', { t: 0.1 }))).toEqual(['Low East', 'Mid', 'Top East'])
})

it('turns round at a dead end only', () => {
  const t = town(grid, streets)
  expect(t.names(t.go('End', 'Top East', { t: 0.5, heading: 90 }))).toEqual(['End', 'End', 'Top East'])
  const d = t.go('Top East', 'Low East', { heading: 90, t: 0.5 })!
  for (let i = 1; i < d.segments.length; i++) expect(d.segments[i]).not.toBe(d.segments[i - 1] ^ 1)
})

it('leaves a private road but never enters one', () => {
  const t = town(grid, changed('Mid', { flags: both | PRIVATE }))
  expect(t.names(t.go('Mid', 'Low West', { t: 0.4 }))).toEqual(['Mid', 'Low West'])
  expect(t.names(t.go('Low East', 'Top West', { t: 0.1 }))).not.toContain('Mid')
  expect(t.go('Low West', 'Mid')).toBeNull()
})

it('goes into a visitor road only for a place on it', () => {
  const t = town(grid, changed('Mid', { flags: both | LOCAL }))
  expect(t.names(t.go('Low East', 'Top West', { t: 0.1 }))).not.toContain('Mid')
  const there = t.go('Low West', 'Mid')!
  expect(t.names(there)).toEqual(['Low West', 'Mid'])
  expect(there.seconds).toBeLessThan(60)
})

it('never goes through a visitor road, also when there is no other way', () => {
  const line: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]
  const ways = (o: NonNullable<Way[3]>): Way[] => [[0, 1, 'A'], [1, 2, 'B', { flags: both | LOCAL }], [2, 3, 'C', o], [3, 4, 'D']]
  const t = town(line, ways({}))
  expect(t.go('A', 'C')).toBeNull()
  expect(t.names(t.go('B', 'C'))).toEqual(['B', 'C'])
  expect(t.names(t.go('A', 'B'))).toEqual(['A', 'B'])
  const area = town(line, ways({ flags: both | LOCAL }))
  expect(area.names(area.go('A', 'C'))).toEqual(['A', 'B', 'C'])
  expect(area.go('A', 'D')).toBeNull()
  const home = town(line, [['Home', PRIVATE], ['B', LOCAL], ['C', 0], ['D', 0]].map(([name, f], i): Way => [i, i + 1, name as string, { flags: both | (f as number) }]))
  expect(home.names(home.go('Home', 'D'))).toEqual(['Home', 'B', 'C', 'D'])
})

it('a goal in one visitor area opens no way through it to another goal', () => {
  const { r } = town([[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 1, 'A'], [1, 2, 'B', { flags: both | LOCAL }], [2, 3, 'C']])
  const spot = (segment: number) => [{ segment, t: 0.5, metres: 0 }]
  const found = finish(drives(r, { spots: spot(0) }, [spot(1), spot(2)], { leave: 0 }))
  expect(found.map((d) => d?.segments.length)).toEqual([2, undefined])
})

it('keeps a legal way that shares its middle road with a ban', () => {
  // The ban is for cars from Low West, which come to Mid first. A car from Low East may go on.
  const { r } = town(grid, streets, [[0, 10, 6]])
  const spots = [{ segment: 0, t: 0.95, metres: 0 }, { segment: 1, t: 0.4, metres: 0 }]
  const [d] = finish(drives(r, { spots }, [[{ segment: 3, t: 0.5, metres: 0 }]], { leave: 0 }))
  expect(d!.segments).toEqual([3, 10, 6])
})

it('a ban counts at its hours, and ten minutes around them', () => {
  // Monday to Friday, 7 to 9, and Saturday from 22:00 to 2:00.
  const t = town(grid, streets, [[0, 10]], [[[31, 420, 540], [32, 1320, 1560]]])
  const at = (when: string) => t.names(t.go('Low West', 'Mid', { heading: 90, leave: Date.parse(when) }))!.length === 2
  expect(['2027-01-11T08:00:00-08:00', '2027-01-11T06:52:00-08:00', '2027-01-17T01:30:00-08:00', '2027-07-12T08:00:00-07:00'].map(at)).toEqual([false, false, false, false])
  expect(['2027-01-11T06:30:00-08:00', '2027-01-11T09:20:00-08:00', '2027-01-10T08:00:00-08:00', '2027-01-16T01:30:00-08:00'].map(at)).toEqual([true, true, true, true])
})

it('a car just before a junction does not start behind a forbidden turn', () => {
  const t = town(grid, streets, [[0, 10]])
  const go = (lon: number, heading?: number, lat = 37) => {
    const spots = snap(t.r, finish(roadsNear(t.r, [lat, lon, lat, lon], 200, 0)), lat, lon, 200)
    return finish(drives(t.r, { spots, heading }, [[{ segment: 5, t: 0.8, metres: 0 }]], { leave: 0 }))[0]!.segments
  }
  expect(go(-121.9989472, 90)[0]).toBe(0)
  expect(go(-121.9989472, 90)).not.toContain(10)
  // Half way through the turn both roads fit, and the ban still holds.
  expect(go(-121.9989472, 45)).not.toEqual([10])
  expect(go(-121.99888, 0, 37.0003)).toEqual([10])
})

it('asks for traffic on numbered roads, at the time the car is there, and slows down for it', () => {
  const ways: Way[] = [[0, 1, 'Low West'], [1, 2, 'Low East', { ref: 'CA 17' }], [2, 5, 'East']]
  const t = town(grid, ways)
  const asked: { ref?: string; bearing: number; at: number }[] = []
  const slow = t.go('Low West', 'East', { leave: 1_000_000, speedFactor: (road, at) => (asked.push({ ref: road.ref, bearing: road.bearing, at: at.getTime() }), 0.5) })!
  expect(new Set(asked.map((a) => a.ref))).toEqual(new Set(['CA 17']))
  expect(asked[0].bearing).toBeCloseTo(90)
  expect(asked[0].at).toBe(1_000_000 + 5000)
  expect(slow.seconds - t.go('Low West', 'East')!.seconds).toBeCloseTo(10)
  expect(t.go('Low West', 'East', { speedFactor: () => NaN })!.seconds).toBeCloseTo(t.go('Low West', 'East')!.seconds)
  expect(Number.isFinite(t.go('Low West', 'East', { speedFactor: () => 0 })!.seconds)).toBe(true)
})

it('finds the road beside a place', () => {
  const { r } = town(grid, streets)
  const [lat, lon] = [36.9999, -122.0 + 0.0005]
  const list = finish(roadsNear(r, [lat, lon, lat, lon], 200, 0))
  const [first] = snap(r, list, lat, lon, 200)
  expect(nameOf(r, first.segment).name).toBe('Low West')
  expect(first.metres).toBeCloseTo(11, 0)
  expect(snap(r, list, lat, lon, 5)).toEqual([])
})

it('names turns, and says nothing where the road just goes on', () => {
  const t = town(grid, streets)
  const steps = driveSteps(t.r, t.go('Low West', 'East', { heading: 90 })!, 'Park at Lot 1')
  expect(steps.map((s) => s.text)).toEqual(['Start on Low West', 'Turn left onto East', 'Park at Lot 1'])
  expect(steps[0].metres).toBeCloseTo(150)
  expect(steps.reduce((sum, s) => sum + s.metres, 0)).toBeCloseTo(200)
})

it('counts the exits of a roundabout', () => {
  // a ring 0-1-2-3, driven against the clock, with a road at each corner
  const ring: Way[] = [[0, 1, 'Ring', { flags: FORWARD | ROUNDABOUT }], [1, 2, 'Ring', { flags: FORWARD | ROUNDABOUT }], [2, 3, 'Ring', { flags: FORWARD | ROUNDABOUT }], [3, 0, 'Ring', { flags: FORWARD | ROUNDABOUT }]]
  const t = town([[0, 0], [1, 0], [1, 1], [0, 1], [0, -1], [2, 0], [1, 2], [-1, 1]], [...ring, [4, 0, 'South'], [1, 5, 'East'], [2, 6, 'North'], [3, 7, 'West']])
  const steps = driveSteps(t.r, t.go('South', 'North')!, 'Park at Lot 1')
  expect(steps.map((s) => s.text)).toEqual(['Start on South', 'At the roundabout, take the 2nd exit onto North', 'Park at Lot 1'])
})

it('keeps out of car parks on the way', () => {
  const t = town(grid, changed('Mid', { flags: both | SERVICE }))
  expect(t.names(t.go('Low West', 'Top West', { t: 0.6 }))).not.toContain('Mid')
})

it('gives distances as road signs do', () => {
  expect([20, 100, 161, 2000, 30_000].map(driveDistance)).toEqual(['50 ft', '350 ft', '0.1 mi', '1.2 mi', '19 mi'])
  expect([100, 400, 805, 1609, 5000].map(spokenDistance)).toEqual(['300 feet', 'a quarter mile', 'half a mile', '1 mile', '3 miles'])
})

it('refuses a damaged file', () => {
  const r = emptyRoads({ source: '', date: '', area: [], nodes: 1, segments: 1, tiles: [] })
  expect(() => finish(addRoads(r, 'frame', new ArrayBuffer(64)))).toThrow('Bad road file')
  expect(() => finish(addRoads(r, 'frame', new ArrayBuffer(8)))).toThrow('Bad road file')
})

it('refuses a file that is not the one of the index, and takes the right one after it', () => {
  const { file } = town(grid, streets)
  const index = { source: '', date: '', area: [], nodes: 7, segments: 8, tiles: [], files: { frame: [file.byteLength, 0, 7, 0, 8] } }
  const r = emptyRoads(index)
  const empty = new Uint8Array(38)
  new Uint32Array(empty.buffer, 0, 8).set([0x31445257, 0, 0, 0, 0, 2, 0, 0])
  empty.set(new TextEncoder().encode('[]'), 36)
  for (const bad of [empty.buffer, file.slice(0, -1), town(grid, streets.slice(1)).file]) {
    expect(() => finish(addRoads(r, 'frame', bad))).toThrow('Bad road file')
    expect([r.loaded.size, r.parts.length, r.a.some(Boolean)]).toEqual([0, 0, false])
  }
  finish(addRoads(r, 'frame', file))
  expect(r.loaded.has('frame')).toBe(true)
})

it('keeps the approach over short links until the car crosses', () => {
  for (const length of [0.02, 0.06, 0.2]) {
    const { r } = town([[0, 0], [1, 0], [1 + length, 0], [2, 0]], [
      [0, 1, 'A', { flags: FORWARD }], [1, 2, 'B'], [2, 3, 'C'],
    ], [[0, 2, 4]])
    for (const m of [0, 1, 2, 6, 15, 25, 60, -1]) {
      const spots = snap(r, [2, 1, 0], 37, -122 + 0.00112 * (1 - m / 100), 1000)
      for (const heading of [undefined, 45, 90]) {
        const [drive] = finish(drives(r, { spots, heading, accuracy: 5 }, [[{ segment: 2, t: 0.5, metres: 0 }]], { leave: 0 }))
        if (m < 0) expect(drive?.segments).toEqual([2, 4])
        else expect(drive).toBeNull()
      }
    }
  }
})

it('does not switch to a parallel road or drive against traffic', () => {
  for (const flags of [FORWARD, FORWARD | LINK]) {
    const { r } = town([[0, 0], [1, 0], [0, 0.1], [1, 0.1]], [[0, 1, 'A', { flags }], [2, 3, 'B', { flags }]])
    const spots = [0, 1].map((segment) => ({ segment, t: 0.5, metres: 10 * segment }))
    const goal = [{ segment: 1, t: 0.9, metres: 0 }]
    for (const heading of [90, 270]) expect(finish(drives(r, { spots, heading, accuracy: 3 }, [goal], { leave: 0 }))).toEqual([null])
    expect(finish(drives(r, { spots: spots.slice(1), heading: 270 }, [goal], { leave: 0 }))).toEqual([null])
  }
})

it('grants an exit only along the path from home, independent of other goals', () => {
  for (const flags of [both, FORWARD]) {
    for (const depth of [1, 2, 3]) {
      const nodes: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]]
      const ways: Way[] = [[0, 1, 'A'], [1, 2, 'B', { flags: flags | LOCAL }], [2, 3, 'C'], [3, 4, 'D', { flags: flags | LOCAL }], [4, 5, 'E']]
      let last = 1
      for (let i = 1; i <= depth; i++) {
        const home = nodes.push([1, i * 0.3]) - 1
        ways.push([home, last, 'Home', { flags: flags | PRIVATE }])
        last = home
      }
      const { r } = town(nodes, ways)
      const spot = (segment: number) => [{ segment, t: 0.5, metres: 0 }]
      for (const m of [1, 2, 6, 12, 25, 60]) {
        const spots = snap(r, ways.map((_, i) => i), 37, -122 + 0.00112 * (1 - m / 100), 1000)
        for (const goals of [[2], [1, 2, 3, 4], [4, 3, 2, 1]]) {
          const paths = finish(drives(r, { spots }, goals.map(spot), { leave: 0 }))
          expect(paths.map(Boolean)).toEqual(goals.map((g) => g === 1))
        }
      }
      const paths = finish(drives(r, { spots: spot(ways.length - 1) }, [2, 3, 4].map(spot), { leave: 0 }))
      expect(paths.map(Boolean)).toEqual([true, true, false])
    }
  }
})

it('keeps uncertain starts until a course separates them', () => {
  const { r } = town([[0, 0], [1, 0], [1, 0.05], [0, 0.05]], [
    [0, 1, 'East', { flags: FORWARD }], [2, 3, 'West', { flags: FORWARD }],
  ])
  const spots = [{ segment: 0, t: 0.5, metres: 1 }, { segment: 1, t: 0.5, metres: 4 }]
  const directions = (accuracy: number, heading?: number) => startsOf(r, { spots, accuracy, heading }).map((m) => m.d)
  expect(directions(5)).toEqual([0, 2])
  expect(directions(5, 270)).toEqual([2])
  expect(directions(5, 90)).toEqual([0])
  expect(directions(2, 270)).toEqual([])
  expect(directions(2)).toEqual([0])
})
