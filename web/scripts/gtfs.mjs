// Reads METRO's GTFS zip. Needs the `unzip` command.
import { execFileSync } from 'node:child_process'

function parseCsv(text) {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"', i++)
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') (row.push(cell), (cell = ''))
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else cell += c
  }
  if (cell || row.length) (row.push(cell), rows.push(row))
  const head = rows.shift().map((h) => h.replace(/^\uFEFF/, ''))
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

export const gtfs = (zip) => (name) => parseCsv(execFileSync('unzip', ['-p', zip, name], { maxBuffer: 1 << 30 }).toString('utf8'))
export function secs(t) {
  const [, h, m, s] = /^(\d+):(\d\d):(\d\d)$/.exec(t) ?? []
  if (!s || +m > 59 || +s > 59) throw new Error(`The METRO file has "${t}" for a time`)
  return +h * 3600 + +m * 60 + +s
}

const unnumbered = (sign = '') => sign.replace(/^\d+\w* - /, '').trim()
/** What the sign on the bus says at one stop, without the route number. Campus buses change it at Science Hill, from UCSC to Downtown. */
export const signOf = (row, trip) => unnumbered(row.stop_headsign) || unnumbered(trip.trip_headsign)

export function checkFeed(table) {
  const [feed] = table('feed_info.txt')
  const { feed_start_date: start, feed_end_date: end } = feed
  if (!/^\d{8}$/.test(start) || !/^\d{8}$/.test(end) || start > end) throw new Error('Invalid METRO feed dates')

  const routes = new Set(table('routes.txt').filter((r) => r.route_short_name?.trim()).map((r) => r.route_id))
  const services = new Map()
  for (const s of table('calendar.txt')) {
    const days = [s.monday, s.tuesday, s.wednesday, s.thursday, s.friday, s.saturday, s.sunday]
    if (days.some((d) => d !== '0' && d !== '1')) throw new Error(`Invalid weekday on service ${s.service_id}`)
    services.set(s.service_id, { start: s.start_date, end: s.end_date, flags: days.join(''), cancelled: new Set() })
  }
  for (const d of table('calendar_dates.txt')) {
    if (!services.has(d.service_id)) throw new Error(`Unknown service ${d.service_id} in calendar_dates.txt`)
    if (!/^\d{8}$/.test(d.date) || d.date < start || d.date > end) throw new Error(`Invalid exception date ${d.date}`)
    if (d.exception_type !== '1' && d.exception_type !== '2') throw new Error(`Invalid exception type ${d.exception_type}`)
    if (d.exception_type === '2') services.get(d.service_id).cancelled.add(d.date)
  }
  // METRO repeats every cancellation on weekday variants, even on days they don't run.
  for (const [id, service] of services) {
    const suffix = '-' + service.flags
    if (!id.endsWith(suffix)) continue
    const base = services.get(id.slice(0, -suffix.length))
    if (!base || base.start !== service.start || base.end !== service.end) continue
    if (base.cancelled.symmetricDifference(service.cancelled).size) throw new Error(`Mismatched cancellations on service ${id}`)
  }
  const stops = new Set(table('stops.txt').filter((s) => s.stop_name?.trim() && s.stop_lat?.trim() && s.stop_lon?.trim()).map((s) => s.stop_id))
  const byTrip = new Map()
  for (const t of table('trips.txt')) {
    if (!routes.has(t.route_id)) throw new Error(`Unknown route ${t.route_id} on trip ${t.trip_id}`)
    if (!services.has(t.service_id)) throw new Error(`Unknown service ${t.service_id} on trip ${t.trip_id}`)
    if (!t.trip_headsign?.trim()) throw new Error(`Missing headsign on trip ${t.trip_id}`)
    byTrip.set(t.trip_id, [])
  }
  for (const row of table('stop_times.txt')) {
    const list = byTrip.get(row.trip_id)
    if (!list) throw new Error(`Unknown trip ${row.trip_id} in stop_times.txt`)
    if (!stops.has(row.stop_id)) throw new Error(`Unknown stop ${row.stop_id} on trip ${row.trip_id}`)
    list.push(row)
  }
  for (const [id, list] of byTrip) {
    if (list.length < 2) throw new Error(`Fewer than two stops on trip ${id}`)
    list.sort((a, b) => a.stop_sequence - b.stop_sequence)
    let previous = 0
    let sequence
    for (const row of list) {
      if (+row.stop_sequence === sequence) throw new Error(`Repeated stop sequence on trip ${id}`)
      sequence = +row.stop_sequence
      const arrival = secs(row.arrival_time), departure = secs(row.departure_time)
      if (arrival < previous || departure < arrival) throw new Error(`Times go backwards on trip ${id}`)
      previous = departure
    }
  }
  return feed
}
