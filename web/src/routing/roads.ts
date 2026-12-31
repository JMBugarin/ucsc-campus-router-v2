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
  /** by last two directed segments, what has to come before them for the turn to be forbidden */
  bans: Map<number, number[][]>
  banned: Uint8Array
  parts: Part[]
  /** how many files the junctions join; fewer than loaded when a plan stopped half way */
  linked: number
  best: Float64Array
  prev: Int32Array
}

export function emptyRoads(index: RoadIndex): Roads {
  const { nodes: n, segments: m } = index
  return {
    index, loaded: new Set(), parts: [], linked: 0, bans: new Map(),
    lat: new Int32Array(n), lon: new Int32Array(n), signal: new Uint8Array(n),
    a: new Uint32Array(m), b: new Uint32Array(m), metres: new Float32Array(m), kmh: new Uint8Array(m), flags: new Uint8Array(m),
    start: new Uint8Array(m), end: new Uint8Array(m), off: new Uint32Array(n + 1), out: new Uint32Array(0), banned: new Uint8Array(2 * m),
    best: new Float64Array(2 * m), prev: new Int32Array(2 * m),
  }
}

const BAN = 1 << 20
const banKey = (from: number, to: number) => from * BAN + to

/** Reads a file into the network. `linkRoads` joins it to the others. */
export function* addRoads(r: Roads, id: string, file: ArrayBuffer): Generator<undefined, void> {
  if (r.loaded.has(id)) return
  const head = new Uint32Array(file, 0, 8)
  const [magic, nodes, segments, bends, banWords, nameBytes, firstNode, firstSegment] = head
  if (magic !== MAGIC || firstNode + nodes > r.index.nodes || firstSegment + segments > r.index.segments) throw new Error('Bad road file ' + id)
  let at = 32
  const take = <T>(make: new (b: ArrayBuffer, o: number, n: number) => T, count: number, size: number): T => {
    const part = new make(file, at, count)
    at += count * size
    return part
  }
  r.lat.set(take(Int32Array, nodes, 4), firstNode)
  r.lon.set(take(Int32Array, nodes, 4), firstNode)
  r.a.set(take(Uint32Array, segments, 4), firstSegment)
  r.b.set(take(Uint32Array, segments, 4), firstSegment)
  r.metres.set(take(Float32Array, segments, 4), firstSegment)
  const bend = take(Uint32Array, segments + 1, 4)
  const ban = take(Uint32Array, banWords, 4)
  const steps = take(Int16Array, 2 * bends, 2)
  const name = take(Uint16Array, segments, 2)
  const ref = take(Uint16Array, segments, 2)
  r.kmh.set(take(Uint8Array, segments, 1), firstSegment)
  r.flags.set(take(Uint8Array, segments, 1), firstSegment)
  r.start.set(take(Uint8Array, segments, 1), firstSegment)
  r.end.set(take(Uint8Array, segments, 1), firstSegment)
  r.signal.set(take(Uint8Array, nodes, 1), firstNode)
  const text = take(Uint8Array, nameBytes, 1)
  yield undefined
  let json = ''
  for (let i = 0; i < text.length; i += 4096) json += String.fromCharCode(...text.subarray(i, i + 4096))
  let count = 0
  for (let i = 0; i < ban.length; i += ban[i] + 1) {
    if (++count % 512 === 0) yield undefined
    const turn = Array.from(ban.subarray(i + 1, i + 1 + ban[i]))
    const [from, to] = turn.splice(-2)
    const key = banKey(from, to)
    r.bans.set(key, [...(r.bans.get(key) ?? []), turn.reverse()])
    r.banned[from] = 1
  }
  r.parts.push({ firstSegment, segments, bend, bends: steps, name, ref, names: JSON.parse(json) })
  r.loaded.add(id)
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

/** Whether a car may drive `to` right after `from`, given the segments before. */
export function mayTurn(r: Roads, from: number, to: number, prev: (d: number) => number): boolean {
  if (r.flags[to >> 1] & PRIVATE && !(r.flags[from >> 1] & PRIVATE)) return false
  if (!r.banned[from]) return true
  const list = r.bans.get(banKey(from, to))
  if (!list) return true
  return !list.some((before) => {
    let d = from
    return before.every((want) => (d = d < 0 ? -1 : prev(d)) === want)
  })
}

/** A point on a road: segment, share of its length from a, and how far from the place asked for. */
export interface RoadSpot {
  segment: number
  t: number
  metres: number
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
  return found.filter((f) => f.metres <= limit).sort((p, q) => p.metres - q.metres).slice(0, 6)
}

function onSegment(r: Roads, s: number, x: number, y: number, k: number): RoadSpot {
  const pts = bendsOf(r, s)
  let along = 0
  let best = Infinity
  let where = 0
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
    }
    along += long
  }
  return { segment: s, t: along > 0 ? where / along : 0, metres: best * UNIT }
}

/** Seconds that a light, a turn and the end of a dead end take on average. */
const LIGHT_S = 9
const LEFT_S = 7
const RIGHT_S = 3
const SHARP_S = 12
const BACK_S = 25
/** Not time: keeps a drive out of places that are for their own visitors, and out of car parks. */
const LOCAL_S = 900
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

function detour(r: Roads, from: number, to: number): number {
  const enters = r.flags[to >> 1] & ~r.flags[from >> 1]
  return (enters & LOCAL ? LOCAL_S : 0) + (enters & SERVICE ? SERVICE_S : 0)
}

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
}

/**
 * The fastest drives from one place to each of several, null where no road leads there. One search serves them all.
 * `ends[i]` are the road spots of place i.
 */
export function* drives(r: Roads, start: Start, ends: RoadSpot[][], travel: Travel): Generator<undefined, (Drive | null)[]> {
  const { best, prev, off, out, lat, lon } = r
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
  for (const spot of start.spots) {
    for (const back of [0, 1]) {
      if (!(r.flags[spot.segment] & (back ? BACK : FORWARD))) continue
      const d = 2 * spot.segment + back
      const t = back ? 1 - spot.t : spot.t
      let begin = spot.metres - start.spots[0].metres
      if (start.heading != null) {
        const away = Math.abs(((((leaving(r, d) * 360) / 256 - start.heading) % 360) + 540) % 360 - 180)
        if (away > 100) begin += 90
      }
      const seconds = driveSeconds(r, d, 0, travel)
      reach(d, -1, begin, seconds, t)
      const cost = begin + (1 - t) * seconds
      if (cost < best[d]) {
        best[d] = cost
        from.set(d, t)
        heap.push(cost + least(headOf(r, d)), d)
      }
    }
  }
  const before = (d: number) => prev[d]
  const done = new Uint8Array(best.length)
  let count = 0
  while (heap.size && heap.top() < worst) {
    if (++count % 512 === 0) yield undefined
    const d = heap.pop()
    if (done[d]) continue
    done[d] = 1
    const node = headOf(r, d)
    const first = off[node]
    const last = off[node + 1]
    for (let i = first; i < last; i++) {
      const next = out[i]
      // Turning round is for dead ends.
      if (next === (d ^ 1) && last - first > 1) continue
      if (!mayTurn(r, d, next, before)) continue
      const begin = best[d] + turnSeconds(r, d, next, last - first) + detour(r, d, next)
      const seconds = driveSeconds(r, next, begin, travel)
      reach(next, d, begin, seconds, 0)
      const cost = begin + seconds
      if (!done[next] && cost < best[next]) {
        best[next] = cost
        prev[next] = d
        from.delete(next)
        heap.push(cost + least(headOf(r, next)), next)
      }
    }
  }
  return found.map((f) => {
    if (!f) return null
    const segments = [f.last]
    for (let d = f.before; d >= 0; d = prev[d]) segments.push(d)
    segments.reverse()
    return measured(r, segments, from.get(segments[0]) ?? 0, f.t, travel)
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
