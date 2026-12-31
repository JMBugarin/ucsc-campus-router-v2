export interface TransitData {
  attribution: string
  feed: { version: string; start: string; end: string }
  stops: { id: string; name: string; full: string; lat: number; lon: number }[]
  routes: Record<string, { n: string; c: string }>
  services: { d: number[]; a: string; z: string; add: string[]; del: string[] }[]
  /** what the buses' signs say; `t` gives the one at each stop. Missing in a file built before it was added */
  signs?: string[]
  trips: { i: string; r: string; h: string; s: number; t: [stop: number, secs: number, sign?: number][] }[]
}

export interface Clock {
  date: string // YYYYMMDD in Pacific time
  secs: number // seconds since local midnight
  dow: number // 0 = Monday
}

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
})
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Campus time: stops and schedules are in Pacific time whatever the viewer's clock says. */
export function pacificClock(now: Date): Clock {
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]))
  return { date: `${p.year}${p.month}${p.day}`, secs: +p.hour * 3600 + +p.minute * 60 + +p.second, dow: DOW.indexOf(p.weekday) }
}

export function shiftDay(c: Clock, n: number): Clock {
  const y = +c.date.slice(0, 4), m = +c.date.slice(4, 6) - 1, d = +c.date.slice(6, 8)
  const t = new Date(Date.UTC(y, m, d + n))
  const pad = (x: number) => String(x).padStart(2, '0')
  return { date: `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`, secs: c.secs, dow: (((c.dow + n) % 7) + 7) % 7 }
}
/** The moment, in epoch ms, when campus clocks show `secs` after midnight of `c.date`, which can be past 24 hours. */
export function pacificMoment(c: Clock, secs: number): number {
  const standard = Date.UTC(+c.date.slice(0, 4), +c.date.slice(4, 6) - 1, +c.date.slice(6, 8), 8) + secs * 1000
  const shown = pacificClock(new Date(standard)).secs
  return shown === Math.floor(((secs % 86400) + 86400) % 86400) ? standard : standard - 3_600_000
}
export const previousDay = (c: Clock) => shiftDay(c, -1)

/** Seconds. A longer delay belongs to another day's bus. */
export const MAX_DELAY = 6 * 3600

/** Departures from these stops: today's remaining ones, else the first day within a week that has any. `delay` says how many seconds late a bus runs, if anyone knows. */
export function upcoming(data: TransitData, stops: number[], now: Clock, limit = 8, delay: (d: Departure) => number | null = () => null): { day: Clock; today: boolean; list: Departure[] } {
  const due = (d: Departure) => d.secs + (delay(d) ?? 0)
  const list = departures(data, stops, now, Infinity, now.secs - MAX_DELAY)
    .filter((d) => due(d) >= now.secs)
    .sort((a, b) => due(a) - due(b))
    .slice(0, limit)
  if (list.length) return { day: now, today: true, list }
  for (let n = 1; n <= 7; n++) {
    const day = { ...shiftDay(now, n), secs: 0 }
    const next = departures(data, stops, day, limit, 0)
    if (next.length) return { day, today: false, list: next }
  }
  return { day: now, today: true, list: [] }
}
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function serviceRuns(data: TransitData, service: number, c: Clock): boolean {
  const s = data.services[service]
  if (s.del.includes(c.date)) return false
  if (s.add.includes(c.date)) return true
  return c.date >= s.a && c.date <= s.z && s.d[c.dow] === 1
}

export interface Departure {
  trip: TransitData['trips'][number]
  stop: number // index into data.stops
  secs: number // seconds after midnight of the campus date being asked about; may exceed 86400, or be below 0 for a bus of the evening before
  pos: number // position of the stop in the trip
}

/** Where the bus is headed when it leaves this stop. Its sign changes on campus, so `h`, one sign for the whole trip, is only a fallback. */
export const signAt = (data: TransitData, d: Departure) => data.signs?.[d.trip.t[d.pos][2] ?? -1] ?? d.trip.h

/** Scheduled departures from any of these stops at or after `from`, soonest first. */
export function departures(data: TransitData, stops: number[], now: Clock, limit = 8, from = now.secs): Departure[] {
  const want = new Set(stops)
  const yesterday = previousDay(now)
  const runsToday = data.services.map((_, i) => serviceRuns(data, i, now))
  const runsYesterday = data.services.map((_, i) => serviceRuns(data, i, yesterday))
  const out: Departure[] = []
  for (const trip of data.trips) {
    trip.t.forEach(([stop, time], pos) => {
      if (!want.has(stop)) return
      if (runsToday[trip.s] && time >= from) out.push({ trip, stop, secs: time, pos })
      if (runsYesterday[trip.s] && time - 86400 >= from) out.push({ trip, stop, secs: time - 86400, pos })
    })
  }
  out.sort((a, b) => a.secs - b.secs)
  return out.slice(0, limit)
}

export const clockText = (secs: number) => {
  const m = ((Math.round(secs / 60) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function feedCovers(data: Pick<TransitData, 'feed'>, c: Clock): boolean {
  return c.date >= data.feed.start && c.date <= data.feed.end
}

export const stopsNamed = (data: TransitData, name: string) => data.stops.flatMap((s, i) => (s.name === name ? [i] : []))
