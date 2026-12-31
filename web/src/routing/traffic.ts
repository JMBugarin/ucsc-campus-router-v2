import { pacificClock } from '../transit/schedule'

export interface TrafficFile {
  source: string
  days: [string, string]
  fadeMinutes: number
  /** YYYY-MM-DD, days that drive like a Sunday */
  holidays: string[]
  stations: TrafficStation[]
}

export interface TrafficStation {
  id: string
  ref: string
  lat: number
  lng: number
  /** the way that its traffic runs, in degrees */
  bearing: number
  /** mph on an open road */
  free: number
  /** percent of the free speed by quarter hour: Monday to Friday, Saturday, Sunday or holiday */
  average: number[][]
}

export interface LiveSpeeds {
  /** start of the 5 minutes that were measured */
  measured: Date
  /** mph by station id */
  speeds: Record<string, number>
}

export interface Road {
  ref?: string
  lat: number
  lng: number
  bearing: number
}

const MIN = 60_000
const REACH_M = 966
const MAX_TURN = 80
const LIVE_OLD = 45 * MIN
const LIVE_AHEAD = 120 * MIN
const M_PER_DEG = 111_195

/** Speed over the free speed at a road and time, above 0 and at most 1. It is 1 where no sensor is near. */
export type SpeedFactor = (road: Road, at: Date) => number

/** The newest file of each district, and the time now. Older files were not part of the test of the forecast. */
export interface Live {
  now: Date
  feeds: LiveSpeeds[]
}

/** The usual speeds, or with `live` the measured ones fading into them. A feed 45 minutes old is not used. */
export function speedFactorFrom(file: TrafficFile, live?: Live): SpeedFactor {
  const holidays = new Set(file.holidays.map((d) => d.replace(/-/g, '')))
  const now = live ? live.now.getTime() : NaN
  const feeds = (live?.feeds ?? [])
    .map((f) => ({ measured: f.measured.getTime(), speeds: f.speeds }))
    .filter((f) => now - f.measured >= -MIN && now - f.measured <= LIVE_OLD)
    .sort((a, b) => b.measured - a.measured)

  const slots = new Map<number, [day: number, quarter: number]>()
  const usualPace = (s: TrafficStation, ms: number) => {
    const key = Math.floor(ms / (15 * MIN))
    let slot = slots.get(key)
    if (!slot) {
      const c = pacificClock(new Date(ms))
      slot = [holidays.has(c.date) || c.dow === 6 ? 2 : c.dow === 5 ? 1 : 0, Math.floor(c.secs / 900)]
      slots.set(key, slot)
    }
    return 100 / s.average[slot[0]][slot[1]]
  }

  const byRef = new Map<string, TrafficStation[]>()
  const stationsOn = (ref: string) => {
    let found = byRef.get(ref)
    if (!found) {
      const roads = ref.split(';').map((r) => /^(?:(?:CA|SR)[ -]?)?(\d+)$/.exec(r.trim())?.[1])
      found = file.stations.filter((s) => roads.includes(s.ref))
      byRef.set(ref, found)
    }
    return found
  }

  return (road, at) => {
    const t = at.getTime()
    const s = road.ref && !Number.isNaN(t) ? nearest(stationsOn(road.ref), road) : undefined
    if (!s) return 1
    const usual = usualPace(s, t)
    const feed = feeds.find((f) => f.speeds[s.id] > 0)
    if (!feed || t < feed.measured || t - now > LIVE_AHEAD) return 1 / usual
    const off = Math.max(1, s.free / feed.speeds[s.id]) - usualPace(s, feed.measured)
    return 1 / Math.max(1, usual + off * Math.exp(-(t - feed.measured) / MIN / file.fadeMinutes))
  }
}

function nearest(stations: TrafficStation[], road: Road): TrafficStation | undefined {
  const shrink = Math.cos((road.lat * Math.PI) / 180)
  let best: TrafficStation | undefined
  let reach = REACH_M
  for (const s of stations) {
    const turn = Math.abs(((s.bearing - road.bearing + 540) % 360) - 180)
    const m = M_PER_DEG * Math.hypot(s.lat - road.lat, (s.lng - road.lng) * shrink)
    if (turn <= MAX_TURN && m <= reach) {
      best = s
      reach = m
    }
  }
  return best
}

/** A file of https://pems.dot.ca.gov/feeds/D5/Data/5min/ (or D4). Speeds that Caltrans filled in are left out. */
export function readLiveSpeeds(text: string): LiveSpeeds | null {
  const [head, ...rows] = text.split(/\r?\n/)
  const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d):(\d\d)/.exec(head)
  const measured = m && pacificInstant(m[3] + m[1] + m[2], +m[4] * 3600 + +m[5] * 60 + +m[6])
  if (!measured) return null
  const speeds: Record<string, number> = {}
  for (const row of rows) {
    const c = row.split(',')
    const mph = +c[3]
    if (+c[1] > 0 && +c[10] >= 50 && mph >= 3 && mph <= 90) speeds[c[0]] = mph
  }
  return { measured, speeds }
}

/** In the hour that comes twice in autumn this gives the first one, so the second reads as an hour old. */
function pacificInstant(date: string, secs: number): Date | null {
  const utc = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), 0, 0, secs)
  for (const hours of [7, 8]) {
    const d = new Date(utc + hours * 60 * MIN)
    const c = pacificClock(d)
    if (c.date === date && c.secs === secs) return d
  }
  return null
}
