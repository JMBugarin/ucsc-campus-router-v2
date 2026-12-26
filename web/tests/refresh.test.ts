import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MetroFile } from '../src/transit/raptor'
import type { TransitData } from '../src/transit/schedule'

const WINTER = ['20261217', '20270224']
const SPRING = ['20270225', '20270602']
const LAST_WINTER_EVENING = '2027-02-25T06:00:00Z'
const FIRST_SPRING_NIGHT = '2027-02-25T10:17:00Z'

const times = 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,08:00:00,08:00:00,1,1\nt,08:20:00,08:20:00,2,2\n'

interface Site {
  /** the season of each published file */
  transit?: string[]
  metro?: string[]
  missingTrip?: boolean
  duplicate?: boolean
}
interface Feed {
  season: string[]
  times?: string
  trips?: string
  calendar?: string[]
  days?: string
  service?: string
  exceptions?: string
  route?: string
  stop?: string
}
/** Runs the refresh in its own folder, with a fixed clock and these files in place of the network. */
function refresh(now: string, metro: Feed | string | null, site: Site, committed = WINTER, missingCommittedTrip = false) {
  const dir = mkdtempSync(join(tmpdir(), 'refresh-'))
  for (const d of ['scripts', 'src/transit', 'public/data', 'site', 'gtfs']) mkdirSync(join(dir, d), { recursive: true })
  for (const s of ['scripts/schedule.mjs', 'scripts/gtfs.mjs', 'scripts/build-transit.mjs', 'scripts/build-metro.mjs', 'src/transit/schedule.ts']) cpSync(s, join(dir, s))
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text)
  write('scripts/build-data.mjs', "import { cpSync } from 'node:fs'\ncpSync('public/data/transit.json', 'public/data/places.json')")
  write(
    'network.mjs',
    `import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
globalThis.fetch = async (url) => (existsSync('site/' + basename(url)) ? new Response(readFileSync('site/' + basename(url))) : new Response('', { status: 404 }))
globalThis.Date = class extends Date { constructor(...a) { super(...(a.length ? a : ['${now}'])) } }`,
  )
  const ids = [...'abcdefghij']
  const copy = (version: string, [start, end]: string[], missingTrip = false, duplicate = false) =>
    JSON.stringify({
      feed: { version, start, end },
      services: [{ d: [1, 1, 1, 1, 1, 1, 1], a: start, z: end, add: [], del: [] }],
      trips: ids.map((i) => ({ i, s: 0 })),
      patterns: [{ p: [[0]], t: ids.map((id, i) => [0, duplicate ? 0 : 60 * i, 0, missingTrip && !i ? 'x' : id]) }],
    })
  for (const name of ['transit', 'metro', 'places']) write(`public/data/${name}.json`, copy('committed', committed, missingCommittedTrip))
  if (site.transit) write('site/transit.json', copy('published', site.transit))
  if (site.metro) write('site/metro.json', copy('published', site.metro, site.missingTrip, site.duplicate))
  if (typeof metro === 'string') write('site/gtfs.zip', metro)
  else if (metro) {
    const [start, end] = metro.season
    write('gtfs/feed_info.txt', `feed_start_date,feed_end_date,feed_version\n${start},${end},METRO\n`)
    write('gtfs/calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n1,${metro.days ?? '1,1,1,1,1,1,1'},${metro.calendar ?? metro.season}\n${metro.service ?? ''}`)
    write('gtfs/calendar_dates.txt', 'service_id,date,exception_type\n' + (metro.exceptions ?? ''))
    write('gtfs/routes.txt', 'route_id,route_short_name,route_long_name,route_color\n' + (metro.route ?? '18,18,UCSC via Main Gate,003d6b\n'))
    write('gtfs/trips.txt', 'route_id,service_id,trip_id,trip_headsign,shape_id\n18,1,t,UCSC,\n' + (metro.trips ?? ''))
    write('gtfs/stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\n' + (metro.stop ?? '1,Pacific Station,36.9719,-122.0263') + '\n2,Science Hill (UCSC),36.9990,-122.0600\n')
    write('gtfs/stop_times.txt', metro.times ?? times)
    write('gtfs/shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n')
    execFileSync('zip', ['-qr', '../site/gtfs.zip', '.'], { cwd: join(dir, 'gtfs') })
  }
  const run = spawnSync(process.execPath, ['--import', './network.mjs', 'scripts/schedule.mjs'], { cwd: dir, encoding: 'utf8' })
  const read = (name: string) => JSON.parse(readFileSync(join(dir, `public/data/${name}.json`), 'utf8'))
  return { ...run, read, versions: ['transit', 'metro', 'places'].map((name) => read(name).feed.version) }
}

const live = (season: string[]): Site => ({ transit: season, metro: season })
const all = (version: string) => [version, version, version]

describe('npm run schedule', () => {
  it.each([
    ['first', FIRST_SPRING_NIGHT, SPRING],
    ['last', LAST_WINTER_EVENING, WINTER],
  ])("uses METRO's file on the %s day of its season", (_, now, season) => {
    const run = refresh(now, { season }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('METRO'))
  })

  const extra = times + 'u,8:00:00,8:00:00,1,1\nu,8:20:00,8:20:00,1,2\n'
  it.each([
    ['an invalid weekday', { days: '1,1,1,1,1,1,2' }, 'Invalid weekday'],
    ['an unknown exception service', { exceptions: '2,20261225,2' }, 'Unknown service'],
    ['an exception before the season', { exceptions: '1,20261216,2' }, 'Invalid exception date'],
    ['an exception after the season', { exceptions: '1,20270225,2' }, 'Invalid exception date'],
    ['a malformed exception date', { exceptions: '1,202612x5,2' }, 'Invalid exception date'],
    ['an invalid exception type', { exceptions: '1,20261225,3' }, 'Invalid exception type'],
    ['a repeated sequence', { times: times.replace('2,2\n', '2,1\n') }, 'Repeated stop sequence'],
    ['a missing route number', { route: '18,,UCSC,003d6b' }, 'Unknown route'],
    ['a missing headsign', { trips: '18,1,u,,\n', times: extra }, 'Missing headsign'],
    ['a missing stop name', { stop: '1,,36.9719,-122.0263' }, 'Unknown stop'],
    ['a missing latitude', { stop: '1,Pacific Station,,-122.0263' }, 'Unknown stop'],
    ['a missing longitude', { stop: '1,Pacific Station,36.9719,' }, 'Unknown stop'],
    ['an unknown trip', { times: extra }, 'Unknown trip'],
    ['an unknown stop', { times: times + 't,09:00:00,09:00:00,3,3\n' }, 'Unknown stop'],
    ['an unknown route', { trips: '19,1,u,Town,\n', times: extra }, 'Unknown route'],
    ['an unknown service', { trips: '18,2,u,Town,\n', times: extra }, 'Unknown service'],
    ['a trip without stops', { trips: '18,1,u,Town,\n' }, 'Fewer than two stops'],
    ['only the campus stop left', { times: times.replace('t,08:00:00,08:00:00,1,1\n', '') }, 'Fewer than two stops'],
    ['a missing arrival', { times: times.replace('08:00:00,', ',') }, 'for a time'],
    ['a missing departure', { times: times.replace('08:00:00,08:00:00', '08:00:00,') }, 'for a time'],
    ['a malformed time', { times: times.replace('08:00:00', '8:0:00') }, 'for a time'],
    ['a padded time', { times: times.replace('08:00:00', ' 08:00:00') }, 'for a time'],
    ['99 minutes', { times: times.replaceAll('08:20:00', '08:99:00') }, 'for a time'],
    ['60 seconds', { times: times.replaceAll('08:20:00', '08:20:60') }, 'for a time'],
    ['departure before arrival', { times: times.replace('08:00:00', '08:00:01') }, 'Times go backwards'],
    ['arrival before the previous departure', { times: times.replace('08:00:00,08:00:00', '08:00:00,08:20:01') }, 'Times go backwards'],
    ['a short start date', { season: ['2026121', WINTER[1]] }, 'Invalid METRO feed dates'],
    ['a nonnumeric end date', { season: [WINTER[0], '2027022x'] }, 'Invalid METRO feed dates'],
    ['reversed dates', { season: [SPRING[0], WINTER[1]] }, 'Invalid METRO feed dates'],
  ])('rejects a feed with %s before building', (_, changes, error) => {
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, calendar: WINTER, ...changes }, live(WINTER))
    expect(run.status, run.stderr).toBe(3)
    expect(run.stderr).toContain(error)
    expect(run.stdout).not.toContain('transit:')
    expect(run.versions).toEqual(all('published'))
  })

  const variant = `1-1010000,1,0,1,0,0,0,0,${WINTER}`
  it.each([
    ['the variant lost a cancellation', '1,20261225,2'],
    ['the base lost a cancellation', '1-1010000,20261225,2'],
    ['the dates differ despite equal counts', '1,20261225,2\n1-1010000,20270101,2'],
  ])('rejects weekday variants when %s', (_, exceptions) => {
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, service: variant, exceptions }, live(WINTER))
    expect(run.status, run.stderr).toBe(3)
    expect(run.stderr).toContain('1-1010000')
    expect(run.versions).toEqual(all('published'))
  })

  it.each([
    ['equal cancellations and a separate addition', variant, '1-1010000,20261225,2\n1-1010000,20261226,1'],
    ['different weekday digits', variant.replace('1010000', '1010100'), ''],
    ['a different start', variant.replace(WINTER[0], '20261218'), ''],
    ['a different end', variant.replace(WINTER[1], '20270223'), ''],
  ])('accepts a service with %s', (_, service, rows) => {
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, service, exceptions: '1,20261225,2\n' + rows }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('METRO'))
  })

  it('orders stops by sequence and allows gaps and times past midnight', () => {
    const rows = times.split('\n')
    const unordered = [rows[0], 't,25:59:59,25:59:59,2,10', 't,8:00:00,8:00:00,1,2'].join('\n')
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, times: unordered }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('METRO'))
  })

  /** METRO's rows for campus buses that leave at these hours. */
  const buses = (id: string, service: number, hours: number[]) => ({
    trips: hours.map((_, i) => `18,${service},${id}${i},UCSC,\n`).join(''),
    times: hours.map((h, i) => `${id}${i},${h}:00:00,${h}:00:00,1,1\n${id}${i},${h}:20:00,${h}:20:00,2,2\n`).join(''),
  })
  const day = [9, 10, 11, 12, 13, 14, 15, 16, 17]
  const [first, second] = [buses('u', 1, day), buses('v', 2, day)]
  const duplicate = { trips: first.trips + second.trips, times: times + first.times + second.times }
  it.each([
    ['current', WINTER],
    ['next', SPRING],
  ])('reports duplicate trips in the %s season', (_, season) => {
    const service = `2,1,1,1,1,1,1,1,${season[1]},${season[1]}`
    const run = refresh(LAST_WINTER_EVENING, { season, ...duplicate, service }, live(WINTER))
    expect(run.status, run.stderr).toBe(3)
    expect(run.versions).toEqual(all('published'))
  })

  it('allows identical trips on separate days when the exception table is complete', () => {
    const service = '2,1,1,1,1,1,1,1,20270224,20270224'
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, ...duplicate, service, exceptions: '1,20270224,2' }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('METRO'))
  })

  const signed = times.replace('stop_sequence', 'stop_sequence,stop_headsign')
  it.each([
    [8, 'the same', '', 0],
    [9, 'the same', '', 3],
    [9, 'other', ',Town', 3],
  ])('checks a day on which %i buses repeat another with %s signs at the stops', (repeats, _, sign, status) => {
    const { trips, times: rows } = buses('u', 1, Array(repeats).fill(8))
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, trips, times: signed + rows.replaceAll('\n', `${sign}\n`) }, live(WINTER))
    expect(run.status, run.stderr).toBe(status)
    expect(run.versions).toEqual(all(status ? 'published' : 'METRO'))
  })

  it.each([
    ['sign', { ...second, trips: second.trips.replaceAll('UCSC', 'Town') }],
    ['time at the next stop', { ...second, times: second.times.replaceAll(':20:', ':30:') }],
  ])('allows buses at the same times with another %s', (_, other) => {
    const both = { trips: first.trips + other.trips, times: times + first.times + other.times, service: `2,1,1,1,1,1,1,1,${WINTER}` }
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, ...both }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('METRO'))
  })

  it('keeps the signs of each bus, and the name of its trip where a stop has none', () => {
    const trips = '18,1,u,18 - Town,\n18,1,v,18 - Town,\n'
    const rows = 'u,9:00:00,9:00:00,1,1,18 - Harbor\nu,9:20:00,9:20:00,2,2, \nv,9:00:00,9:00:00,1,1,18 - \nv,9:20:00,9:20:00,2,2,Harbor\n'
    const { read } = refresh(LAST_WINTER_EVENING, { season: WINTER, trips, times: signed + rows }, live(WINTER))
    const [transit, metro]: [TransitData, MetroFile] = [read('transit'), read('metro')]
    expect(transit.trips.map((t) => [t.i, ...t.t.map(([, , sign]) => transit.signs?.[sign!])])).toEqual([['t', 'UCSC'], ['u', 'Town'], ['v', 'Harbor']])
    expect(metro.patterns.flatMap((p) => p.t.map((t) => [t[3], ...p.sg!.map((sign) => metro.signs?.[sign])]))).toEqual([['u', 'Harbor', 'Town'], ['v', 'Town', 'Harbor'], ['t', 'UCSC', 'UCSC']])
  })

  it.each([[5, 0], [6, 3]])('checks a season with %i days without campus buses', (count, status) => {
    const exceptions = Array.from({ length: count }, (_, i) => `1,${20261217 + i},2`).join('\n')
    const run = refresh(LAST_WINTER_EVENING, { season: WINTER, exceptions }, live(WINTER))
    expect(run.status, run.stderr).toBe(status)
    expect(run.versions).toEqual(all(status ? 'published' : 'METRO'))
  })

  it('keeps the published schedule while METRO already has the next season', () => {
    const run = refresh(LAST_WINTER_EVENING, { season: SPRING }, live(WINTER))
    expect(run.status, run.stderr).toBe(0)
    expect(run.versions).toEqual(all('published'))
  })

  it.each([
    ['is missing', null],
    ['is not a zip', 'Service unavailable'],
    ['is from an earlier season', { season: ['20260910', '20261216'] }],
    ['leaves out a time', { season: WINTER, times: times.replace('08:20:00,08:20:00', ',') }],
    ['has no campus bus', { season: WINTER, times: times.split('\n').slice(0, 2).join('\n') }],
    ['has the calendar of another season', { season: WINTER, calendar: ['20260910', '20261216'] }],
    ['has no bus on Sundays', { season: WINTER, days: '1,1,1,1,1,1,0' }],
    ['does not say when its season starts', { season: ['', WINTER[1]], calendar: WINTER }],
  ])("keeps the published schedule and says so when METRO's file %s", (_, metro) => {
    const run = refresh(LAST_WINTER_EVENING, metro, live(WINTER))
    expect(run.status, run.stderr).toBe(3)
    expect(run.versions).toEqual(all('published'))
  })

  it.each([
    ['the published calendar doubles a trip', null, { ...live(SPRING), duplicate: true }],
    ['the published patterns omit a campus trip', null, { ...live(SPRING), missingTrip: true }],
    ['the published one has ended', null, live(WINTER)],
    ['the published one mixes two seasons', null, { transit: SPRING, metro: WINTER }],
    ["METRO's buses stop after a week", { season: SPRING, calendar: ['20270225', '20270303'] }, live(WINTER)],
  ])('uses the committed schedule when only that covers today and %s', (_, metro, site) => {
    const run = refresh(FIRST_SPRING_NIGHT, metro, site, SPRING)
    expect(run.status, run.stderr).toBe(3)
    expect(run.versions).toEqual(all('committed'))
  })

  it('rejects committed patterns that omit a campus trip', () => {
    const run = refresh(FIRST_SPRING_NIGHT, null, live(WINTER), SPRING, true)
    expect(run.status, run.stderr).toBe(3)
    expect(run.versions).toEqual(all('published'))
  })

  it('leaves the files alone when the committed season has ended and the published files mix seasons', () => {
    const run = refresh(FIRST_SPRING_NIGHT, null, { transit: SPRING, metro: WINTER })
    expect(run.status, run.stderr).toBe(1)
    expect(run.versions).toEqual(all('committed'))
  })

  it.each([
    ['late', WINTER],
    ['early', ['20270226', '20270602']],
  ])("keeps the published schedule when none covers today and METRO's file is %s", (_, season) => {
    const run = refresh(FIRST_SPRING_NIGHT, { season }, live(WINTER))
    expect(run.status, run.stderr).toBe(3)
    expect(run.stderr).toContain('No METRO schedule covers 20270225')
    expect(run.versions).toEqual(all('published'))
  })

  it.each([
    ['METRO has the next season', { season: SPRING }, {}],
    ["METRO's file fails halfway", { season: WINTER, times: times.replace('08:00:00,08:00:00', ',') }, {}],
    ['half of the published schedule is missing', null, { transit: WINTER }],
  ])('leaves the files alone when it cannot know what is published and %s', (_, metro, site) => {
    const run = refresh(LAST_WINTER_EVENING, metro, site)
    expect(run.status, run.stderr).toBe(1)
    expect(run.versions).toEqual(all('committed'))
  })
})
