import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const WINTER = ['20261217', '20270224']
const SPRING = ['20270225', '20270602']
const LAST_WINTER_EVENING = '2027-02-25T06:00:00Z'
const FIRST_SPRING_NIGHT = '2027-02-25T10:17:00Z'

const times = 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,08:00:00,08:00:00,1,1\nt,08:20:00,08:20:00,2,2\n'

/** Runs the refresh in its own folder, with a fixed clock and these files in place of the network. */
function refresh(now: string, metro: { season: string[]; times?: string } | string | null, published: string[] | null, { committed = WINTER, live = ['transit', 'metro'] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'refresh-'))
  for (const d of ['scripts', 'public/data', 'site', 'gtfs']) mkdirSync(join(dir, d), { recursive: true })
  for (const s of ['schedule', 'gtfs', 'build-transit', 'build-metro']) cpSync(`scripts/${s}.mjs`, join(dir, 'scripts', `${s}.mjs`))
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text)
  write('scripts/build-data.mjs', "import { cpSync } from 'node:fs'\ncpSync('public/data/transit.json', 'public/data/places.json')")
  write(
    'network.mjs',
    `import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
globalThis.fetch = async (url) => (existsSync('site/' + basename(url)) ? new Response(readFileSync('site/' + basename(url))) : new Response('', { status: 404 }))
globalThis.Date = class extends Date { constructor() { super('${now}') } }`,
  )
  const copy = (version: string, [start, end]: string[]) => JSON.stringify({ feed: { version, start, end } })
  for (const name of ['transit', 'metro', 'places']) write(`public/data/${name}.json`, copy('committed', committed))
  if (published) for (const name of live) write(`site/${name}.json`, copy('published', published))
  if (typeof metro === 'string') write('site/gtfs.zip', metro)
  else if (metro) {
    const [start, end] = metro.season
    write('gtfs/feed_info.txt', `feed_start_date,feed_end_date,feed_version\n${start},${end},METRO\n`)
    write('gtfs/calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n1,1,1,1,1,1,0,0,${start},${end}\n`)
    write('gtfs/calendar_dates.txt', 'service_id,date,exception_type\n')
    write('gtfs/routes.txt', 'route_id,route_short_name,route_long_name,route_color\n18,18,UCSC via Main Gate,003d6b\n')
    write('gtfs/trips.txt', 'route_id,service_id,trip_id,trip_headsign,shape_id\n18,1,t,UCSC,\n')
    write('gtfs/stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\n1,Pacific Station,36.9719,-122.0263\n2,Science Hill (UCSC),36.9990,-122.0600\n')
    write('gtfs/stop_times.txt', metro.times ?? times)
    write('gtfs/shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n')
    execFileSync('zip', ['-qr', '../site/gtfs.zip', '.'], { cwd: join(dir, 'gtfs') })
  }
  const run = spawnSync(process.execPath, ['--import', './network.mjs', 'scripts/schedule.mjs'], { cwd: dir, encoding: 'utf8' })
  return { ...run, versions: ['transit', 'metro', 'places'].map((name) => JSON.parse(readFileSync(join(dir, `public/data/${name}.json`), 'utf8')).feed.version) }
}

describe('npm run schedule', () => {
  it("uses METRO's file from the first day of its season", () => {
    const run = refresh(FIRST_SPRING_NIGHT, { season: SPRING }, WINTER)
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    expect(run.versions).toEqual(['METRO', 'METRO', 'METRO'])
  })

  it.each([
    ['is for the next season', { season: SPRING }],
    ['is missing', null],
    ['is not a zip', 'Service unavailable'],
    ['leaves out a time', { season: WINTER, times: times.replace('08:20:00,08:20:00', ',') }],
    ['has no campus bus', { season: WINTER, times: times.split('\n').slice(0, 2).join('\n') }],
  ])("keeps the published schedule while METRO's file %s", (_, metro) => {
    const run = refresh(LAST_WINTER_EVENING, metro, WINTER)
    expect(run.status).toBe(0)
    expect(run.versions).toEqual(['published', 'published', 'published'])
  })

  it('uses the committed schedule when it covers today and the published one does not', () => {
    const run = refresh(FIRST_SPRING_NIGHT, null, WINTER, { committed: SPRING })
    expect(run.status).toBe(0)
    expect(run.versions).toEqual(['committed', 'committed', 'committed'])
  })

  it.each([
    ["METRO's file fails halfway", { season: WINTER, times: times.replace('08:00:00,08:00:00', ',') }, []],
    ['half of the published schedule is missing', null, ['transit']],
  ])('never mixes two schedules when %s', (_, metro, live) => {
    const run = refresh(LAST_WINTER_EVENING, metro, WINTER, { live })
    expect(run.status).toBe(1)
    expect(run.versions).toEqual(['committed', 'committed', 'committed'])
  })

  it('fails when no schedule covers today', () => {
    const run = refresh(FIRST_SPRING_NIGHT, { season: WINTER }, WINTER)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('No METRO schedule covers 20270225')
    expect(run.versions).toEqual(['published', 'published', 'published'])
  })

  it('fails and leaves the files alone when the published schedule is missing too', () => {
    const run = refresh(LAST_WINTER_EVENING, { season: SPRING }, null)
    expect(run.status).toBe(1)
    expect(run.versions).toEqual(['committed', 'committed', 'committed'])
  })
})
