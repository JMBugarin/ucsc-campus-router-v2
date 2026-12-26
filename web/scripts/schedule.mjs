// Rebuilds the METRO files in public/data from METRO's current GTFS file, then the places, which list its stops.
// That file holds one season. While it holds the next one, the published site's copy is kept.
// If it can't be used for another reason, the best earlier copy is kept, published or committed, and the exit code is 3.
// Any other failure leaves the files as they were.
// Source: https://developer.scmetro.org/ (CC BY 4.0 and the SCMTD Developer License).
// Run: npm run schedule   (needs Node 22.18 or newer, the network and the `unzip` command)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { feedCovers, pacificClock, serviceRuns, shiftDay } from '../src/transit/schedule.ts'
import { checkFeed, gtfs } from './gtfs.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const files = ['transit.json', 'metro.json'].map((name) => join(here, '..', 'public', 'data', name))
const today = pacificClock(new Date())

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'classmap data tool (student project)' }, signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`${url} ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
const build = (script, ...args) => execFileSync(process.execPath, [join(here, script), ...args], { stdio: 'inherit' })
const parse = (copies) => copies.map((copy) => JSON.parse(copy))
const read = () => files.map((path) => readFileSync(path))
const write = (copies) => files.forEach((path, i) => writeFileSync(path, copies[i]))

function sameSeason([data, metro]) {
  return data.feed?.start && data.feed.end && JSON.stringify(data.feed) === JSON.stringify(metro.feed)
}

/** METRO stops for single holidays, so a season with more days without a campus bus is damaged. No season reaches 200 days. */
function usable(pair) {
  const [data, metro] = pair
  if (!sameSeason(pair) || !feedCovers(data, today)) return false
  const trips = new Set((metro.patterns ?? []).flatMap((p) => p.t.map((t) => t[3])))
  if (data.trips.some((t) => !trips.has(t.i))) return false
  const days = Array.from({ length: 401 }, (_, i) => shiftDay(today, i - 200)).filter((day) => day.date >= data.feed.start && day.date <= data.feed.end)
  return days.filter((day) => !data.trips.some((t) => serviceRuns(data, t.s, day))).length < days.length / 7
}

const before = read()
let early = false
try {
  const zip = join(mkdtempSync(join(tmpdir(), 'gtfs-')), 'gtfs.zip')
  writeFileSync(zip, await download('https://developer.scmetro.org/gtfs.zip'))
  early = checkFeed(gtfs(zip)).feed_start_date > today.date
  build('build-transit.mjs', zip)
  build('build-metro.mjs', zip)
  if (!usable(parse(read()))) throw new Error(`METRO's file has no complete season for ${today.date}`)
} catch (e) {
  console.warn(`${e.message}. Keeping an earlier schedule.`)
  write(before)
  const published = await Promise.all(files.map((path) => download(`https://jmbugarin.github.io/ucsc-campus-router-v2/data/${basename(path)}`)))
  const pair = parse(published)
  if (usable(pair) || !usable(parse(before))) {
    if (!sameSeason(pair)) throw new Error('Published METRO files do not name the same season')
    write(published)
  }
  if (!early) process.exitCode = 3
}
build('build-data.mjs')
if (!usable(parse(read()))) {
  console.warn(`No METRO schedule covers ${today.date}.`)
  process.exitCode = 3
}
