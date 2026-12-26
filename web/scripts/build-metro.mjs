// Builds public/data/metro.json from METRO's GTFS zip: its whole published schedule, for planning trips that start or
// end off campus. Trips that stop at the same stops in the same order share a pattern, and trips that also keep the same
// running times share a profile, so the file stays small. npm run schedule downloads the zip and runs this.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gtfs, secs, signOf } from './gtfs.mjs'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
const table = gtfs(process.argv[2])

const stops = table('stops.txt').filter((s) => s.stop_lat && s.stop_lon)
const stopIdx = new Map(stops.map((s, i) => [s.stop_id, i]))
const routes = Object.fromEntries(table('routes.txt').map((r) => [r.route_id, [r.route_short_name, r.route_long_name, r.route_color || '']]))
const tripsAll = new Map(table('trips.txt').map((t) => [t.trip_id, t]))

const services = table('calendar.txt')
const svcIdx = new Map(services.map((s, i) => [s.service_id, i]))
const svc = services.map((s) => ({ d: [s.monday, s.tuesday, s.wednesday, s.thursday, s.friday, s.saturday, s.sunday].map(Number), a: s.start_date, z: s.end_date, add: [], del: [] }))
for (const d of table('calendar_dates.txt')) {
  const i = svcIdx.get(d.service_id)
  if (i !== undefined) (d.exception_type === '1' ? svc[i].add : svc[i].del).push(d.date)
}

const byTrip = new Map()
for (const r of table('stop_times.txt')) {
  const i = stopIdx.get(r.stop_id)
  if (i === undefined) continue
  if (!byTrip.has(r.trip_id)) byTrip.set(r.trip_id, [])
  byTrip.get(r.trip_id).push([+r.stop_sequence, i, secs(r.departure_time || r.arrival_time), r.pickup_type === '1' ? 1 : 0, r.drop_off_type === '1' ? 1 : 0, signOf(r, tripsAll.get(r.trip_id))])
}

// route shapes: each pattern is drawn along the shape most of its trips use, simplified to a few metres
const shapePts = new Map()
for (const r of table('shapes.txt')) {
  if (!shapePts.has(r.shape_id)) shapePts.set(r.shape_id, [])
  shapePts.get(r.shape_id).push([+r.shape_pt_sequence, +r.shape_pt_lat, +r.shape_pt_lon])
}
for (const pts of shapePts.values()) pts.sort((a, b) => a[0] - b[0])
const R = 6371000
const rad = (d) => (d * Math.PI) / 180
function offset(p, a, b) {
  const kx = Math.cos(rad(p[0])) * 111320, ky = 110540
  const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
  const u = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0
  return Math.hypot(ax + u * dx, ay + u * dy)
}
function simplify(pts, tol) {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    let worst = -1, at = -1
    for (let i = a + 1; i < b; i++) {
      const d = offset(pts[i], pts[a], pts[b])
      if (d > worst) (worst = d), (at = i)
    }
    if (worst > tol) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}
const metres = (a, b) => {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
const patternShapes = new Map()
const shapeList = []
const shapeIndex = new Map()

const signs = [...new Set([...byTrip.values()].flat().map((x) => x[5]))]
const patterns = new Map()
for (const [id, list] of byTrip) {
  const t = tripsAll.get(id)
  if (!t || !svcIdx.has(t.service_id) || !routes[t.route_id] || list.length < 2) continue
  list.sort((a, b) => a[0] - b[0])
  const sg = list.map((x) => signs.indexOf(x[5]))
  const key = `${t.route_id}|${t.trip_headsign}|${list.map((x) => x[1])}|${sg}`
  if (!patterns.has(key)) patterns.set(key, { r: t.route_id, h: t.trip_headsign, s: list.map((x) => x[1]), sg, np: list.map((x) => x[3]), nd: list.map((x) => x[4]), profiles: new Map(), t: [], shapes: new Map() })
  const p = patterns.get(key)
  if (t.shape_id) p.shapes.set(t.shape_id, (p.shapes.get(t.shape_id) ?? 0) + 1)
  const start = list[0][2]
  const offsets = list.map((x) => x[2] - start).join(',')
  if (!p.profiles.has(offsets)) p.profiles.set(offsets, p.profiles.size)
  p.t.push([svcIdx.get(t.service_id), start, p.profiles.get(offsets), id])
}

// each pattern's shape, and where along it each of its stops sits (the nearest point, never going backwards)
let shapePoints = 0
for (const p of patterns.values()) {
  const id = [...p.shapes].sort((a, b) => b[1] - a[1])[0]?.[0]
  const raw = id && shapePts.get(id)
  if (!raw) continue
  if (!shapeIndex.has(id)) {
    const pts = simplify(raw.map(([, la, lo]) => [la, lo]), 4)
    shapeIndex.set(id, shapeList.length)
    shapeList.push(pts)
    shapePoints += pts.length
  }
  const pts = shapeList[shapeIndex.get(id)]
  const at = []
  let from = 0
  let far = 0
  for (const si of p.s) {
    const stop = [+stops[si].stop_lat, +stops[si].stop_lon]
    let best = from, bd = Infinity
    for (let i = from; i < pts.length; i++) {
      const d = metres(stop, pts[i])
      if (d < bd) (bd = d), (best = i)
      if (d > bd + 3000) break
    }
    if (bd > 150) far++
    at.push(best)
    from = best
  }
  // a shape that doesn't run past the stops (a detour or a different variant) is not used
  if (far <= Math.max(1, p.s.length / 10)) patternShapes.set(p, { g: shapeIndex.get(id), gi: at })
}

const feed = table('feed_info.txt')[0]
const data = {
  attribution: 'Schedule data: Santa Cruz METRO GTFS, CC BY 4.0 and the SCMTD Developer License (developer.scmetro.org).',
  feed: { version: feed.feed_version, start: feed.feed_start_date, end: feed.feed_end_date },
  stops: stops.map((s) => [s.stop_id, s.stop_name, +(+s.stop_lat).toFixed(6), +(+s.stop_lon).toFixed(6)]),
  routes,
  services: svc,
  signs,
  shapes: shapeList.map((pts) => pts.flatMap(([la, lo]) => [+la.toFixed(5), +lo.toFixed(5)])),
  patterns: [...patterns.values()]
    .sort((a, b) => a.r.localeCompare(b.r, 'en', { numeric: true }) || a.h.localeCompare(b.h))
    .map((p) => ({
      r: p.r,
      h: p.h,
      s: p.s,
      sg: p.sg,
      ...(p.np.some(Boolean) ? { np: p.np } : {}),
      ...(p.nd.some(Boolean) ? { nd: p.nd } : {}),
      p: [...p.profiles.keys()].map((k) => k.split(',').map(Number)),
      ...(patternShapes.has(p) ? patternShapes.get(p) : {}),
      t: p.t.sort((x, y) => x[1] - y[1]),
    })),
}
writeFileSync(join(out, 'metro.json'), JSON.stringify(data))
const tripCount = data.patterns.reduce((n, p) => n + p.t.length, 0)
console.log(`metro shapes: ${shapeList.length} shapes, ${shapePoints} points, ${patternShapes.size} of ${patterns.size} patterns drawn along their shape`)
console.log(`metro: ${data.stops.length} stops, ${Object.keys(routes).length} routes, ${data.patterns.length} patterns, ${data.patterns.reduce((n, p) => n + p.p.length, 0)} profiles, ${tripCount} trips, feed ${feed.feed_start_date}-${feed.feed_end_date}`)
