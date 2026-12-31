import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { distanceToLine, HOLD_MS, IDLE_MS, metres, replan, Tracker, worthKeeping, type Fix } from '../src/state/tracking'

const fix = (lat: number, lon: number, at = 0, accuracy = 10): Fix => ({ lat, lon, accuracy, heading: null, at })
// a straight path running north along a meridian
const line: [number, number][] = [
  [-122.06, 37.0],
  [-122.06, 37.002],
]

describe('following the route', () => {
  it('measures how far you are from the line', () => {
    expect(distanceToLine({ lat: 37.001, lon: -122.06 }, line)).toBeLessThan(0.5)
    expect(distanceToLine({ lat: 37.001, lon: -122.0596 }, line)).toBeCloseTo(35.6, 0)
  })
  it('plans again after 20 m, after 30 s, or at once when off the route', () => {
    const last = { lat: 37.0, lon: -122.06, at: 0 }
    expect(replan(null, fix(37, -122.06), line)).toEqual({ again: true, offRoute: false })
    expect(replan(last, fix(37.0001, -122.06, 1000), line).again).toBe(false)
    expect(replan(last, fix(37.0003, -122.06, 1000), line).again).toBe(true)
    expect(replan(last, fix(37.0001, -122.06, 31_000), line).again).toBe(true)
    expect(replan(last, fix(37.0005, -122.0594, 2000), line)).toEqual({ again: true, offRoute: true })
  })
  it('does not call a vague fix off the route', () => {
    const last = { lat: 37.0, lon: -122.06, at: 0 }
    expect(replan(last, fix(37.0001, -122.0596, 1000, 60), line).offRoute).toBe(false)
  })
  it('keeps every fix that moves, sharpens or is a second newer, and drops repeats', () => {
    const a = fix(37, -122.06, 0, 20)
    expect(worthKeeping(a, fix(37.000001, -122.06, 400, 20))).toBe(false)
    expect(worthKeeping(a, fix(37.00001, -122.06, 400, 20))).toBe(true)
    expect(worthKeeping(a, fix(37, -122.06, 400, 17))).toBe(true)
    expect(worthKeeping(a, fix(37, -122.06, 1000, 20))).toBe(true)
    expect(metres({ lat: 37, lon: -122.06 }, { lat: 37.001, lon: -122.06 })).toBeCloseTo(111.2, 0)
  })
})

describe('how often the position is asked for', () => {
  const geo = { watchPosition: vi.fn(), clearWatch: vi.fn(), getCurrentPosition: vi.fn() }
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const show = (state: 'visible' | 'hidden') => {
    page.visibilityState = state
    page.dispatchEvent(new Event('visibilitychange'))
  }
  const position = (accuracy: number, lat = 37) => ({ coords: { latitude: lat, longitude: -122.06, accuracy, heading: null, speed: null } })
  const onFix = vi.fn()
  const onError = vi.fn()
  let tracker: Tracker

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    geo.watchPosition.mockReturnValue(7)
    page.visibilityState = 'visible'
    vi.stubGlobal('document', page)
    vi.stubGlobal('navigator', { geolocation: geo })
    tracker = new Tracker(onFix, onError)
  })
  afterEach(() => {
    tracker.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks for one rough position a minute when nobody is being guided', () => {
    tracker.start(false)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(geo.getCurrentPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: false })
    vi.advanceTimersByTime(IDLE_MS * 3)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(4)
    expect(geo.watchPosition).not.toHaveBeenCalled()
  })
  it('watches closely only while guiding, and goes back to once a minute after', () => {
    tracker.start(false)
    tracker.start(true)
    tracker.start(true)
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    expect(geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true })
    vi.advanceTimersByTime(IDLE_MS * 2)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(IDLE_MS)
    tracker.start(false)
    expect(geo.clearWatch).toHaveBeenCalledWith(7)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(2)
  })
  it.each([true, false])('asks for nothing while the page is hidden (guiding: %s)', (guiding) => {
    tracker.start(guiding)
    show('hidden')
    geo.watchPosition.mockClear()
    geo.getCurrentPosition.mockClear()
    vi.advanceTimersByTime(IDLE_MS * 10)
    tracker.start(!guiding)
    tracker.start(guiding)
    expect(geo.watchPosition).not.toHaveBeenCalled()
    expect(geo.getCurrentPosition).not.toHaveBeenCalled()
    show('visible')
    expect(guiding ? geo.watchPosition : geo.getCurrentPosition).toHaveBeenCalledTimes(1)
  })
  it('drops an answer that comes after it stopped', () => {
    tracker.start(false)
    tracker.stop()
    geo.getCurrentPosition.mock.calls[0][0](position(10))
    show('visible')
    expect(onFix).not.toHaveBeenCalled()
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1)
  })
  const seen = () => fix(37, -122.06, Date.now(), 8)
  it('waits a minute after a fresh position, however often guiding ends', () => {
    for (let i = 0; i < 10; i++) {
      tracker.start(true, seen())
      vi.advanceTimersByTime(1000)
      tracker.start(false, seen())
      vi.advanceTimersByTime(1000)
    }
    expect(geo.getCurrentPosition).not.toHaveBeenCalled()
    vi.advanceTimersByTime(IDLE_MS)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1)
  })
  it('keeps a sharp position over a rough one that agrees with it, but not for long', () => {
    geo.getCurrentPosition.mockImplementation((ok) => ok(position(100, 37.0005)))
    tracker.start(false, seen())
    vi.advanceTimersByTime(HOLD_MS - 1000)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(2)
    expect(onFix).not.toHaveBeenCalled()
    vi.advanceTimersByTime(IDLE_MS)
    expect(onFix).toHaveBeenCalledTimes(1)
  })
  it('takes a rough position that contradicts the sharp one', () => {
    geo.getCurrentPosition.mockImplementation((ok) => ok(position(100, 37.002)))
    tracker.start(false, seen())
    vi.advanceTimersByTime(IDLE_MS)
    expect(onFix).toHaveBeenCalledTimes(1)
  })
  it('forgets the last position when it is stopped', () => {
    geo.getCurrentPosition.mockImplementation((ok) => ok(position(100, 37.0005)))
    tracker.start(false, seen())
    tracker.stop()
    tracker.start(false)
    expect(onFix).toHaveBeenCalledTimes(1)
  })
  it('stops when location is refused', () => {
    tracker.start(false)
    geo.getCurrentPosition.mock.calls[0][1]({ code: 1 })
    vi.advanceTimersByTime(IDLE_MS * 3)
    expect(onError).toHaveBeenCalledWith(1)
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1)
  })
})
