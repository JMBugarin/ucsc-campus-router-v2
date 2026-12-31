import { read, through, places } from '../../public/data/hours.json'
import { hoursAt, isSnapshot, type Snapshot } from './hours'

const bundled = { read, through, places }
export const initialHours: Snapshot = isSnapshot(bundled) ? bundled : { read: '', through: '', places: {} }
let current = initialHours
export function setHoursSnapshot(data: Snapshot) {
  current = data
}
export const placeHours = (id: string, now: Date) => hoursAt(current, id, now)

export function statusAt(placeId: string, arrival: Date, departure = new Date()) {
  const then = placeHours(placeId, arrival)
  if (then?.state !== 'closed' || arrival <= departure) return then
  const now = placeHours(placeId, departure)
  return now?.state === 'open' || now?.state === 'soon' ? { ...then, text: 'Closes before you arrive' } : then
}
