import { expect, test, type Page } from '@playwright/test'

const ready = async (page: Page, hash = '') => {
  await page.goto(`/?e2e${hash}`)
  await page.waitForFunction(() => (window as unknown as { __map?: { loaded(): boolean } }).__map?.loaded(), null, { timeout: 45_000 })
}
const routeEnd = (page: Page) =>
  page.evaluate(() => {
    const f = (window as any).__map.querySourceFeatures('endpoints').find((x: any) => x.properties.role === 'from')
    return f ? (f.geometry.coordinates as [number, number]) : null
  })

test.use({ geolocation: { latitude: 36.99715, longitude: -122.05529 }, permissions: ['geolocation'] })

test('directions follow you: the route is redrawn as you move, at once when you leave it, and you arrive', async ({ page, context }) => {
  await ready(page, '#/p/stevenson-academic')
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.getByRole('button', { name: 'Directions' }).click()
  await expect(page).toHaveURL(/#\/r\/me\/stevenson-academic/)
  await page.waitForFunction(() => (window as any).__map.querySourceFeatures('route').some((f: any) => f.properties.kind === 'walk'), null, { timeout: 15_000 })
  await expect(page.getByText(/Following your location/)).toHaveCount(0)
  const first = await routeEnd(page)

  // walk 40 m along the way: the route starts from the new spot
  await context.setGeolocation({ latitude: 36.99715, longitude: -122.05484 })
  await expect.poll(async () => JSON.stringify(await routeEnd(page)), { timeout: 15_000 }).not.toBe(JSON.stringify(first))

  // step well off the route: it is redrawn at once and says so briefly
  await context.setGeolocation({ latitude: 36.99795, longitude: -122.05529 })
  await expect(page.getByRole('status').filter({ hasText: 'Rerouted from where you are' })).toBeVisible({ timeout: 15_000 })

  // reach the door
  const door = await page.evaluate(() => {
    const f = (window as any).__map.querySourceFeatures('endpoints').find((x: any) => x.properties.role === 'to')
    return f.geometry.coordinates as [number, number]
  })
  await context.setGeolocation({ latitude: door[1], longitude: door[0] })
  await expect(page.getByText(/You've arrived at Stevenson Academic Building/)).toBeVisible({ timeout: 15_000 })
})

test('once location is on, directions and Get me there start from it; the setting turns that off', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.waitForTimeout(500)
  await ready(page, '#/p/mchenry-library')
  await page.getByRole('button', { name: 'Directions' }).click()
  await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('My location')

  await ready(page, '#/r//kresge-college')
  await expect(page).toHaveURL(/#\/r\/me\/kresge-college/)

  await page.getByRole('button', { name: 'Settings and about' }).click()
  await page.getByRole('switch', { name: 'Use my location' }).click()
  await page.keyboard.press('Escape')
  await ready(page, '#/p/mchenry-library')
  await page.getByRole('button', { name: 'Directions' }).click()
  await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('')
})

test('dragging the map stops following, and the follow button brings it back', async ({ page, context }) => {
  await ready(page, '#/p/stevenson-academic')
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.getByRole('button', { name: 'Directions' }).click()
  await page.waitForFunction(() => (window as any).__map.querySourceFeatures('route').some((f: any) => f.properties.kind === 'walk'), null, { timeout: 15_000 })
  const box = (await page.locator('.map-root').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3, { steps: 8 })
  await page.mouse.up()
  const follow = page.getByRole('button', { name: 'Follow my location' })
  await expect(follow).toBeVisible()
  await follow.click()
  await expect(follow).toHaveCount(0)
  await context.setGeolocation({ latitude: 36.99715, longitude: -122.05470 })
  await page.waitForFunction(() => Math.abs((window as any).__map.getCenter().lng - -122.0547) < 0.0015, null, { timeout: 15_000 })
})

test('the location dot glides between fixes instead of jumping, and the camera keeps up', async ({ page, context }) => {
  await ready(page, '#/p/stevenson-academic')
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.getByRole('button', { name: 'Directions' }).click()
  await page.waitForFunction(() => (window as any).__map.querySourceFeatures('route').some((f: any) => f.properties.kind === 'walk'), null, { timeout: 15_000 })
  const dot = () =>
    page.evaluate(() => {
      const src = (window as any).__map.getSource('you')
      const f = src?._data?.features?.[0] ?? src?.serialize?.().data?.features?.[0]
      return f ? (f.geometry.coordinates[0] as number) : null
    })
  await page.waitForTimeout(1500)
  const start = (await dot())!
  await context.setGeolocation({ latitude: 36.99715, longitude: -122.05509 })
  const between = new Set<number>()
  await expect
    .poll(
      async () => {
        const d = Math.round(((await dot())! - start) * 1e7)
        if (d > 50 && d < 1950) between.add(d)
        return between.size
      },
      { timeout: 10_000, intervals: [20] },
    )
    .toBeGreaterThanOrEqual(1)
  await expect.poll(async () => Math.abs((await dot())! - -122.05509), { timeout: 5000 }).toBeLessThan(0.0001)

  // once following, the camera rides along with the dot rather than jumping every few metres
  await context.setGeolocation({ latitude: 36.99715, longitude: -122.05440 })
  await page.waitForFunction(() => Math.abs((window as any).__map.getCenter().lng - -122.0544) < 0.0004, null, { timeout: 15_000 })
  const from = await page.evaluate(() => (window as any).__map.getCenter().lng as number)
  await context.setGeolocation({ latitude: 36.99715, longitude: -122.05400 })
  const passing = new Set<string>()
  await expect
    .poll(
      async () => {
        const lng = await page.evaluate(() => (window as any).__map.getCenter().lng as number)
        if (lng > from + 0.00001 && lng < -122.05401) passing.add(lng.toFixed(7))
        return passing.size
      },
      { timeout: 10_000, intervals: [20] },
    )
    .toBeGreaterThanOrEqual(1)
})

const countWatches = async (page: Page) => {
  await page.addInitScript(() => {
    const geo = navigator.geolocation
    const open = new Set<number>()
    ;(window as any).__watches = open
    const watch = geo.watchPosition.bind(geo)
    const clear = geo.clearWatch.bind(geo)
    geo.watchPosition = (...a) => {
      const id = watch(...a)
      open.add(id)
      return id
    }
    geo.clearWatch = (id) => (open.delete(id), clear(id))
  })
  return () => page.evaluate(() => (window as any).__watches.size as number)
}

test('turning location off wins over a position that is still being found', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (ok) => {
      ;(window as any).__answer = () => ok({ coords: { latitude: 36.99715, longitude: -122.05529, accuracy: 8 } } as GeolocationPosition)
    }
    localStorage.setItem('locationOn', 'true')
  })
  await ready(page)
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.getByRole('button', { name: 'Settings and about' }).click()
  const setting = page.getByRole('switch', { name: 'Use my location' })
  await setting.click()
  await page.evaluate(() => (window as any).__answer())
  await page.waitForTimeout(300)
  await expect(setting).not.toBeChecked()
})

test('a route that cannot be drawn does not keep watching the position', async ({ page }) => {
  const watches = await countWatches(page)
  await page.addInitScript(() => localStorage.setItem('locationOn', 'true'))
  await ready(page, '#/r/me/me')
  await page.waitForFunction(() => (window as any).__map.getSource('you')?.serialize?.().data?.features?.length === 1)
  await page.waitForTimeout(1000)
  expect(await watches()).toBe(0)
})

test('the position is watched closely only while a route is guiding you', async ({ page, context }) => {
  const watches = await countWatches(page)
  await ready(page, '#/p/stevenson-academic')
  await page.getByRole('button', { name: 'Show my location' }).click()
  await page.waitForFunction(() => (window as any).__map.getSource('you')?.serialize?.().data?.features?.length === 1)
  expect(await watches()).toBe(0)

  await page.getByRole('button', { name: 'Directions' }).click()
  await expect.poll(watches).toBe(1)
  await page.waitForFunction(() => (window as any).__map.querySourceFeatures('endpoints').some((x: any) => x.properties.role === 'to'), null, { timeout: 15_000 })
  const door = await page.evaluate(() => (window as any).__map.querySourceFeatures('endpoints').find((x: any) => x.properties.role === 'to').geometry.coordinates as [number, number])

  const visibility = (state: string) =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  await visibility('hidden')
  expect(await watches()).toBe(0)
  await visibility('visible')
  expect(await watches()).toBe(1)

  await context.setGeolocation({ latitude: door[1], longitude: door[0] })
  await expect(page.getByText(/You've arrived at Stevenson Academic Building/)).toBeVisible({ timeout: 15_000 })
  await expect.poll(watches).toBe(0)
})
