type Periods = [number, number][]
export interface Hours {
  source: string
  provider: string
  menu?: string
  closed?: boolean
  week: (Periods | null)[]
  exceptions: Record<string, Periods | null>
  notice?: { start: string; end: string; name: string } | null
  through?: string
  read?: string
}
export interface Snapshot {
  read: string
  through: string
  places: Record<string, Hours>
}

const validDate = (d: string) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
const periods = (p: unknown) => Array.isArray(p) && p.every(pair => Array.isArray(pair) && pair.length === 2 &&
  pair.every(Number.isInteger) && pair[0] >= 0 && pair[0] < 1440 && pair[1] > pair[0] && pair[1] <= pair[0] + 1440)
const official = (url: string) => typeof url === 'string' &&
  /^https:\/\/(basicneeds\.ucsc\.edu|dining\.ucsc\.edu|library\.ucsc\.edu|goslugs\.com|iveta\.com|nutrition\.sa\.ucsc\.edu)\//.test(url)
const ivetaMenu = 'https://order.toasttab.com/online/iveta-campus-llc-1156-high-st'

export function isSnapshot(value: unknown): value is Snapshot {
  const data = value as Snapshot
  return !!data && validDate(data.read) && validDate(data.through) && data.read <= data.through &&
    !!data.places && typeof data.places === 'object' && !Array.isArray(data.places) &&
    Object.keys(data.places).length > 0 && Object.entries(data.places).every(([id, h]) =>
      !!h && official(h.source) && typeof h.provider === 'string' &&
      (h.menu === undefined || (id === 'cafe-iveta-n395037306' ? h.menu === ivetaMenu : official(h.menu))) &&
      (h.closed === undefined || typeof h.closed === 'boolean') && (!h.through || validDate(h.through)) &&
      // A read date in the future would hold back each later read.
      (h.read === undefined || (validDate(h.read) && h.read <= data.read)) &&
      (h.read ?? data.read) <= (h.through ?? data.through) &&
      Array.isArray(h.week) && h.week.length === 7 && h.week.every(day => day === null || periods(day)) &&
      !!h.exceptions && typeof h.exceptions === 'object' && !Array.isArray(h.exceptions) &&
      Object.entries(h.exceptions).every(([d, p]) => validDate(d) && (p === null || periods(p))) &&
      (h.notice == null || (validDate(h.notice.start) && validDate(h.notice.end) &&
        h.notice.start <= h.notice.end && typeof h.notice.name === 'string')))
}

/** The places of `base`, each from the snapshot that read it last. */
export function newestHours(base: Snapshot, other: Snapshot): Snapshot {
  const stamp = (data: Snapshot, id: string) => {
    const h = Object.hasOwn(data.places, id) ? data.places[id] : undefined
    return h && { ...h, read: h.read ?? data.read, through: h.through && h.through < data.through ? h.through : data.through }
  }
  const places = Object.keys(base.places).map((id): [string, Hours] => {
    const mine = stamp(base, id)!
    const theirs = stamp(other, id)
    return [id, theirs && theirs.read >= mine.read ? theirs : mine]
  })
  return {
    read: base.read > other.read ? base.read : other.read,
    through: base.through > other.through ? base.through : other.through,
    places: Object.fromEntries(places),
  }
}

const zone = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function pacific(at: Date) {
  const p = Object.fromEntries(zone.formatToParts(at).map(part => [part.type, part.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) % 24 * 60 + Number(p.minute) }
}

const dayMs = 86400000
const shift = (date: string, n: number) => new Date(Date.parse(date) + dayMs * n).toISOString().slice(0, 10)
const weekday = (date: string) => (new Date(date).getUTCDay() + 6) % 7
const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const clock = (m: number) => {
  const h = Math.floor(m / 60) % 24
  return `${h % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`
}
const allDay = ([a, b]: [number, number]) => a === 0 && b === 1440
const label = (p: Periods | null) => p === null ? 'Check hours' : p.length === 0 ? 'Closed' : p.some(allDay) ? 'Open 24 hours' :
  p.map(([a, b]) => clock(a) + ' – ' + clock(b) + (b > 1440 ? ' next day' : '')).join(', ')

export function hoursAt(data: Snapshot, id: string, at: Date) {
  const h = data.places[id]
  if (!h || !Object.hasOwn(data.places, id)) return null
  const { date, minute } = pacific(at)
  const lastRead = h.read ?? data.read
  const special = (d: string) => h.notice && d >= h.notice.start && d <= h.notice.end
  const expired = (d: string) => d > data.through || (!!h.through && d > h.through)
  const get = (d: string) => {
    if (d < lastRead && !h.exceptions[d] && d !== shift(date, -1)) return null
    if (expired(d)) return null
    if (h.closed) return []
    const times = Object.hasOwn(h.exceptions, d) ? h.exceptions[d] : special(d) ? null : h.week[weekday(d)]
    return times?.slice().sort(([a], [b]) => a - b) ?? null
  }
  const today = get(date)
  const prior = shift(date, -1)
  const overnight = expired(date) ? 0 : (get(prior) ?? []).reduce((end, pair) => Math.max(end, pair[1] - 1440), 0)
  const carry: Periods = overnight ? [[0, overnight]] : []
  const displayed = today && [...carry, ...today]
  const week = Array.from({ length: 7 }, (_, n) => {
    const d = shift(date, n)
    return { day: names[weekday(d)]!, hours: label(n === 0 ? displayed : get(d)) }
  })
  const read = new Date(lastRead).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const status = (text: string, state: 'check' | 'closed' | 'open' | 'soon') => ({
    state, text, week, today: label(displayed), menu: h.menu, source: h.source, credit: `Hours from ${h.provider}, read ${read}`,
  })
  const running = [...carry, ...(today ?? [])].find(([a, b]) => minute >= a && minute < b)
  if (running) {
    // A place that stays open past midnight can close on a later day.
    const ahead = Array.from({ length: 8 }, (_, n) => (get(shift(date, n)) ?? []).map(([a, b]) => [a + n * 1440, b + n * 1440] as const)).flat()
    let end = running[1]
    for (const [a, b] of ahead) if (a <= end && b > end) end = b
    if (end > 7 * 1440) return status('Open 24 hours', 'open')
    const later = pacific(new Date(at.getTime() + 3600000))
    if (end <= later.minute + (later.date === date ? 0 : 1440)) return status('Closes soon, ' + clock(end), 'soon')
    const n = Math.floor(end / 1440)
    const day = n === 0 || (n === 1 && end % 1440 <= minute) ? '' : n === 1 ? ' tomorrow' : ' ' + names[weekday(shift(date, n))]
    return status('Open until ' + clock(end) + day, 'open')
  }
  if (!today) return status('Check hours', 'check')
  if (h.closed) return status('Temporarily closed', 'closed')
  for (let n = 0; n <= 7; n++) {
    const d = shift(date, n)
    const times = get(d)
    if (!times) break
    const next = times.find(pair => n > 0 || pair[0] > minute)
    if (!next) continue
    const usual = h.week[weekday(date)]?.length === 0
    if (!today.length && special(date) && !usual && n > 1 && d > h.notice!.end) break
    return status('Closed, opens ' + clock(next[0]) + (n === 0 ? '' : n === 1 ? ' tomorrow' : (n === 7 ? ' next ' : ' ') + names[weekday(d)]), 'closed')
  }
  return status(!today.length && special(date) ? 'Closed for ' + h.notice!.name : 'Closed', 'closed')
}
