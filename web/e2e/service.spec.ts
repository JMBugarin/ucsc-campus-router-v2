import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { Place } from '../src/data/types'
import { buildGraph } from '../src/routing/graph'
import { endpointOf, planRoute, type Plan } from '../src/routing/plan'
import { prepareNetwork } from '../src/transit/raptor'
import { departures, pacificClock, signAt, stopsNamed, type TransitData } from '../src/transit/schedule'
import { planTrips, type BusPart } from '../src/transit/trip'
import { wednesday, wednesdayAt } from '../tests/season'

test.use({ baseURL: 'http://localhost:4174' })

const status = (freshness: string) => ({ generation: 7, source_time: 1_794_000_000, fetched_at: null, processed_at: null, freshness })
const open = async (page: Page, at = wednesdayAt('10:00')) => {
  await page.addInitScript((when) => {
    const R = Date
    const off = new R(when).getTime() - R.now()
    globalThis.Date = class extends R {
      constructor(...a: unknown[]) { if (a.length) super(...(a as [string])); else super(R.now() + off) }
      static now() { return R.now() + off }
    } as DateConstructor
  }, at)
  await page.goto('/?e2e#/p/stop-science-hill')
  await expect(page.getByRole('region', { name: 'Next buses' })).toBeVisible({ timeout: 45_000 })
}
const note = (page: Page) => page.getByRole('region', { name: 'Next buses' }).getByRole('status')

test('fresh service predictions are labeled', async ({ page }) => {
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { status: status('fresh'), departures: [{ trip: 'x', stop: 's', time: 1_794_000_600, event_time: 1_794_000_000, kind: 'fresh' }] } }))
  await open(page)
  await expect(note(page)).toHaveText(/Live predictions from the Classmap transit service/)
})

test('a late bus stays in the list until it comes', async ({ page }) => {
  const data: TransitData = JSON.parse(readFileSync('public/data/transit.json', 'utf8'))
  const noon = Date.parse(wednesdayAt('12:00')) / 1000
  const late = departures(data, stopsNamed(data, 'Science Hill'), { ...pacificClock(new Date(noon * 1000)), secs: 0 }, 1)[0]
  const due = noon - 43_200 + late.secs
  const time = due + 610
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { status: status('fresh'), departures: [{ trip: late.trip.i, stop: data.stops[late.stop].id, time, event_time: time - 300, kind: 'fresh' }] } }))
  await open(page, new Date((due + 350) * 1000).toISOString())
  const buses = page.getByRole('region', { name: 'Next buses' }).getByRole('listitem')
  const row = buses.filter({ hasText: '10 min late' })
  await expect(row).toContainText(signAt(data, late))
  await expect(row).toContainText('4 min')
  await open(page, new Date((time + 1) * 1000).toISOString())
  await page.reload()
  await expect(note(page)).toHaveText(/Live predictions/)
  await expect(buses.first()).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('stale service falls back to the bundled schedule', async ({ page }) => {
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { status: status('stale'), departures: [] } }))
  await open(page)
  await expect(note(page)).toHaveText(/stale; showing the bundled schedule/)
  await expect(page.getByLabel(/^Route (11|16|18|19|20)$/).first()).toBeVisible()
})

test('service outage keeps offline schedule and rooms usable', async ({ page }) => {
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ status: 503, json: { error: 'database unavailable' } }))
  await open(page)
  await expect(note(page)).toHaveText(/Transit service unavailable/)
  await expect(page.getByLabel(/^Route (11|16|18|19|20)$/).first()).toBeVisible()
  await page.getByRole('combobox', { name: 'Search UCSC' }).fill('mchenry library')
  await expect(page.getByRole('option').first()).toContainText('McHenry Library')
})

test('malformed service response is treated as unavailable', async ({ page }) => {
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { departures: 'nope' } }))
  await open(page)
  await expect(note(page)).toHaveText(/Transit service unavailable/)
})

test('service worker never caches transit responses', async ({ page }) => {
  let state = 'fresh'
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { status: status(state), departures: state === 'fresh' ? [{ trip: 'x', stop: 's', time: 1_794_000_600, event_time: 1_794_000_000, kind: 'fresh' }] : [] } }))
  await open(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null || navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect(page.getByRole('region', { name: 'Next buses' })).toBeVisible({ timeout: 45_000 })
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await expect(note(page)).toHaveText(/Live predictions/)
  state = 'stale'
  await page.reload()
  await expect(note(page)).toHaveText(/stale; showing the bundled schedule/)
  expect(await page.evaluate(async () => (await caches.keys()).length && (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).filter(r => r.url.includes('/svc/')).length))).reduce((a, b) => a + b, 0))).toBe(0)
})

test('weekly counting is off until chosen, sends only an id and week, and withdrawal deletes it', async ({ page }) => {
  const posts: unknown[] = []
  const deletes: string[] = []
  await page.route('**/svc/v1/departures?**', r => r.fulfill({ json: { status: status('fresh'), departures: [] } }))
  await page.route('**/svc/v1/activity**', r => {
    const req = r.request()
    if (req.method() === 'POST') posts.push(req.postDataJSON())
    if (req.method() === 'DELETE') deletes.push(new URL(req.url()).searchParams.get('install') ?? '')
    return r.fulfill({ status: 204 })
  })
  await open(page)
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Settings and about' }).click()
  const toggle = page.getByRole('switch', { name: 'Count my weekly use' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  const code = (await page.getByText(/^Participant code: /).textContent())!.slice(-8)
  await page.keyboard.press('Escape')
  await page.getByRole('combobox', { name: 'Search UCSC' }).fill('mchenry library')
  await page.getByRole('option').first().click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0]).toEqual({ install: expect.stringMatching(new RegExp(`^${code}-`)), week: new Date(Date.parse(wednesday) - 2 * 86_400_000).toISOString().slice(0, 10) })
  await page.getByRole('button', { name: 'Settings and about' }).click()
  await page.getByRole('switch', { name: 'Count my weekly use' }).click()
  await expect.poll(() => deletes.length).toBe(1)
  expect(deletes[0]).toBe((posts[0] as { install: string }).install)
})

test('room feedback sends only the room, the kind and the note', async ({ page }) => {
  const posts: unknown[] = []
  await page.route('**/svc/v1/room-feedback', (r) => {
    posts.push(r.request().postDataJSON())
    return r.fulfill({ status: 204 })
  })
  await page.goto('/?e2e#/p/baskin-engineering-152')
  const fb = page.getByRole('region', { name: 'Room feedback' })
  await expect(fb).toBeVisible({ timeout: 45_000 })
  await fb.getByRole('button', { name: 'Easy to find' }).click()
  await expect(fb.getByRole('status')).toContainText('Marked easy to find')
  await expect(fb.getByRole('button', { name: 'Easy to find' })).toBeDisabled()
  await fb.getByRole('button', { name: 'Add a tip' }).click()
  await fb.getByLabel('Your finding tip').fill('Door is tucked behind the vending machines')
  await fb.getByRole('button', { name: 'Send' }).click()
  await expect(fb.getByRole('status')).toContainText('checked before it shows up')
  expect(posts).toEqual([
    { place: 'baskin-engineering-152', kind: 'easy' },
    { place: 'baskin-engineering-152', kind: 'tip', message: 'Door is tucked behind the vending machines' },
  ])

  await page.getByRole('button', { name: 'Back to search' }).click()
  await page.getByRole('combobox', { name: 'Search UCSC' }).fill('crown 999')
  await page.getByRole('button', { name: /Can't find your room/ }).click()
  await expect(page.getByLabel('Which room is missing?')).toHaveValue('crown 999')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText("Thanks. We'll look for that room.")).toBeVisible()
  expect(posts[2]).toEqual({ place: 'campus', kind: 'missing', message: 'crown 999' })
})

test('a busy server is explained and nothing is marked sent', async ({ page }) => {
  await page.route('**/svc/v1/room-feedback', (r) => r.fulfill({ status: 429, json: { error: 'too much feedback right now, try again in a minute' } }))
  await page.goto('/?e2e#/p/thimann-labs-101')
  const fb = page.getByRole('region', { name: 'Room feedback' })
  await expect(fb).toBeVisible({ timeout: 45_000 })
  await fb.getByRole('button', { name: 'Easy to find' }).click()
  await expect(fb.getByRole('alert')).toContainText('Try again in a minute')
  await expect(fb.getByRole('button', { name: 'Easy to find' })).toBeEnabled()
})

/** The first bus the app offers from one place to another, leaving on that Wednesday at 10:00. */
function firstBus(from: string, to: string): BusPart {
  const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8'))
  const graph = buildGraph(read('graph'))
  const places: Place[] = read('places').places
  const [a, b] = [from, to].map((id) => endpointOf(places.find((p) => p.id === id)!))
  const walkOnly = (planRoute(graph, a, b) as Plan).seconds
  const trips = planTrips(prepareNetwork(read('metro')), graph, a, b, { kind: 'leave', at: Date.parse(wednesdayAt('10:00')) }, false, null, { walkOnly })
  return trips[0].parts.find((p): p is BusPart => p.kind === 'bus')!
}

test('a trip shows its bus live with how full it is, and the alerts that touch it', async ({ page }) => {
  await page.addInitScript((when) => {
    const R = Date
    const off = new R(when).getTime() - R.now()
    globalThis.Date = class extends R {
      constructor(...a: unknown[]) { if (a.length) super(...(a as [string])); else super(R.now() + off) }
      static now() { return R.now() + off }
    } as DateConstructor
  }, wednesdayAt('10:00'))
  const bus = firstBus('baskin-engineering', 'oakes-college')
  const now = Date.parse(wednesdayAt('10:00')) / 1000
  const status = { source_time: now - 10, fetched_at: null, freshness: 'fresh' }
  await page.route('**/svc/v1/departures?**', (r) => r.fulfill({ json: { status: { ...status, generation: 1, processed_at: null }, departures: [] } }))
  await page.route('**/svc/v1/vehicles', (r) => r.fulfill({ json: { status, vehicles: [{ id: '2214', label: '2214', trip: bus.tripId, route: bus.route, lat: 36.9985, lon: -122.0602, time: now - 15, occupancy: 'few_seats' }, { id: 'old', trip: 'x', route: '20', lat: 36.99, lon: -122.06, time: now - 900 }] } }))
  await page.route('**/svc/v1/alerts', (r) => r.fulfill({ json: { status, alerts: [{ id: 'a', header: 'Detour on Mission St', routes: [bus.route] }, { id: 'b', header: 'Route 3 change', routes: ['3'] }] } }))
  await page.goto('/?e2e#/r/baskin-engineering/oakes-college')
  await page.waitForFunction(() => (window as any).__map?.loaded(), null, { timeout: 45_000 })
  await page.getByRole('radio', { name: /^Bus/ }).click()
  await expect(page.getByText('Bus 2214 is on the map: few seats.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Detour on Mission St')).toBeVisible()
  await expect(page.getByText('Route 3 change')).toHaveCount(0)
  await page.waitForFunction(() => (window as any).__map.querySourceFeatures('buses').some((f: any) => f.properties.id === '2214' && f.properties.hi === 1), null, { timeout: 15_000 })
  expect(await page.evaluate(() => (window as any).__map.querySourceFeatures('buses').find((f: any) => f.properties.id === '2214').properties.label)).toBe(bus.route)
  const ids = await page.evaluate(() => (window as any).__map.querySourceFeatures('buses').map((f: any) => f.properties.id))
  expect(ids).not.toContain('old')
})
