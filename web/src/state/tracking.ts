/** Following the device's position while someone is on their way, and deciding when the route needs redrawing. */

export interface Fix {
  lat: number
  lon: number
  accuracy: number
  /** degrees from north, when the device is moving and knows */
  heading: number | null
  /** epoch ms */
  at: number
  /** metres per second, when the device reports it */
  speed?: number | null
}

export const drivingHeading = (heading?: number | null, speed?: number | null) =>
  heading != null && heading >= 0 && speed != null && speed > 4 ? heading : null

const R = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180
export function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** How far a point is from a line given as [lon, lat] points. */
export function distanceToLine(p: { lat: number; lon: number }, line: [number, number][]): number {
  if (!line.length) return Infinity
  const kx = Math.cos(rad(p.lat)) * 111320
  const ky = 110540
  let best = Infinity
  for (let i = 0; i < line.length; i++) {
    const ax = (line[i]![0] - p.lon) * kx
    const ay = (line[i]![1] - p.lat) * ky
    if (i === 0) best = Math.hypot(ax, ay)
    if (i + 1 >= line.length) break
    const bx = (line[i + 1]![0] - p.lon) * kx
    const by = (line[i + 1]![1] - p.lat) * ky
    const dx = bx - ax
    const dy = by - ay
    const l2 = dx * dx + dy * dy
    const u = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy))
  }
  return best
}

export const REPLAN_MOVED_M = 20
export const REPLAN_AGE_MS = 30_000
export const OFF_ROUTE_M = 35

/**
 * Whether to plan again from `fix`: the first fix, a fix far enough from where the route was last planned, an old plan,
 * or a fix off the route line (allowing for how uncertain the fix is). `offRoute` says which.
 */
export function replan(last: { lat: number; lon: number; at: number } | null, fix: Fix, line: [number, number][]): { again: boolean; offRoute: boolean } {
  if (!last) return { again: true, offRoute: false }
  const off = line.length > 1 && distanceToLine(fix, line) > Math.max(OFF_ROUTE_M, Math.min(fix.accuracy, 80))
  if (off) return { again: true, offRoute: true }
  return { again: metres(last, fix) >= REPLAN_MOVED_M || fix.at - last.at >= REPLAN_AGE_MS, offRoute: false }
}

/** Keeps every fix that says something new: any real movement, a better accuracy, or a second passing. */
export function worthKeeping(prev: Fix | null, next: Fix): boolean {
  if (!prev) return true
  return metres(prev, next) >= 0.5 || next.accuracy < prev.accuracy - 2 || next.at - prev.at >= 1000
}

/** How often the dot is refreshed when nobody is being guided. */
export const IDLE_MS = 60_000

/** How long a sharp fix is kept over rougher ones that agree with it. */
export const HOLD_MS = 150_000

/** A rough fix that agrees with a sharper recent one says nothing new. */
export const addsNothing = (prev: Fix | null, next: Fix) => !!prev && next.at - prev.at < HOLD_MS && next.accuracy > prev.accuracy && metres(prev, next) <= next.accuracy

/** Every fix while guiding someone, one cheap fix a minute otherwise, and nothing while the page is hidden. */
export class Tracker {
  private watch: number | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private last: Fix | null = null
  private running = false
  private guiding = false
  /** goes up at each pause, so a fix that was asked for before it is dropped */
  private turn = 0
  private hidden = () => (document.visibilityState === 'hidden' ? this.pause() : this.resume())

  constructor(
    private onFix: (f: Fix) => void,
    private onError: (code: number) => void,
  ) {}

  /** `seen` is the position on screen, so a rougher one doesn't replace it */
  start(guiding: boolean, seen: Fix | null = null) {
    if (!('geolocation' in navigator)) return
    this.last = seen
    if (this.running && guiding === this.guiding) return
    this.pause()
    this.guiding = guiding
    if (!this.running) document.addEventListener('visibilitychange', this.hidden)
    this.running = true
    if (document.visibilityState !== 'hidden') this.resume()
  }

  stop() {
    this.running = false
    this.last = null
    document.removeEventListener('visibilitychange', this.hidden)
    this.pause()
  }

  private resume() {
    if (!this.running || this.watch !== null || this.timer !== null) return
    const turn = this.turn
    const ok = (p: GeolocationPosition) => {
      if (turn === this.turn) this.take(p)
    }
    const fail = (e: GeolocationPositionError) => {
      if (turn !== this.turn) return
      this.onError(e.code)
      if (e.code === 1) this.stop()
    }
    if (this.guiding) {
      this.watch = navigator.geolocation.watchPosition(ok, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 })
      return
    }
    const ask = () => navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: false, maximumAge: IDLE_MS, timeout: 30_000 })
    this.timer = setInterval(ask, IDLE_MS)
    if (!this.last || Date.now() - this.last.at >= IDLE_MS) ask()
  }

  private take(p: GeolocationPosition) {
    const speed = Number.isFinite(p.coords.speed) ? p.coords.speed : null
    const fix: Fix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, heading: Number.isFinite(p.coords.heading) && (speed ?? 0) > 0.3 ? p.coords.heading : null, speed, at: Date.now() }
    if (!worthKeeping(this.last, fix) || (!this.guiding && addsNothing(this.last, fix))) return
    this.last = fix
    this.onFix(fix)
  }

  private pause() {
    this.turn++
    if (this.watch !== null) navigator.geolocation.clearWatch(this.watch)
    if (this.timer !== null) clearInterval(this.timer)
    this.watch = null
    this.timer = null
  }
}
