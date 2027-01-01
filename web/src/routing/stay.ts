import { clockOf } from '../data/parking'
import type { Lot, Parking, ParkingSource } from './drive-types'

const STAY_MS = 2 * 60 * 60_000
const dayOf = (ms: number) => Math.floor(clockOf(ms) / 1440)
/** The end of the stay: the end of the class when that is ahead on the same day, else two hours. */
const leaveLot = (arrive: number, until?: number) => (until !== undefined && until > arrive && dayOf(until) === dayOf(arrive) ? until : arrive + STAY_MS)

export interface Rule {
  parking: Parking
  /** whether this person may leave the car there for the whole stay */
  allowed: boolean
}

const resident: Rule = { parking: { kind: 'permit', label: 'Resident parking' }, allowed: true }

/** Somebody's home, for a visitor. */
const visitor: Rule = { parking: { kind: 'unknown', label: 'We don’t know where visitors can park' }, allowed: false }

export function ruleAt(source: ParkingSource, lot: Lot, arrive: number, until: number | undefined, permit: string | null): Rule {
  if (lot.own !== undefined) return lot.own ? resident : visitor
  const parking = source.parkingAt(lot, new Date(arrive), new Date(leaveLot(arrive, until)), permit)
  return { parking, allowed: source.canPark(parking) }
}

/** The last thing to do on a drive. Only a lot that is known to fit is a place to park. */
export const arrivalText = (lot: Lot, { parking, allowed }: Rule) => (allowed ? `Park at ${lot.name}` : `Arrive at ${lot.name}. ${parking.label}`)
