// The rules of the campus parking lots, for the website and the phone app. A free lot is never stored, only worked out for a time.

/** The user's permit type, one of `PERMITS`. */
export type Permit = string | null
type Days = 'all' | 'weekdays'
/** Minutes of the campus day. 0 to 1440 every day is a lot that never opens to all. */
export interface Hours { days: Days; from: number; to: number }
/** AMP Park in a lot: the longest stay by the hour in minutes, the day price, and the flat price from 4:30 PM and on weekends. */
export interface Pay { hours: Hours; hourly?: number; daily?: true; flat?: true }
interface Price { hour: number; day: number; flat: number }
/** Holidays are known up to and with the day `holidaysTo`. */
export interface Rules { holidays: readonly string[]; holidaysTo: string; rates: { ucsc: Price; visitor: Price; fee: number } }
type SpaceKind = 'permit' | 'pay' | 'disabled' | 'medical' | 'motorcycle'
export interface Lot {
  id: string
  name: string
  lat: number
  lng: number
  entrance?: { lat: number; lng: number }
  permits: readonly string[]
  /** Permits that work here only from this minute of the day. */
  permitFrom?: Partial<Record<string, number>>
  hours: Hours
  pay?: Pay
  spaces: Partial<Record<SpaceKind, number>>
  /** How many spaces have a time limit: [minutes, spaces]. */
  short?: readonly (readonly [number, number])[]
  /** Nobody may park in these minutes of the day. */
  noParking?: readonly [number, number]
  status?: 'construction' | 'visitors' | 'unsure'
  rules: Rules
}
export interface ParkingFile extends Rules { source: string; url: string; read: string; lots: Omit<Lot, 'rules'>[] }

export interface Parking {
  kind: 'free' | 'pay' | 'permit' | 'closed' | 'unknown'
  label: string
  detail?: string
  until?: Date
  /** Dollars for the stay, at the price for UCSC people. */
  cost?: number
  /** The user's own permit covers the stay. */
  permitted?: true
}

export const lotsOf = ({ holidays, holidaysTo, rates, lots }: ParkingFile): Lot[] =>
  lots.map((lot) => ({ ...lot, rules: { holidays, holidaysTo, rates } }))

export const PERMITS: readonly { value: Permit; label: string }[] = [
  { value: null, label: 'None' },
  { value: 'A', label: 'A' },
  { value: 'R', label: 'R (remote)' },
  { value: 'N', label: 'N (night)' },
  { value: 'NC', label: 'NC (night commuter)' },
  { value: 'C111A', label: 'C, lot 111A' },
  { value: 'C119', label: 'C, lot 119' },
  { value: 'C150B', label: 'C, lot 150B' },
  { value: 'C152-155', label: 'C, lots 152–155' },
  { value: 'C156', label: 'C, lot 156' },
  { value: 'C158-159', label: 'C, lots 158–159' },
  { value: 'C162', label: 'C, lot 162' },
  { value: 'C205', label: 'C, lot 205' },
  { value: 'C206', label: 'C, lot 206' },
  { value: 'C301', label: 'C, lot 301' },
  { value: 'MC', label: 'Motorcycle' },
  { value: 'RMC', label: 'Remote motorcycle' },
  { value: 'Medical', label: 'Medical' },
  { value: 'FSH', label: 'Family housing' },
  { value: 'GRAD', label: 'Graduate housing' },
]

const MINUTE = 60_000
const DAY = 1440
const HOUR = 3_600_000
/** When the flat price starts on a weekday. */
const EVENING = 16.5 * 60
/** The hour from which a permit works, wherever it does. */
const NIGHT_PERMITS: Partial<Record<string, number>> = { N: 15.5 * 60, NC: EVENING }
const LONGEST_STAY = 7 * DAY
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The [nth] Sunday of a month (0 for January) at [hour] UTC. */
const sunday = (year: number, month: number, nth: number, hour: number) =>
  Date.UTC(year, month, 1 + ((7 - new Date(Date.UTC(year, month, 1)).getUTCDay()) % 7) + 7 * (nth - 1), hour)
// Worked out here, because the phone's engine may not know the time zone.
function campusOffset(ms: number): number {
  const year = new Date(ms).getUTCFullYear()
  return ms >= sunday(year, 2, 2, 10) && ms < sunday(year, 10, 1, 9) ? -7 * HOUR : -8 * HOUR
}
/** Minutes on the campus clock since 1970. */
export const clockOf = (ms: number) => (ms + campusOffset(ms)) / MINUTE
function instantOf(clock: number): Date {
  const standard = clock * MINUTE + 8 * HOUR
  return new Date(campusOffset(standard - HOUR) === -7 * HOUR ? standard - HOUR : standard)
}
const dayOf = (clock: number) => Math.floor(clock / DAY)
const weekday = (day: number) => (day + 4) % 7
const isWeekend = (day: number) => weekday(day) % 6 === 0
const isoOf = (day: number) => new Date(day * DAY * MINUTE).toISOString().slice(0, 10)

const always = (h: Hours) => h.days === 'all' && h.from === 0 && h.to === DAY
/** A part of one campus day, in its minutes. */
interface Block { day: number; from: number; to: number }

/** The parts of the time from [start] to [end] in which [hours] count. */
function blocksIn(hours: Hours, rules: Rules, start: number, end: number): Block[] {
  const found: Block[] = []
  for (let day = dayOf(start); day * DAY < end; day++) {
    if (hours.days === 'weekdays' && isWeekend(day)) continue
    if (!always(hours) && rules.holidays.includes(isoOf(day))) continue
    const from = Math.max(hours.from, start - day * DAY)
    const to = Math.min(hours.to, end - day * DAY)
    if (from < to) found.push({ day, from, to })
  }
  return found
}

function clockText(minutes: number): string {
  const m = Math.round(minutes) % DAY
  const hour = Math.floor(m / 60)
  const rest = m % 60
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`
}
/** `8:30 PM`, `Mon 7 AM` or `Jan 4, 7 AM`, as seen from [start]. */
function whenText(clock: number, start: number): string {
  const days = dayOf(clock) - dayOf(start)
  const time = clockText(clock % DAY)
  if (days === 0) return time
  if (days === 1 && clock % DAY === 0) return 'midnight'
  if (days < 7) return `${WEEK[weekday(dayOf(clock))]} ${time}`
  const date = new Date(clock * MINUTE)
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${time}`
}
const lengthText = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`)
const dollars = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`)

/** Everybody can use a lot with such permits once its hours are over. Other lots have only reserved, medical and disabled spaces. */
const isOpen = (lot: Lot) => lot.permits.some((p) => /^(A|N|NC|R|C.*)$/.test(p))
const longNames: Partial<Record<string, string>> = { FSH: 'Family Student Housing', GRAD: 'Graduate housing', MC: 'Motorcycle', RMC: 'Remote motorcycle' }
const permitName = (code: string) => longNames[code] ?? code.replace(/^C(?=\d)/, 'C ')

/** From which minute of the day [permit] works in a lot, or null when it never does. */
function permitStart(lot: Lot, permit: string): number | null {
  const accepted = lot.permits.find((p) => p === permit || (p === 'C' && /^C\d/.test(permit)) || (p === 'A' && permit === 'Medical'))
  return accepted === undefined ? null : Math.max(NIGHT_PERMITS[permit] ?? 0, lot.permitFrom?.[accepted] ?? 0)
}

/** The real minutes of a block of the stay, also on a day when the clocks change. */
function minutesOf({ day, from, to }: Block, arrive: Date, leave: Date): number {
  const start = Math.max(arrive.getTime(), instantOf(day * DAY + from).getTime())
  const end = day * DAY + to >= clockOf(leave.getTime()) ? leave.getTime() : instantOf(day * DAY + to).getTime()
  return Math.max(1 / MINUTE, (end - start) / MINUTE)
}

/** What AMP Park costs for [blocks], or null when its time limit or its hours do not allow the stay. */
function priceOf(pay: Pay, price: Price, fee: number, blocks: readonly Block[], arrive: Date, leave: Date): number | null {
  const { hours, hourly = 0, daily = false, flat = false } = pay
  // Midnight does not start a new stay.
  if (always(hours) && !daily && blocks.reduce((sum, b) => sum + minutesOf(b, arrive, leave), 0) > hourly) return null
  let total = 0
  for (const { day, from, to } of blocks) {
    if (from < hours.from || to > hours.to || (hours.days === 'weekdays' && isWeekend(day))) return null
    const evening = flat ? (isWeekend(day) ? 0 : EVENING) : DAY
    const minutes = from < evening ? minutesOf({ day, from, to: Math.min(to, evening) }, arrive, leave) : 0
    let cost = to > evening ? price.flat + fee : 0
    if (minutes > hourly) cost = Infinity
    else if (minutes > 0) cost += (Math.ceil(minutes / 30) / 2) * price.hour + fee
    if (daily) cost = Math.min(cost, price.day + fee)
    if (cost === Infinity) return null
    total += cost
  }
  return Math.ceil(total * 100 - 1e-6) / 100
}

const isRider = (permit: Permit) => permit === 'MC' || permit === 'RMC'
/** Permits for one space, that of the user's apartment. */
const isAssigned = (permit: Permit) => permit === 'FSH' || permit === 'GRAD'

/** What parking in the lot takes from [arrive] to [leave]. The same time twice asks about that moment. */
export function parkingAt(lot: Lot, arrive: Date, leave: Date, permit: Permit): Parking {
  const parking = byTheRules(lot, arrive, leave, permit)
  if (parking.permitted || (parking.kind !== 'pay' && parking.kind !== 'permit') || always(lot.hours)) return parking
  const last = isoOf(dayOf(clockOf(Math.max(arrive.getTime(), leave.getTime()))))
  return last > lot.rules.holidaysTo ? { ...parking, detail: `${parking.detail} Holidays then are not known yet.` } : parking
}

function byTheRules(lot: Lot, arrive: Date, leave: Date, permit: Permit): Parking {
  const unknown = (detail: string): Parking => ({ kind: 'unknown', label: 'Check the sign', detail })
  const start = clockOf(arrive.getTime())
  const now = leave <= arrive
  // At least a moment, also where the clocks go back.
  const end = Math.max(start + 1 / MINUTE, clockOf(leave.getTime()))
  if (!Number.isFinite(start) || !Number.isFinite(end)) return unknown('The time is not known.')

  if (lot.status === 'construction') return { kind: 'closed', label: 'Under construction', detail: 'Check the sign before you park here.' }
  if (lot.status === 'visitors') return { kind: 'closed', label: 'Coastal visitors only', detail: 'No UCSC parking.' }
  if (lot.status === 'unsure') return unknown('UCSC lists this lot as partly closed or without open spaces.')
  if (end - start > LONGEST_STAY) return unknown('The stay is longer than a week.')

  const night: Hours | null = lot.noParking ? { days: 'all', from: lot.noParking[0], to: lot.noParking[1] } : null
  const allDays: Rules = { ...lot.rules, holidays: [] }
  if (night && blocksIn(night, allDays, start, end).length > 0)
    return { kind: 'closed', label: 'No parking at night', detail: `Nobody may park here from ${clockText(night.from)} to ${clockText(night.to)}.` }

  const { rules } = lot
  const rider = isRider(permit)
  // Regulation 27: motorcycles use motorcycle and paid spaces only.
  const pay = rider && !lot.spaces.pay ? undefined : lot.pay
  const open = rider ? Boolean(lot.spaces.motorcycle) && (isOpen(lot) || lot.permits.includes(permit!)) : isOpen(lot)
  if (rider && !lot.spaces.motorcycle && !pay)
    return { kind: 'permit', label: 'No motorcycle spaces', detail: 'Motorcycles need a motorcycle or paid space.' }

  const enforced = blocksIn(lot.hours, rules, start, end)
  const works = (code: string) => {
    if (isRider(code) && !lot.spaces.motorcycle) return false
    const from = permitStart(lot, code)
    return from !== null && enforced.every((b) => b.from >= from)
  }
  const permitted = permit !== null && enforced.length > 0 && !isAssigned(permit) && works(permit)
  // Nobody says if the paid spaces of a lot that never opens to all are free on a holiday.
  const holidayRules = open || isOpen(lot) ? rules : allDays
  if (pay && holidayRules === allDays && !permitted && !always(lot.hours) &&
    blocksIn(lot.hours, allDays, start, end).some((b) => rules.holidays.includes(isoOf(b.day))))
    return unknown('The rules for paid spaces on a holiday are not known.')
  if (enforced.length === 0) {
    if (!open && !pay) return unknown('Reserved, medical and disabled spaces only.')
    const next = [blocksIn(lot.hours, holidayRules, end, end + 21 * DAY)[0], night ? blocksIn(night, allDays, end, end + 2 * DAY)[0] : undefined]
      .flatMap((b) => (b ? [b.day * DAY + b.from] : []))
    const label = now ? 'Free now' : 'Free'
    const only = !open ? 'Paid spaces only' : !rider ? null : pay && isOpen(lot) ? 'Motorcycle and paid spaces only' : 'Motorcycle spaces only'
    if (next.length === 0) return { kind: 'free', label, ...(only && { detail: `${only}.` }) }
    const until = Math.min(...next)
    return { kind: 'free', label, detail: `${only ? `${only}, until` : 'Until'} ${whenText(until, start)}.`, until: instantOf(until) }
  }

  const first = enforced[0]!
  // What a moment ends in, for a lot that opens to all after its hours.
  const closes = now && !always(lot.hours) && (open || pay) ? blocksIn(lot.hours, rules, start, (first.day + 1) * DAY)[0] : undefined
  const free = closes ? closes.day * DAY + closes.to : null
  const until = free === null ? {} : { until: instantOf(free) }
  const after = free === null ? '' : ` Free after ${whenText(free, start)}.`

  if (permitted)
    return { kind: 'permit', label: 'Your permit works here', detail: `${permitName(permit)} permit${rider ? ', motorcycle spaces only' : ''}.${after}`, permitted: true, ...until }

  const assigned = isAssigned(permit) && lot.permits.includes(permit!)
  const cost = pay ? priceOf(pay, rules.rates.ucsc, rules.rates.fee, enforced, arrive, leave) : null
  if (pay && cost !== null) {
    const { ucsc, visitor, fee } = rules.rates
    const own = assigned ? ' Or use the space of your apartment.' : ''
    if (!now)
      return { kind: 'pay', label: 'Pay with AMP Park', detail: `About ${dollars(cost)}, visitors ${dollars(priceOf(pay, visitor, fee, enforced, arrive, leave)!)}.${own}`, cost }
    const flat = pay.flat && (isWeekend(first.day) || first.from >= EVENING)
    const ways = flat
      ? [`${dollars(ucsc.flat)} flat (visitors ${dollars(visitor.flat)})`]
      : [
          ...(pay.hourly ? [`${dollars(ucsc.hour)} an hour (visitors ${dollars(visitor.hour)}), ${lengthText(pay.hourly)} at most`] : []),
          ...(pay.daily ? [`${dollars(ucsc.day)} a day (visitors ${dollars(visitor.day)})`] : []),
        ]
    return { kind: 'pay', label: 'Pay with AMP Park', detail: `${ways.join(', or ')}, plus ${dollars(fee)} per payment.${own}${after}`, ...until }
  }

  if (assigned) return { kind: 'permit', label: 'Assigned space only', detail: 'Your permit is for the space of your apartment.' }

  const from = permit === null || (rider && !lot.spaces.motorcycle) ? null : permitStart(lot, permit)
  const others = lot.permits.filter((p) => !/^(MC|RMC|Medical)$/.test(p) && works(p)).map(permitName)
  const who =
    permit !== null && from !== null ? `${permitName(permit)} permits work here from ${clockText(from)}.`
    : others.length > 0 ? `Permits: ${others.join(', ')}.`
    : open ? 'No permit covers the whole stay.'
    : 'Reserved, medical and disabled spaces only.'
  const early = pay && first.from < pay.hours.from && (pay.hours.days === 'all' || !isWeekend(first.day))
  const paid =
    early ? ` AMP Park from ${clockText(pay.hours.from)}.`
    : pay?.hourly && !now ? ` Paid spaces allow ${lengthText(pay.hourly)} at most.`
    : pay?.flat && !isWeekend(first.day) && first.from < EVENING ? ` AMP Park from ${clockText(EVENING)}.`
    : ''
  return { kind: 'permit', label: 'Permit needed', detail: who + paid + after, ...until }
}

/** Whether this person may park there. */
export const canPark = (p: Parking): boolean => p.kind === 'free' || p.kind === 'pay' || p.permitted === true

const spaceNames: Record<SpaceKind, string> = { permit: 'permit', pay: 'paid', disabled: 'disabled', medical: 'medical', motorcycle: 'motorcycle' }

/** What stands on the sign of a lot, at any time. */
export function lotFacts(lot: Lot): [label: string, value: string][] {
  const permits = lot.permits.map((code) => {
    const from = permitStart(lot, code)
    return from ? `${permitName(code)} (from ${clockText(from)})` : permitName(code)
  })
  const { days, from, to } = lot.hours
  const spaces = (Object.keys(spaceNames) as SpaceKind[]).flatMap((k) => (lot.spaces[k] ? [`${lot.spaces[k]} ${spaceNames[k]}`] : []))
  const facts: [string, string][] = [
    ['Permits', permits.join(', ')],
    ['Enforced', always(lot.hours) ? 'All day, every day' : `${days === 'all' ? 'Every day' : 'Mon–Fri'}, ${clockText(from)}–${clockText(to)}, not on holidays`],
    ['Spaces', spaces.join(', ')],
    ['Short stay', (lot.short ?? []).map(([minutes, n]) => `${n} for ${lengthText(minutes)}`).join(', ')],
  ]
  return facts.filter(([, value]) => value !== '')
}

/** `Dec 30, 2026`: the day the rules were read. */
export function readText({ read }: Pick<ParkingFile, 'read'>): string {
  const [year, month, day] = read.split('-').map(Number)
  return `${MONTHS[month! - 1]} ${day}, ${year}`
}

/** Where to get AMP Park. A phone that has the app offers to open it there. */
export const AMP_PARK = {
  ios: 'https://apps.apple.com/app/id6836508709',
  android: 'https://play.google.com/store/apps/details?id=com.aimsmobilepay.prod',
}
