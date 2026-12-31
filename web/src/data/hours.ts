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

export function isSnapshot(value: unknown): value is Snapshot {
  const data = value as Snapshot
  return !!data && validDate(data.read) && validDate(data.through) && data.read <= data.through &&
    !!data.places && typeof data.places === 'object' && !Array.isArray(data.places) &&
    Object.keys(data.places).length > 0 && Object.values(data.places).every(h =>
      !!h && official(h.source) && typeof h.provider === 'string' && (!h.menu || official(h.menu)) &&
      (h.closed === undefined || typeof h.closed === 'boolean') && (!h.through || validDate(h.through)) &&
      Array.isArray(h.week) && h.week.length === 7 && h.week.every(day => day === null || periods(day)) &&
      !!h.exceptions && typeof h.exceptions === 'object' && !Array.isArray(h.exceptions) &&
      Object.entries(h.exceptions).every(([d, p]) => validDate(d) && (p === null || periods(p))) &&
      (h.notice == null || (validDate(h.notice.start) && validDate(h.notice.end) &&
        h.notice.start <= h.notice.end && typeof h.notice.name === 'string')))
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
const label = (p: Periods | null) => p === null ? 'Check hours' : p.length === 0 ? 'Closed' :
  p.map(([a, b]) => clock(a) + ' – ' + clock(b) + (b > 1440 ? ' next day' : '')).join(', ')

export function hoursAt(data: Snapshot, id: string, at: Date) {
  const h = data.places[id]
  if (!h || !Object.hasOwn(data.places, id)) return null
  const { date, minute } = pacific(at)
  const special = (d: string) => h.notice && d >= h.notice.start && d <= h.notice.end
  const get = (d: string) => {
    if (d < data.read && !h.exceptions[d] && d !== shift(date, -1)) return null
    if (d > data.through || (h.through && d > h.through)) return null
    if (h.closed) return []
    if (Object.hasOwn(h.exceptions, d)) return h.exceptions[d] ?? null
    return special(d) ? null : h.week[weekday(d)] ?? null
  }
  const today = get(date)
  const prior = shift(date, -1)
  const carry = Object.hasOwn(h.exceptions, date) || special(date) ? [] : (get(prior) ?? [])
    .filter(pair => pair[1] > 1440).map(([, end]): [number, number] => [0, end - 1440])
  const displayed = today && [...carry, ...today]
  const week = Array.from({ length: 7 }, (_, n) => {
    const d = shift(date, n)
    return { day: names[weekday(d)]!, hours: label(n === 0 ? displayed : get(d)) }
  })
  const read = new Date(data.read).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const status = (text: string, state: 'check' | 'closed' | 'open' | 'soon') => ({
    state, text, week, today: label(displayed), menu: h.menu, source: h.source, credit: `Hours from ${h.provider}, read ${read}`,
  })
  if (!today) return status('Check hours', 'check')
  if (h.closed) return status('Temporarily closed', 'closed')
  if (!today.length && special(date)) return status('Closed for ' + h.notice!.name, 'closed')
  for (const [a, b] of displayed ?? []) {
    if (minute >= a && minute < b) {
      const later = pacific(new Date(at.getTime() + 3600000))
      const soon = b <= later.minute + (later.date === date ? 0 : 1440)
      return soon ? status('Closes soon, ' + clock(b), 'soon') : status('Open until ' + clock(b), 'open')
    }
  }
  for (let n = 0; n <= 7; n++) {
    const d = shift(date, n)
    const times = get(d)
    if (!times) break
    const next = times.find(pair => n > 0 || pair[0] > minute)
    if (next) return status('Closed, opens ' + clock(next[0]) + (n === 0 ? '' : n === 1 ? ' tomorrow' : ' ' + names[weekday(d)]), 'closed')
  }
  return status('Closed', 'closed')
}
