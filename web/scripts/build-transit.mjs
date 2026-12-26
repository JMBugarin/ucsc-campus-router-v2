// Builds public/data/transit.json from METRO's GTFS zip: its published schedule, cut down to the trips that serve
// UCSC stops. npm run schedule downloads the zip and runs this.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gtfs, secs, signOf } from './gtfs.mjs'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
const table = gtfs(process.argv[2])

const stops = table('stops.txt')
const campus = stops.filter((s) => +s.stop_lat > 36.985 && +s.stop_lat < 37.003 && +s.stop_lon > -122.075 && +s.stop_lon < -122.045 && /UCSC/.test(s.stop_name))
const idx = new Map(campus.map((s, i) => [s.stop_id, i]))
const routes = Object.fromEntries(table('routes.txt').map((r) => [r.route_id, { s: r.route_short_name, n: r.route_long_name, c: r.route_color || '' }]))
const tripsAll = new Map(table('trips.txt').map((t) => [t.trip_id, t]))

const byTrip = new Map()
for (const r of table('stop_times.txt')) {
  const i = idx.get(r.stop_id)
  if (i === undefined) continue
  if (!byTrip.has(r.trip_id)) byTrip.set(r.trip_id, [])
  byTrip.get(r.trip_id).push([+r.stop_sequence, i, secs(r.arrival_time || r.departure_time), signOf(r, tripsAll.get(r.trip_id))])
}

const services = table('calendar.txt')
const dates = table('calendar_dates.txt')
const svcIdx = new Map(services.map((s, i) => [s.service_id, i]))
const svc = services.map((s) => ({
  d: [s.monday, s.tuesday, s.wednesday, s.thursday, s.friday, s.saturday, s.sunday].map(Number),
  a: s.start_date, z: s.end_date, add: [], del: [],
}))
for (const d of dates) {
  const i = svcIdx.get(d.service_id)
  if (i !== undefined) (d.exception_type === '1' ? svc[i].add : svc[i].del).push(d.date)
}

const signs = [...new Set([...byTrip.values()].flat().map((x) => x[3]))]
const trips = []
for (const [id, list] of byTrip) {
  const t = tripsAll.get(id)
  if (!t || !svcIdx.has(t.service_id)) continue
  list.sort((a, b) => a[0] - b[0])
  trips.push({ i: id, r: routes[t.route_id].s, h: t.trip_headsign, s: svcIdx.get(t.service_id), t: list.map(([, s, time, sign]) => [s, time, signs.indexOf(sign)]) })
}
trips.sort((a, b) => a.t[0][1] - b.t[0][1])
if (!trips.length) throw new Error('No trip in the METRO file serves UCSC')

const clean = (n) => n.replace(/^.*\(UCSC - (.*)\)$/, '$1').replace(/^(.*) \(UCSC.*$/, '$1')
const feed = table('feed_info.txt')[0]
const data = {
  attribution: 'Schedule data: Santa Cruz METRO GTFS, CC BY 4.0 and the SCMTD Developer License (developer.scmetro.org).',
  feed: { version: feed.feed_version, start: feed.feed_start_date, end: feed.feed_end_date },
  stops: campus.map((s) => ({ id: s.stop_id, name: clean(s.stop_name), full: s.stop_name, lat: +(+s.stop_lat).toFixed(6), lon: +(+s.stop_lon).toFixed(6) })),
  routes: Object.fromEntries(Object.values(routes).filter((r) => trips.some((t) => t.r === r.s)).map((r) => [r.s, { n: r.n, c: r.c }])),
  services: svc,
  signs,
  trips,
}
writeFileSync(join(out, 'transit.json'), JSON.stringify(data))
console.log(`transit: ${data.stops.length} stops, ${trips.length} trips, routes ${Object.keys(data.routes).join(' ')}, feed ${feed.feed_start_date}-${feed.feed_end_date}`)
