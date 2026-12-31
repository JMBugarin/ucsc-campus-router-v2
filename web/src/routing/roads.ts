import { clockOf } from '../data/parking'
import type { RoadIndex, SpeedFactor } from './drive-types'

/** Flags of a road segment, as data-pipeline/build_road_graph.py writes them. */
export const FORWARD = 1
export const BACK = 2
export const ROUNDABOUT = 4
export const LINK = 8
export const PRIVATE = 16
export const LOCAL = 32
export const FREEWAY = 64
export const SERVICE = 128

const MAGIC = 0x31445257
const DEG = Math.PI / 180
/** metres in 1e-5 degrees of latitude */
const UNIT = 1.11195

interface Part {
  firstSegment: number
  segments: number
  bend: Uint32Array
  bends: Int16Array
  name: Uint16Array
  ref: Uint16Array
  names: string[]
  bans: Uint32Array
}

/**
 * The loaded roads. Segments and nodes keep their number in the whole network, and what is not loaded has no flags. A
 * directed segment is 2 * segment, plus 1 when driven from b to a.
 */
export interface Roads {
  index: RoadIndex
  loaded: Set<string>
  lat: Int32Array
  lon: Int32Array
  signal: Uint8Array
  a: Uint32Array
  b: Uint32Array
  metres: Float32Array
  kmh: Uint8Array
  flags: Uint8Array
  start: Uint8Array
  end: Uint8Array
  /** the directed segments that leave node n are out[off[n]] to out[off[n + 1]] */
  off: Uint32Array
  out: Uint32Array
  /**
   * The search knows a car by its last directed segment, or where a longer ban has begun, by a number from 2 * segments
   * up that stands for all of the ban so far. `segs` has the last segment of these, and `under` what is left without the
   * oldest segment. Turns are kept by where the car is and where it goes: `bans` with their hours, `onward` the next number.
   */
  bans: Map<number, number[]>
  onward: Map<number, number>
  segs: number[]
  under: number[]
  /** 1 for the segments that a ban goes over before its last */
  banned: Uint8Array
  /** the area for visitors only that a junction is in */
  zone: Map<number, number>
  parts: Part[]
  /** how many files the junctions join; fewer than loaded when a plan stopped half way */
  linked: number
  best: Float64Array
  prev: Int32Array
}

export function emptyRoads(index: RoadIndex): Roads {
  const { nodes: n, segments: m } = index
  return {
    index, loaded: new Set(), parts: [], linked: 0, bans: new Map(), onward: new Map(), segs: [], under: [], zone: new Map(),
    lat: new Int32Array(n), lon: new Int32Array(n), signal: new Uint8Array(n),
    a: new Uint32Array(m), b: new Uint32Array(m), metres: new Float32Array(m), kmh: new Uint8Array(m), flags: new Uint8Array(m),
    start: new Uint8Array(m), end: new Uint8Array(m), off: new Uint32Array(n + 1), out: new Uint32Array(0), banned: new Uint8Array(2 * m),
    best: new Float64Array(0), prev: new Int32Array(0),
  }
}

const SHIFT = 1 << 20
const turnKey = (at: number, to: number) => at * SHIFT + to
/** The directed segment that a number of the search ends on. */
const segOf = (r: Roads, x: number) => (x < r.banned.length ? x : r.segs[x - r.banned.length])

/** Reads a file into the network, or throws and leaves the network as it was. `linkRoads` joins it to the others. */
export function* addRoads(r: Roads, id: string, file: ArrayBuffer): Generator<undefined, void> {
  if (r.loaded.has(id)) return
  const bad = () => new Error('Bad road file ' + id)
  if (file.byteLength < 32) throw bad()
  const [magic, nodes, segments, bends, banWords, nameBytes, firstNode, firstSegment] = new Uint32Array(file, 0, 8)
  const size = 36 + 9 * nodes + 24 * segments + 4 * banWords + 4 * bends + nameBytes
  const known = r.index.files?.[id] ?? [size, firstNode, nodes, firstSegment, segments]
  if (magic !== MAGIC || firstNode + nodes > r.index.nodes || firstSegment + segments > r.index.segments ||
    [size, firstNode, nodes, firstSegment, segments].some((x, i) => x !== known[i]) || size !== file.byteLength) throw bad()
  let at = 32
  const take = <T>(make: new (b: ArrayBuffer, o: number, n: number) => T, count: number, bytes: number): T => {
    const part = new make(file, at, count)
    at += count * bytes
    return part
  }
  const lat = take(Int32Array, nodes, 4)
  const lon = take(Int32Array, nodes, 4)
  const a = take(Uint32Array, segments, 4)
  const b = take(Uint32Array, segments, 4)
  const metres = take(Float32Array, segments, 4)
  const bend = take(Uint32Array, segments + 1, 4)
  const bans = take(Uint32Array, banWords, 4)
  const steps = take(Int16Array, 2 * bends, 2)
  const name = take(Uint16Array, segments, 2)
  const ref = take(Uint16Array, segments, 2)
  const kmh = take(Uint8Array, segments, 1)
  const flags = take(Uint8Array, segments, 1)
  const start = take(Uint8Array, segments, 1)
  const end = take(Uint8Array, segments, 1)
  const signal = take(Uint8Array, nodes, 1)
  const text = take(Uint8Array, nameBytes, 1)
  yield undefined
  let json = ''
  for (let i = 0; i < text.length; i += 4096) json += String.fromCharCode(...text.subarray(i, i + 4096))
  const names = JSON.parse(json) as string[]
  yield undefined
  r.lat.set(lat, firstNode)
  r.lon.set(lon, firstNode)
  r.signal.set(signal, firstNode)
  r.a.set(a, firstSegment)
  r.b.set(b, firstSegment)
  r.metres.set(metres, firstSegment)
  r.kmh.set(kmh, firstSegment)
  r.flags.set(flags, firstSegment)
  r.start.set(start, firstSegment)
  r.end.set(end, firstSegment)
  r.parts.push({ firstSegment, segments, bend, bends: steps, name, ref, names, bans })
  r.loaded.add(id)
}

/** Numbers what the search has to remember of the bans of all parts. */
function* linkBans(r: Roads): Generator<undefined, void> {
  const { bans, onward, segs, under, banned } = r
  bans.clear()
  onward.clear()
  segs.length = under.length = 0
  const paths: number[][] = []
  let count = 0
  for (const { bans: list } of r.parts) {
    for (let i = 0; i < list.length; i += (list[i] & 255) + 1) {
      if (++count % 512 === 0) yield undefined
      const turn = Array.from(list.subarray(i + 1, i + 1 + (list[i] & 255)))
      let x = turn[0]
      banned[x] = 1
      for (let k = 1; k < turn.length - 1; k++) {
        const key = turnKey(x, turn[k])
        let next = onward.get(key)
        if (next === undefined) {
          next = banned.length + segs.length
          onward.set(key, next)
          segs.push(turn[k])
          paths.push(turn.slice(0, k + 1))
        }
        x = next
        banned[turn[k]] = 1
      }
      const key = turnKey(x, turn[turn.length - 1])
      bans.set(key, [...(bans.get(key) ?? []), list[i] >>> 8])
    }
  }
  const numberOf = (path: number[]) => path.slice(1).reduce<number | undefined>((x, d) => (x === undefined ? x : onward.get(turnKey(x, d))), path[0])
  for (const path of paths) {
    let k = 1
    while (numberOf(path.slice(k)) === undefined) k++
    under.push(numberOf(path.slice(k))!)
  }
}

/** Joins the visitor roads that touch into areas. */
function linkZones(r: Roads) {
  const { a, b, flags, parts, zone } = r
  zone.clear()
  const root = (n: number): number => {
    let top = n
    while (zone.get(top) !== undefined && zone.get(top) !== top) top = zone.get(top)!
    return top
  }
  for (const p of parts) {
    for (let s = p.firstSegment, end = s + p.segments; s < end; s++) {
      if (!(flags[s] & LOCAL)) continue
      const top = root(a[s])
      zone.set(top, top)
      zone.set(root(b[s]), top)
    }
  }
  for (const n of zone.keys()) zone.set(n, root(n))
}

/** Joins the loaded parts at their junctions. */
export function* linkRoads(r: Roads): Generator<undefined, void> {
  const { a, b, flags, off, parts } = r
  off.fill(0)
  let count = 0
  const each = function* (use: (node: number, d: number) => void) {
    for (const p of parts) {
      for (let s = p.firstSegment, end = s + p.segments; s < end; s++) {
        if (flags[s] & FORWARD) use(a[s], 2 * s)
        if (flags[s] & BACK) use(b[s], 2 * s + 1)
        if (s % 8192 === 0) yield undefined
      }
    }
  }
  yield* each((n) => {
    off[n + 1]++
    count++
  })
  for (let n = 0; n < r.index.nodes; n++) {
    off[n + 1] += off[n]
    if (n % 32768 === 0) yield undefined
  }
  const fill = off.slice(0, -1)
  const out = new Uint32Array(count)
  yield* each((n, d) => {
    out[fill[n]++] = d
  })
  r.out = out
  yield* linkBans(r)
  linkZones(r)
  const size = r.banned.length + r.segs.length
  if (r.best.length !== size) {
    r.best = new Float64Array(size)
    r.prev = new Int32Array(size)
  }
  r.linked = parts.length
}

const partOf = (r: Roads, s: number) => r.parts.find((p) => s >= p.firstSegment && s < p.firstSegment + p.segments)!

export function nameOf(r: Roads, s: number): { name: string; ref: string } {
  const p = partOf(r, s)
  const i = s - p.firstSegment
  return { name: p.names[p.name[i]], ref: p.names[p.ref[i]] }
}

/** The points of a segment from a to b as [lon, lat] in 1e-5 degrees. */
function bendsOf(r: Roads, s: number): number[] {
  const p = partOf(r, s)
  const i = s - p.firstSegment
  let lat = r.lat[r.a[s]]
  let lon = r.lon[r.a[s]]
  const pts = [lon, lat]
  for (let k = p.bend[i]; k < p.bend[i + 1]; k++) {
    lat += p.bends[2 * k]
    lon += p.bends[2 * k + 1]
    pts.push(lon, lat)
  }
  pts.push(r.lon[r.b[s]], r.lat[r.b[s]])
  return pts
}

/** A directed segment as [lon, lat] points, from the share `from` to the share `to` of its length as driven. */
export function lineOf(r: Roads, d: number, from = 0, to = 1): [number, number][] {
  const flat = bendsOf(r, d >> 1)
  const pts: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i] / 1e5, flat[i + 1] / 1e5])
  if (d & 1) pts.reverse()
  if (from <= 0 && to >= 1) return pts
  const k = Math.cos(pts[0][1] * DEG)
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * k, pts[i][1] - pts[i - 1][1]))
  const total = cum[cum.length - 1]
  const at = (share: number): [number, number] => {
    const want = share * total
    let i = 1
    while (i < pts.length - 1 && cum[i] < want) i++
    const u = cum[i] === cum[i - 1] ? 0 : Math.max(0, Math.min(1, (want - cum[i - 1]) / (cum[i] - cum[i - 1])))
    return [pts[i - 1][0] + u * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + u * (pts[i][1] - pts[i - 1][1])]
  }
  return [at(from), ...pts.filter((_, i) => cum[i] > from * total && cum[i] < to * total), at(to)]
}

export const headOf = (r: Roads, d: number) => (d & 1 ? r.a[d >> 1] : r.b[d >> 1])
export const tailOf = (r: Roads, d: number) => (d & 1 ? r.b[d >> 1] : r.a[d >> 1])
/** The direction of travel where a directed segment starts and ends, in 256ths of a turn from north. */
export const leaving = (r: Roads, d: number) => (d & 1 ? (r.end[d >> 1] + 128) & 255 : r.start[d >> 1])
export const arriving = (r: Roads, d: number) => (d & 1 ? (r.start[d >> 1] + 128) & 255 : r.end[d >> 1])

/** Degrees to the right (left is negative) from one directed segment into the next. */
export function turnAngle(r: Roads, from: number, to: number): number {
  const by = (leaving(r, to) - arriving(r, from) + 384) % 256
  return ((by - 128) * 360) / 256
}

/** The clock at a turn is an estimate. */
const EARLY_LATE = 10

function applies(r: Roads, hours: number, clock: number): boolean {
  if (hours === 0) return true
  const today = Math.floor(clock / 1440)
  return r.index.hours![hours - 1].some(([days, from, to]) => [-1, 0, 1].some((k) => {
    const day = today + k
    // 1970 began on a Thursday.
    return (days >> ((day + 3) % 7)) & 1 && day * 1440 + from < clock + EARLY_LATE && day * 1440 + to > clock - EARLY_LATE
  }))
}

/** Where the search is after `to`. */
export function after(r: Roads, x: number, to: number): number {
  while (r.banned[segOf(r, x)]) {
    const next = r.onward.get(turnKey(x, to))
    if (next !== undefined) return next
    if (x < r.banned.length) break
    x = r.under[x - r.banned.length]
  }
  return to
}

/** Whether a car that is at `x` in the search may drive `to` next, at a time of `clockOf`. */
export function mayTurn(r: Roads, x: number, to: number, clock: number): boolean {
  const from = segOf(r, x)
  if (r.flags[to >> 1] & PRIVATE && !(r.flags[from >> 1] & PRIVATE)) return false
  while (r.banned[from]) {
    if (r.bans.get(turnKey(x, to))?.some((hours) => applies(r, hours, clock))) return false
    if (x < r.banned.length) break
    x = r.under[x - r.banned.length]
  }
  return true
}

/** A point on a road: segment, share of its length from a, and how far from the place asked for. */
export interface RoadSpot {
  segment: number
  t: number
  metres: number
  /** degrees from north there, from a to b */
  bearing?: number
}

/** The loaded segments that may come within `metres` of a box (south, west, north, east) and a car may use. */
export function* roadsNear(r: Roads, box: [number, number, number, number], metres: number, avoid: number): Generator<undefined, number[]> {
  const [south, west, north, east] = box.map((v) => v * 1e5)
  const k = Math.cos(box[0] * DEG)
  const list: number[] = []
  for (const p of r.parts) {
    for (let s = p.firstSegment, end = s + p.segments; s < end; s++) {
      if (s % 8192 === 0) yield undefined
      if (r.flags[s] & avoid || !(r.flags[s] & (FORWARD | BACK))) continue
      const far = (r.metres[s] + metres) / UNIT
      const n = r.a[s]
      if (r.lat[n] < south - far || r.lat[n] > north + far || r.lon[n] < west - far / k || r.lon[n] > east + far / k) continue
      list.push(s)
    }
  }
  return list
}

/** The nearest of some roads to a place, nearest first, up to `spread` metres further away than the nearest. */
export function snap(r: Roads, list: number[], lat: number, lon: number, most: number, spread = 25): RoadSpot[] {
  const k = Math.cos(lat * DEG)
  let limit = most
  const found: RoadSpot[] = []
  for (const s of list) {
    const far = (r.metres[s] + limit) / UNIT
    if (Math.abs(r.lat[r.a[s]] - lat * 1e5) > far) continue
    const spot = onSegment(r, s, lon * 1e5, lat * 1e5, k)
    if (spot.metres > limit) continue
    found.push(spot)
    limit = Math.min(limit, spot.metres + spread)
  }
  return found.filter((f) => f.metres <= limit).sort((p, q) => p.metres - q.metres)
}

function onSegment(r: Roads, s: number, x: number, y: number, k: number): RoadSpot {
  const pts = bendsOf(r, s)
  let along = 0
  let best = Infinity
  let where = 0
  let bearing = 0
  for (let i = 2; i < pts.length; i += 2) {
    const ax = (pts[i - 2] - x) * k
    const ay = pts[i - 1] - y
    const dx = (pts[i] - pts[i - 2]) * k
    const dy = pts[i + 1] - pts[i - 1]
    const l2 = dx * dx + dy * dy
    const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2))
    const off = Math.hypot(ax + u * dx, ay + u * dy)
    const long = Math.sqrt(l2)
    if (off < best) {
      best = off
      where = along + u * long
      bearing = (Math.atan2(dx, dy) / DEG + 360) % 360
    }
    along += long
  }
  return { segment: s, t: along > 0 ? where / along : 0, metres: best * UNIT, bearing }
}

/** Seconds that a light, a turn and the end of a dead end take on average. */
const LIGHT_S = 9
const LEFT_S = 7
const RIGHT_S = 3
const SHARP_S = 12
const BACK_S = 25
/** Not time: keeps a drive out of car parks. */
const SERVICE_S = 25

function turnSeconds(r: Roads, from: number, to: number, exits: number): number {
  const node = headOf(r, from)
  let s = r.signal[node] ? LIGHT_S : 0
  if (to === (from ^ 1)) return s + BACK_S
  if (exits < 3 || (r.flags[from >> 1] | r.flags[to >> 1]) & ROUNDABOUT) return s
  const angle = turnAngle(r, from, to)
  if (angle > 150 || angle < -150) s += SHARP_S
  else if (angle > 35) s += RIGHT_S
  else if (angle < -35) s += r.flags[from >> 1] & LINK ? RIGHT_S : LEFT_S
  return s
}

const detour = (r: Roads, from: number, to: number) => (r.flags[to >> 1] & ~r.flags[from >> 1] & SERVICE ? SERVICE_S : 0)

const FASTEST = 113 / 3.6
const MOST = 1.15

export interface Travel {
  leave: number
  speedFactor?: SpeedFactor
}

/** Seconds along a whole directed segment that a car starts on `after` seconds from the start. */
function driveSeconds(r: Roads, d: number, after: number, { leave, speedFactor }: Travel): number {
  const s = d >> 1
  const free = (r.metres[s] * 3.6) / r.kmh[s]
  if (!speedFactor) return free
  // Only numbered roads have traffic sensors.
  const { ref } = nameOf(r, s)
  if (!ref) return free
  const n = tailOf(r, d)
  const factor = speedFactor({ ref, lat: r.lat[n] / 1e5, lng: r.lon[n] / 1e5, bearing: (leaving(r, d) * 360) / 256 }, new Date(leave + after * 1000))
  return free / (Number.isFinite(factor) ? Math.min(MOST, Math.max(0.05, factor)) : 1)
}

class Heap {
  private key = new Float64Array(4096)
  private val = new Int32Array(4096)
  size = 0
  top = () => (this.size ? this.key[0] : Infinity)
  push(k: number, v: number) {
    if (this.size === this.key.length) {
      const key = new Float64Array(2 * this.size)
      const val = new Int32Array(2 * this.size)
      key.set(this.key)
      val.set(this.val)
      this.key = key
      this.val = val
    }
    const { key, val } = this
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (key[p] <= k) break
      key[i] = key[p]
      val[i] = val[p]
      i = p
    }
    key[i] = k
    val[i] = v
  }
  pop(): number {
    const { key, val } = this
    const top = val[0]
    const n = --this.size
    const k = key[n]
    const v = val[n]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= n) break
      if (c + 1 < n && key[c + 1] < key[c]) c++
      if (key[c] >= k) break
      key[i] = key[c]
      val[i] = val[c]
      i = c
    }
    key[i] = k
    val[i] = v
    return top
  }
}

export interface Drive {
  /** directed segments in order */
  segments: number[]
  /** share of the first segment, as driven, where the car starts, and of the last where it stops */
  from: number
  to: number
  metres: number
  seconds: number
}

export interface Start {
  spots: RoadSpot[]
  /** degrees from north, when the car moves */
  heading?: number | null
  /** of the position, in metres */
  accuracy?: number
}

const between = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180)

/** Match before looking at destinations. At a junction keep the approach until the car has crossed. */
export function startsOf(r: Roads, { spots, heading, accuracy = 0 }: Start) {
  if (!spots.length) return []
  const nearest = Math.min(...spots.map((s) => s.metres))
  const closest = spots.filter((s) => s.metres <= nearest + 1e-5)
  const publicRoads = closest.filter((s) => !(r.flags[s.segment] & (PRIVATE | LOCAL)))
  const tied = publicRoads.length ? publicRoads : closest
  // Two mapped roads can lie on top of each other.
  if (closest.length > 1 && closest.some((s) => s.bearing !== undefined && s.t > 1e-7 && s.t < 1 - 1e-7 &&
    (r.banned[2 * s.segment] || r.banned[2 * s.segment + 1]))) return []
  const incoming = closest.flatMap((s) => {
    const back = s.t < 0.5
    const d = 2 * s.segment + Number(back)
    if (Math.min(s.t, 1 - s.t) > 1e-7 || !r.banned[d]) return []
    const way = s.bearing === undefined ? arriving(r, d) * 360 / 256 : s.bearing + (back ? 180 : 0)
    return heading == null || between(way, heading) <= 60 ? [{ d, t: 1, begin: 0 }] : []
  })
  if (incoming.length) {
    const { d } = incoming[0]
    if (incoming.length > 1 || !tied.some((s) => s.segment === d >> 1)) return []
    return r.flags[d >> 1] & (d & 1 ? BACK : FORWARD) ? incoming : []
  }
  const restricted = tied.some(({ segment }) => r.banned[2 * segment] || r.banned[2 * segment + 1])
  // The reported accuracy is a typical error. Allow for its tail when the fix is off the road.
  const radius = nearest < 1e-5 ? accuracy : 1.8 * accuracy
  const candidates = restricted ? tied : spots.filter((s) =>
    s.metres <= Math.max(nearest + 1e-5, radius) && (!(r.flags[s.segment] & (PRIVATE | LOCAL)) || tied.includes(s)))
  const matches = candidates.flatMap((spot) => [0, 1].flatMap((back) => {
    const flags = r.flags[spot.segment]
    if (!(flags & (back ? BACK : FORWARD))) return []
    const d = 2 * spot.segment + back
    const way = spot.bearing === undefined ? (leaving(r, d) * 360) / 256 : spot.bearing + 180 * back
    const t = back ? 1 - spot.t : spot.t
    let angle = heading == null ? 0 : between(way, heading)
    // A noisy fix can land just around a bend.
    if (heading != null && angle > 30 && angle < 120 && accuracy > 0 && spot.bearing !== undefined) {
      const span = accuracy / r.metres[spot.segment]
      const line = lineOf(r, d, Math.max(0, t - span), Math.min(1, t + span))
      for (let i = 1; i < line.length; i++) {
        const [x, y] = line[i - 1]
        const [lon, lat] = line[i]
        if (lon === x && lat === y) continue
        angle = Math.min(angle, between(Math.atan2((lon - x) * Math.cos(y * DEG), lat - y) / DEG, heading))
      }
    }
    return [{ d, t, angle }]
  }))
  const limit = Math.min(60, Math.min(...matches.map((m) => m.angle)) + 30)
  return matches.filter((m) => m.angle <= limit).map(({ d, t }) => ({ d, t, begin: 0 }))
}

/** Without the visitor roads beside a place on a public road. */
const honest = (r: Roads, spots: RoadSpot[]) => (spots.length && !(r.flags[spots[0].segment] & LOCAL) ? spots.filter((s) => !(r.flags[s.segment] & LOCAL)) : spots)

/**
 * The fastest drives from one place to each of several, null where no road leads there. One search serves them all.
 * `ends[i]` are the road spots of place i.
 */
export function* drives(r: Roads, start: Start, places: RoadSpot[][], travel: Travel): Generator<undefined, (Drive | null)[]> {
  const ends = places.map((spots) => honest(r, spots))
  const clock = clockOf(travel.leave)
  const { off, out, lat, lon } = r
  const starts = startsOf(r, start)
  // Keep a separate state while leaving visitor roads. Entry from a public road never gains that right.
  const offset = r.best.length
  const leavingHome = starts.some(({ d }) => r.flags[d >> 1] & (LOCAL | PRIVATE))
  const best = leavingHome ? new Float64Array(2 * offset) : r.best
  const prev = leavingHome ? new Int32Array(2 * offset) : r.prev
  const state = (x: number) => (x >= offset ? x - offset : x)
  best.fill(Infinity)
  prev.fill(-1)
  const goals = new Map<number, { place: number; t: number; extra: number }[]>()
  let [south, north, west, east] = [Infinity, -Infinity, Infinity, -Infinity]
  ends.forEach((spots, place) => {
    for (const { segment, t, metres } of spots) {
      goals.set(segment, [...(goals.get(segment) ?? []), { place, t, extra: 2 * (metres - spots[0].metres) }])
      for (const n of [r.a[segment], r.b[segment]]) {
        south = Math.min(south, lat[n])
        north = Math.max(north, lat[n])
        west = Math.min(west, lon[n])
        east = Math.max(east, lon[n])
      }
    }
  })
  const k = Math.min(Math.cos((north / 1e5) * DEG), Math.cos((south / 1e5) * DEG)) * 0.995
  const pace = UNIT / (FASTEST * (travel.speedFactor ? MOST : 1))
  /** The least seconds from a node to the box around all the places. */
  const least = (n: number) => {
    const y = Math.max(0, south - lat[n], lat[n] - north)
    const x = Math.max(0, west - lon[n], lon[n] - east) * k
    return Math.sqrt(x * x + y * y) * pace
  }
  const heap = new Heap()
  const found: ({ cost: number; last: number; before: number; t: number } | null)[] = ends.map(() => null)
  let missing = ends.filter((e) => e.length).length
  let worst = Infinity
  const reach = (d: number, before: number, begin: number, seconds: number, from: number) => {
    const goal = goals.get(d >> 1)
    if (!goal) return
    for (const g of goal) {
      const t = d & 1 ? 1 - g.t : g.t
      if (t < from) continue
      const cost = begin + (t - from) * seconds + g.extra
      const had = found[g.place]
      if (had && had.cost <= cost) continue
      if (!had) missing--
      found[g.place] = { cost, last: d, before, t }
      worst = missing ? Infinity : Math.max(...found.map((f) => f?.cost ?? 0))
    }
  }
  const from = new Map<number, number>()
  const theirs = new Set(ends.flat().filter((s) => r.flags[s.segment] & LOCAL).map((s) => r.zone.get(r.a[s.segment])!))
  for (const { d, t, begin } of starts) {
    const seconds = driveSeconds(r, d, 0, travel)
    reach(d, -1, begin, seconds, t)
    const cost = begin + (1 - t) * seconds
    const x = r.flags[d >> 1] & LOCAL ? offset + d : d
    if (cost < best[x]) {
      best[x] = cost
      from.set(x, t)
      heap.push(cost + least(headOf(r, d)), x)
    }
  }
  const done = new Uint8Array(best.length)
  let count = 0
  while (heap.size && heap.top() < worst) {
    if (++count % 512 === 0) yield undefined
    const x = heap.pop()
    if (done[x]) continue
    done[x] = 1
    const d = segOf(r, state(x))
    const local = r.flags[d >> 1] & LOCAL
    const exiting = x >= offset || (r.flags[d >> 1] & PRIVATE) !== 0
    const node = headOf(r, d)
    const first = off[node]
    const last = off[node + 1]
    for (let i = first; i < last; i++) {
      const next = out[i]
      // Turning round is for dead ends.
      if (next === (d ^ 1) && last - first > 1) continue
      const visitor = r.flags[next >> 1] & LOCAL
      if (local && !visitor && !exiting) continue
      if (!local && visitor && !exiting && !theirs.has(r.zone.get(node)!)) continue
      if (!mayTurn(r, state(x), next, clock + best[x] / 60)) continue
      const begin = best[x] + turnSeconds(r, d, next, last - first) + detour(r, d, next)
      const seconds = driveSeconds(r, next, begin, travel)
      const y = after(r, state(x), next) + (visitor && exiting ? offset : 0)
      reach(next, x, begin, seconds, 0)
      const cost = begin + seconds
      if (!done[y] && cost < best[y]) {
        best[y] = cost
        prev[y] = x
        from.delete(y)
        heap.push(cost + least(headOf(r, next)), y)
      }
    }
  }
  return found.map((f) => {
    if (!f) return null
    const path = [f.last]
    for (let x = f.before; x >= 0; x = prev[x]) path.push(x)
    path.reverse()
    return measured(r, path.map((x) => segOf(r, state(x))), path.length === 1 ? (starts.find((s) => s.d === f.last && s.t <= f.t)?.t ?? 0) : (from.get(path[0]) ?? 0), f.t, travel)
  })
}

/** The length and the time of a drive, without what only steers the search. */
export function measured(r: Roads, segments: number[], from: number, to: number, travel: Travel): Drive {
  let metres = 0
  let seconds = 0
  segments.forEach((d, i) => {
    if (i > 0) {
      const node = headOf(r, segments[i - 1])
      seconds += turnSeconds(r, segments[i - 1], d, r.off[node + 1] - r.off[node])
    }
    const share = (i === segments.length - 1 ? to : 1) - (i === 0 ? from : 0)
    metres += share * r.metres[d >> 1]
    seconds += share * driveSeconds(r, d, seconds, travel)
  })
  return { segments, from, to, metres, seconds }
}

/** Files that hold the streets near a place, besides the main roads. */
export function tilesNear(index: RoadIndex, lat: number, lon: number, km = 3): string[] {
  const y = km / 111.2
  const x = y / Math.cos(lat * DEG)
  return index.tiles.filter(({ box: [w, s, e, n] }) => lon > w - x && lon < e + x && lat > s - y && lat < n + y).map((t) => t.id)
}

export const inArea = ({ area: [w, s, e, n] }: RoadIndex, lat: number, lon: number) => lon > w && lon < e && lat > s && lat < n
