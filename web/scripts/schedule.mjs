// Rebuilds the METRO files in public/data from METRO's current GTFS file, then the places, which list its stops.
// That file holds one season. While it is for another season or can't be read, the published site's copy is used,
// or the one already here if only that covers today.
// Source: https://developer.scmetro.org/ (CC BY 4.0 and the SCMTD Developer License).
// Run: npm run schedule   (needs the network and the `unzip` command)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gtfs } from './gtfs.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const files = ['transit.json', 'metro.json'].map((name) => join(here, '..', 'public', 'data', name))
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).replaceAll('-', '')

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'classmap data tool (student project)' }, signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`${url} ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
const build = (script, ...args) => execFileSync(process.execPath, [join(here, script), ...args], { stdio: 'inherit' })
const read = () => files.map((path) => readFileSync(path))
const write = (copies) => files.forEach((path, i) => writeFileSync(path, copies[i]))
const covers = ({ start, end }) => start <= today && today <= end
const current = ([transit]) => covers(JSON.parse(transit).feed)

const before = read()
try {
  const zip = join(mkdtempSync(join(tmpdir(), 'gtfs-')), 'gtfs.zip')
  writeFileSync(zip, await download('https://developer.scmetro.org/gtfs.zip'))
  const [{ feed_start_date: start, feed_end_date: end }] = gtfs(zip)('feed_info.txt')
  if (!covers({ start, end })) throw new Error(`METRO's file covers ${start} to ${end}`)
  build('build-transit.mjs', zip)
  build('build-metro.mjs', zip)
} catch (e) {
  console.warn(`${e.message}. Keeping an earlier schedule.`)
  write(before)
  const published = await Promise.all(files.map((path) => download(`https://jmbugarin.github.io/ucsc-campus-router-v2/data/${basename(path)}`)))
  if (current(published) || !current(before)) write(published)
}
build('build-data.mjs')
if (!current(read())) throw new Error(`No METRO schedule covers ${today}`)
