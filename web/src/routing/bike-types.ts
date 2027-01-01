import type { Route, StopPoint } from './itinerary'

export interface Rack {
  id: string
  lat: number
  lon: number
  spaces?: number
  covered?: true
}

/** A ride to the rack nearest the door, and the walk from there. Without a rack near the door, the ride goes to the door. */
export interface BikeRoute extends Route {
  rack?: Rack
  metres: number
  /** the walk from the rack */
  walkSeconds: number
}

export type BikePlanner = (from: StopPoint, to: StopPoint, at: number) => Generator<undefined, BikeRoute | null>
