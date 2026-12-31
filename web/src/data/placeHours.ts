import { read, through, places } from '../../public/data/hours.json'
import { hoursAt, isSnapshot, type Snapshot } from './hours'

const bundled = { read, through, places }
export const initialHours: Snapshot = isSnapshot(bundled) ? bundled : { read: '', through: '', places: {} }
export const placeHours = (id: string, now: Date) => hoursAt(initialHours, id, now)
