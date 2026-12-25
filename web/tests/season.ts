import { readFileSync } from 'node:fs'
import { pacificClock, serviceRuns, shiftDay, type TransitData } from '../src/transit/schedule'

const data: TransitData = JSON.parse(readFileSync('public/data/transit.json', 'utf8'))
const dashed = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`

let day = pacificClock(new Date(`${dashed(data.feed.start)}T20:00:00Z`))
day = shiftDay(day, (9 - day.dow) % 7)
let best = day
let most = 0
for (; day.date <= data.feed.end; day = shiftDay(day, 7)) {
  const running = data.trips.filter((t) => serviceRuns(data, t.s, day)).length
  if (running > most) [best, most] = [day, running]
}

/** The Wednesday with the most campus buses in the bundled METRO season, so the tests fit every season. */
export const wednesday = dashed(best.date)

/** That Wednesday at a Pacific time of day such as `08:00`, as an ISO time. */
export const wednesdayAt = (time: string) =>
  ['-08:00', '-07:00'].map((zone) => `${wednesday}T${time}:00${zone}`).find((iso) => pacificClock(new Date(iso)).secs === +time.slice(0, 2) * 3600 + +time.slice(3) * 60)!
