// Draws the web map's markers (web/src/map/markers.ts) as pictures for the phone app, at 1, 2 and 3 pixels per point.
// Their colors are the phone's own (categoryColors in mobile/src/theme/colors.ts).
// Run it after a change to their icons or to those colors: node scripts/make_map_markers.mjs (needs `npm ci` in web/).
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { launch } from '../web/scripts/shot.mjs'

const web = new URL('../web/', import.meta.url)
const out = new URL('../mobile/assets/images/map/', import.meta.url)
const { createServer } = await import(createRequire(new URL('package.json', web)).resolve('vite'))

const server = await createServer({ root: fileURLToPath(web), configFile: false, logLevel: 'error' })
await server.listen(0)
const { categoryColors } = await server.ssrLoadModule(fileURLToPath(new URL('../mobile/src/theme/colors.ts', import.meta.url)))
const browser = await launch()
const page = await browser.newPage()
await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
await page.goto(`${server.resolvedUrls.local[0]}blank`)

mkdirSync(out, { recursive: true })
for (const px of [1, 2, 3]) {
  const pictures = await page.evaluate(async ({ px, categoryColors }) => {
    const { CATEGORY_COLOR } = await import('/src/design/tokens.ts')
    Object.assign(CATEGORY_COLOR, categoryColors)
    const { addMarkerImages } = await import('/src/map/markers.ts')
    const drawn = {}
    const addImage = (name, data) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: data.width, height: data.height })
      canvas.getContext('2d').putImageData(data, 0, 0)
      drawn[name] = canvas.toDataURL('image/png').split(',')[1]
    }
    addMarkerImages({ hasImage: () => false, addImage }, px)
    return drawn
  }, { px, categoryColors })
  for (const [name, png] of Object.entries(pictures)) {
    if (name.startsWith('pin-')) writeFileSync(new URL(`${name}${px === 1 ? '' : `@${px}x`}.png`, out), Buffer.from(png, 'base64'))
  }
}
await browser.close()
await server.close()
