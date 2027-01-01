import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canPark, lotFacts, lotsOf, parkingAt, PERMITS, readText, type Lot, type ParkingFile, type Permit } from '../src/data/parking'

const file = JSON.parse(readFileSync('public/data/parking.json', 'utf8')) as ParkingFile
const lots = new Map(lotsOf(file).map((l) => [l.id, l]))
const lot = (n: string) => lots.get(`lot-${n}`)!
/** `2027-01-20 16:59` on the campus clock, in winter unless the offset says otherwise. Jan 20 is a Wednesday. */
const at = (text: string, offset = '-08:00') => new Date(`${text.replace(' ', 'T')}${offset}`)
const now = (n: string, text: string, permit: Permit = null) => parkingAt(lot(n), at(text), at(text), permit)
const stay = (n: string, from: string, to: string, permit: Permit = null) => parkingAt(lot(n), at(from), at(to), permit)

describe('a lot at a moment', () => {
  it('is paid until the exact end of its hours, and free from then to the exact start', () => {
    expect(now('104', '2027-01-20 16:59')).toMatchObject({ kind: 'pay', until: at('2027-01-20 17:00') })
    expect(now('104', '2027-01-20 16:59:59').kind).toBe('pay')
    expect(now('104', '2027-01-20 17:00')).toEqual({ kind: 'free', label: 'Free until Thu 7 AM', until: at('2027-01-21 07:00') })
    expect(now('104', '2027-01-21 06:59:59')).toMatchObject({ kind: 'free', label: 'Free until 7 AM' })
    expect(now('104', '2027-01-21 07:00').kind).toBe('pay')
  })

  it('names the price, the limit and when it is free', () => {
    expect(now('104', '2027-01-20 10:00')).toEqual({
      kind: 'pay', label: 'Pay with AMP Park', until: at('2027-01-20 17:00'),
      detail: '$2.75 an hour (visitors $5.50), 2 hours at most, or $11 a day (visitors $22), plus $0.25 per payment. Free after 5 PM.',
    })
    expect(now('126', '2027-01-20 16:30').detail).toBe('$5.50 flat (visitors $11), plus $0.25 per payment. Free after 8:30 PM.')
    expect(now('126', '2027-01-20 16:29').detail).toContain('$2.75 an hour')
  })

  it('names the permits that work then', () => {
    expect(now('114', '2027-01-20 12:00')).toMatchObject({ kind: 'permit', label: 'Permit needed', detail: 'Permits: A. Free after 8:30 PM.' })
    expect(now('114', '2027-01-20 15:30').detail).toBe('Permits: A, N. Free after 8:30 PM.')
    expect(now('112', '2027-01-20 12:00').detail).toBe('Permits: A. AMP Park from 4:30 PM. Free after 8:30 PM.')
    expect(now('129', '2027-01-20 12:00')).toEqual({ kind: 'permit', label: 'Permit needed', detail: 'Permits: Family Student Housing.' })
    expect(now('141', '2027-01-20 23:00').detail).toBe('Reserved, medical and disabled spaces only.')
  })

  it('is free on a weekend only where the hours say so', () => {
    expect(now('104', '2027-01-23 12:00')).toMatchObject({ kind: 'free', label: 'Free until Mon 7 AM' })
    expect(now('126', '2027-01-23 12:00')).toMatchObject({ kind: 'pay', detail: '$5.50 flat (visitors $11), plus $0.25 per payment. Free after 8:30 PM.' })
    expect(now('110', '2027-01-24 12:00').kind).toBe('permit')
    expect(now('166', '2027-01-24 03:00').kind).toBe('permit')
  })

  it('is free on a holiday, but not where a permit is always needed', () => {
    expect(now('104', '2027-01-18 12:00')).toMatchObject({ kind: 'free', label: 'Free until Tue 7 AM' })
    expect(now('126', '2027-01-18 12:00').kind).toBe('free')
    expect(now('166', '2027-01-18 12:00').kind).toBe('permit')
    expect(now('104', '2026-12-30 12:00')).toMatchObject({ kind: 'free', label: 'Free until Mon 7 AM' })
    expect(now('104', '2026-12-24 12:00').label).toBe('Free until Jan 4, 7 AM')
  })

  it('says to check the sign where the rules are not known', () => {
    for (const p of [now('143', '2027-01-20 23:00'), now('106', '2027-01-20 23:00'), now('120a', '2027-01-18 12:00'), parkingAt(lot('104'), new Date(NaN), new Date(NaN), 'A')]) {
      expect(p).toMatchObject({ kind: 'unknown', label: 'Check the sign' })
      expect(canPark(p)).toBe(false)
    }
    expect(now('120a', '2027-01-23 12:00')).toMatchObject({ kind: 'free', label: 'Free until Mon 7 AM', detail: 'In the paid spaces only.' })
  })

  it('is closed at night, for visitors and for construction', () => {
    expect(now('203', '2027-01-20 03:00', 'A')).toMatchObject({ kind: 'closed', detail: 'Nobody may park here from 12 AM to 6 AM.' })
    expect(now('203', '2027-01-20 20:00')).toMatchObject({ kind: 'free', label: 'Free until midnight' })
    expect(now('207', '2027-01-23 12:00').kind).toBe('closed')
    expect(now('302', '2027-01-23 12:00', 'A').kind).toBe('closed')
  })
})

describe('a stay', () => {
  it('that crosses from free to paid is not free', () => {
    expect(stay('104', '2027-01-20 06:00', '2027-01-20 07:00')).toMatchObject({ kind: 'free', label: 'Free until 7 AM' })
    expect(stay('104', '2027-01-20 06:00', '2027-01-20 08:00')).toMatchObject({ kind: 'pay', cost: 3 })
    expect(stay('115', '2027-01-20 06:00', '2027-01-20 07:01').kind).toBe('permit')
    expect(stay('104', '2027-01-20 16:00', '2027-01-20 20:00')).toMatchObject({ kind: 'pay', cost: 3 })
    expect(stay('104', '2027-01-22 18:00', '2027-01-25 07:00').kind).toBe('free')
    expect(stay('104', '2027-01-22 18:00', '2027-01-25 07:01').kind).toBe('pay')
  })

  it('costs by half hours, and by the day when that is less or longer than the limit', () => {
    expect(stay('104', '2027-01-20 10:00', '2027-01-20 11:10').cost).toBe(4.38)
    expect(stay('104', '2027-01-20 10:00', '2027-01-20 12:00')).toMatchObject({ cost: 5.75, detail: 'About $5.75, visitors $11.25.' })
    expect(stay('104', '2027-01-20 08:00', '2027-01-20 16:00').cost).toBe(11.25)
    expect(stay('104', '2027-01-20 08:00', '2027-01-21 16:00').cost).toBe(22.5)
  })

  it('pays the flat price in the evening and on a weekend', () => {
    expect(stay('126', '2027-01-20 17:00', '2027-01-20 22:00').cost).toBe(5.75)
    expect(stay('126', '2027-01-20 15:30', '2027-01-20 19:00').cost).toBe(8.75)
    expect(stay('126', '2027-01-23 09:00', '2027-01-23 19:00').cost).toBe(5.75)
    expect(stay('112', '2027-01-20 16:00', '2027-01-20 18:00').kind).toBe('permit')
  })

  it('longer than the paid spaces allow needs a permit', () => {
    expect(stay('146', '2027-01-20 09:00', '2027-01-20 11:00').kind).toBe('pay')
    expect(stay('146', '2027-01-20 09:00', '2027-01-20 11:01')).toMatchObject({ kind: 'permit', detail: 'Permits: A. Paid spaces allow 2 hours at most.' })
    expect(stay('121', '2027-01-20 23:00', '2027-01-21 01:00').cost).toBe(6)
    expect(stay('121', '2027-01-20 22:30', '2027-01-21 01:00').kind).toBe('permit')
    expect(stay('134', '2027-01-20 16:00', '2027-01-20 18:00').kind).toBe('permit')
    expect(stay('104', '2027-01-20 10:00', '2027-01-28 10:01').kind).toBe('unknown')
  })

  it('touching the hours nobody may park in is not allowed', () => {
    expect(stay('203', '2027-01-20 18:00', '2027-01-21 00:00').kind).toBe('free')
    expect(stay('203', '2027-01-20 18:00', '2027-01-21 00:01').kind).toBe('closed')
  })
})

describe('a permit', () => {
  it('works in its lots only', () => {
    const p = now('114', '2027-01-20 12:00', 'A')
    expect(p).toMatchObject({ kind: 'permit', label: 'Your permit works here', detail: 'A permit. Free after 8:30 PM.', permitted: true })
    expect(canPark(p)).toBe(true)
    const no = now('114', '2027-01-20 12:00', 'R')
    expect([no.label, canPark(no)]).toEqual(['Permit needed', false])
    expect(now('104', '2027-01-20 12:00', 'R').permitted).toBe(true)
    expect(now('104', '2027-01-20 12:00', 'C119').permitted).toBe(true)
    expect(now('162', '2027-01-20 12:00', 'C119').permitted).toBeUndefined()
    expect(now('114', '2027-01-20 12:00', 'Medical').permitted).toBe(true)
  })

  it('for the night starts at its hour, and must cover the whole stay', () => {
    expect(now('114', '2027-01-20 15:29', 'N')).toMatchObject({ label: 'Permit needed', detail: 'N permits work here from 3:30 PM. Free after 8:30 PM.' })
    expect(now('114', '2027-01-20 15:30', 'N').permitted).toBe(true)
    expect(now('114', '2027-01-20 16:29', 'NC').permitted).toBeUndefined()
    expect(now('114', '2027-01-20 16:30', 'NC').permitted).toBe(true)
    expect(now('101', '2027-01-20 16:59', 'R').kind).toBe('pay')
    expect(now('101', '2027-01-20 17:00', 'R').permitted).toBe(true)
    expect(stay('114', '2027-01-20 15:00', '2027-01-20 18:00', 'N').permitted).toBeUndefined()
    expect(stay('114', '2027-01-20 16:00', '2027-01-20 22:00', 'N').permitted).toBe(true)
  })

  it('of each type works somewhere, and an unknown one nowhere', () => {
    for (const { value } of PERMITS.slice(1).filter((p) => p.value !== 'FSH' && p.value !== 'GRAD')) expect([...lots.values()].some((l) => parkingAt(l, at('2027-01-20 16:45'), at('2027-01-20 16:45'), value).permitted), value!).toBe(true)
    expect([...lots.values()].some((l) => now(l.id.slice(4), '2027-01-20 12:00', 'X').permitted)).toBe(false)
  })

  it('of each type in the data can be chosen', () => {
    const known = new Set(PERMITS.map((p) => p.value))
    for (const l of lots.values()) for (const p of l.permits) expect(p === 'C' || known.has(p), p).toBe(true)
  })
})

describe('a permit for the own apartment', () => {
  it('gives one space, not the lot', () => {
    for (const n of ['129', '130', '131', '132', '133', '136']) {
      const p = now(n, '2027-01-20 12:00', 'FSH')
      expect([p.label, p.permitted, canPark(p)]).toEqual(['Assigned space only', undefined, false])
    }
    expect(now('157', '2027-01-20 12:00', 'GRAD').label).toBe('Assigned space only')
  })
  it('leaves the paid spaces of the lot', () => {
    expect(now('134', '2027-01-20 12:00', 'FSH')).toMatchObject({ kind: 'pay', detail: '$2.75 an hour (visitors $5.50), 2 hours at most, plus $0.25 per payment. Or use the space of your apartment.' })
    expect(now('134', '2027-01-20 18:00', 'FSH').label).toBe('Assigned space only')
    expect(now('115', '2027-01-20 12:00', 'FSH').label).toBe('Permit needed')
  })
})

describe('a motorcycle', () => {
  it('has no place in a lot with ordinary spaces only, at any time', () => {
    for (const time of ['2027-01-20 10:00', '2027-01-20 21:00', '2027-01-23 12:00']) {
      const p = now('110', time, 'MC')
      expect([p.label, canPark(p)]).toEqual(['No motorcycle spaces', false])
    }
  })
  it('pays where the lot has paid spaces but no motorcycle spaces', () => {
    expect(now('160', '2027-01-20 10:00', 'MC').kind).toBe('pay')
    expect(now('160', '2027-01-20 21:00', 'MC')).toMatchObject({ kind: 'free', label: 'Free until Thu 7 AM', detail: 'In the paid spaces only.' })
  })
  it('uses its own spaces with its permit, and after the hours', () => {
    expect(now('114', '2027-01-20 10:00', 'MC')).toMatchObject({ permitted: true, detail: 'Motorcycle permit, motorcycle spaces only. Free after 8:30 PM.' })
    expect(now('114', '2027-01-20 21:00', 'MC')).toMatchObject({ label: 'Free until Thu 7 AM', detail: 'In the motorcycle spaces only.' })
    expect(now('104', '2027-01-20 21:00', 'RMC')).toMatchObject({ label: 'Free until Thu 7 AM', detail: 'In the motorcycle and paid spaces only.' })
    expect(now('114', '2027-01-20 10:00', 'RMC')).toMatchObject({ label: 'Permit needed' })
    expect(now('112', '2027-01-20 17:00', 'RMC').kind).toBe('permit')
    expect(now('106', '2027-01-20 21:00', 'MC').kind).toBe('free')
    expect(now('106', '2027-01-20 21:00', 'RMC').kind).toBe('unknown')
  })
})

describe('what the sources do not say', () => {
  it('is no paid time before the hours of AMP Park', () => {
    expect(now('103a', '2027-01-20 07:44').kind).toBe('free')
    expect(now('103a', '2027-01-20 07:45')).toMatchObject({ kind: 'permit', detail: 'Permits: A. AMP Park from 8 AM. Free after 8:30 PM.' })
    expect(now('103a', '2027-01-20 08:00').kind).toBe('pay')
    expect(stay('103a', '2027-01-20 07:45', '2027-01-20 09:00').kind).toBe('permit')
  })
  it('is no permission on a holiday inside a stay', () => {
    expect(now('120a', '2027-01-15 21:00')).toMatchObject({ kind: 'free', until: at('2027-01-18 07:00') })
    expect(stay('120a', '2027-01-18 12:00', '2027-01-19 07:30').kind).toBe('unknown')
    expect(stay('120a', '2027-01-15 21:00', '2027-01-18 07:00').kind).toBe('free')
    expect(now('121', '2027-01-18 12:00').kind).toBe('pay')
  })
  it('is told after the last known holiday', () => {
    expect(now('104', '2027-09-06 12:00').kind).toBe('free')
    expect(parkingAt(lot('104'), at('2027-11-11 12:00'), at('2027-11-11 12:00'), null).detail).toContain('Holidays then are not known yet.')
    expect(parkingAt(lot('104'), at('2027-11-11 12:00'), at('2027-11-11 12:00'), 'A').permitted).toBe(true)
    expect(now('121', '2027-11-11 12:00').detail).not.toContain('Holidays')
  })
})

describe('the clock', () => {
  it('counts real hours when it changes', () => {
    expect(parkingAt(lot('121'), at('2027-11-07 00:30', '-07:00'), at('2027-11-07 02:00'), null).kind).toBe('permit')
    expect(parkingAt(lot('121'), at('2027-11-07 01:50', '-07:00'), at('2027-11-07 01:10'), null).cost).toBe(1.63)
    expect(parkingAt(lot('121'), at('2027-03-14 01:00'), at('2027-03-14 04:00', '-07:00'), null).cost).toBe(5.75)
  })


  it('is the one of the campus in winter and in summer', () => {
    expect(parkingAt(lot('104'), at('2027-04-07 16:59', '-07:00'), at('2027-04-07 16:59', '-07:00'), null).kind).toBe('pay')
    expect(parkingAt(lot('104'), at('2027-04-07 17:00', '-07:00'), at('2027-04-07 17:00', '-07:00'), null)).toMatchObject({ kind: 'free', until: at('2027-04-08 07:00', '-07:00') })
  })

  it('follows the change to and from summer time', () => {
    const daily = lot('126')
    const spring = [at('2027-03-13 22:00'), at('2027-03-14 07:00', '-07:00')] as const
    expect(parkingAt(daily, ...spring, null).kind).toBe('free')
    expect(parkingAt(daily, spring[0], at('2027-03-14 07:01', '-07:00'), null).kind).toBe('pay')
    expect(parkingAt(daily, spring[0], spring[0], null).until).toEqual(spring[1])
    const fall = [at('2027-11-06 22:00', '-07:00'), at('2027-11-07 07:00')] as const
    expect(parkingAt(daily, ...fall, null).kind).toBe('free')
    expect(parkingAt(daily, fall[0], fall[0], null).until).toEqual(fall[1])
    expect(parkingAt(lot('166'), at('2027-11-07 01:50', '-07:00'), at('2027-11-07 01:10'), null).kind).toBe('permit')
  })
})

it('no lot is free on a weekday in the daytime', () => {
  for (const l of lots.values()) expect(now(l.id.slice(4), '2027-01-20 11:00').kind, l.id).not.toBe('free')
})

it('a lot without rules for a while is free without an end', () => {
  const quiet: Lot = { ...lot('115'), rules: { ...file, holidays: Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)) } }
  expect(parkingAt(quiet, at('2027-01-05 12:00'), at('2027-01-05 12:00'), null)).toEqual({ kind: 'free', label: 'Free now' })
})

it('tells when the rules were read', () => expect(readText({ read: '2026-12-30' })).toBe('Dec 30, 2026'))

it('tells what the sign says', () => {
  expect(lotFacts(lot('101'))).toEqual([
    ['Permits', 'A, N (from 3:30 PM), NC (from 4:30 PM), Motorcycle, Medical, R (from 5 PM)'],
    ['Enforced', 'Mon–Fri, 7 AM–8:30 PM, not on holidays'],
    ['Spaces', '122 permit, 43 paid, 3 disabled, 3 medical, 8 motorcycle'],
    ['Short stay', '1 for 20 minutes'],
  ])
  expect(lotFacts(lot('130'))).toEqual([['Permits', 'Family Student Housing'], ['Enforced', 'All day, every day']])
})
