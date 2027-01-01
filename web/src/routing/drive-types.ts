import type { GraphFile } from '../data/types'
import type { Point, Route, Step, StopPoint } from './itinerary'

export interface RoadIndex {
  source: string
  date: string
  /** west, south, east, north */
  area: number[]
  nodes: number
  segments: number
  tiles: { id: string; box: number[] }[]
  /** of each file, so that the phone knows an old copy */
  md5?: Record<string, string>
  /** of each file: bytes, first junction, junctions, first segment, segments */
  files?: Record<string, number[]>
  /** when timed turn bans apply: a bit for each day from Monday, and minutes of that day */
  hours?: [days: number, from: number, to: number][][]
}

/** The share of the free speed that traffic leaves on a road at a time; 1 is a free road. `ref` is a number such as "CA 17". */
export type SpeedFactor = (road: { ref?: string; lat: number; lng: number; bearing: number }, at: Date) => number

export type TurnKind =
  | 'start' | 'left' | 'right' | 'slight-left' | 'slight-right' | 'sharp-left' | 'sharp-right'
  | 'u-turn' | 'keep-left' | 'keep-right' | 'exit' | 'ramp' | 'roundabout' | 'arrive'

/** What the driver does at the start of a stretch, and the stretch to the next thing to do. */
export interface DriveStep {
  turn: TurnKind
  /** "Turn left onto Bay Street" */
  text: string
  road: string
  metres: number
  seconds: number
  line: Point[]
}

export interface Lot {
  id: string
  name: string
  lat: number
  lng: number
  entrance?: { lat: number; lng: number }
  /** a home off campus, not a lot: whether this person lives there */
  own?: boolean
}
export interface Parking {
  kind: 'free' | 'pay' | 'permit' | 'closed' | 'unknown'
  label: string
  detail?: string
  until?: Date
  cost?: number
}
/** Where a car can be left. The rules come from the parking data; nothing here knows them. */
export interface ParkingSource {
  lots(): readonly Lot[]
  parkingAt(lot: Lot, arrive: Date, leave: Date, permit: string | null): Parking
  canPark(parking: Parking): boolean
}

/** Drive, park and walk through one lot. */
export interface DriveRoute extends Route {
  lot: Lot
  parking: Parking
  /** whether this person may leave the car there */
  allowed: boolean
  drive: DriveStep[]
  /** the walk from the lot, or none for a drive to the lot itself; `steps` has it after the drive */
  walk: Step[]
  walkSeconds: number
  /** when the car reaches the lot */
  parked: number
  metres: number
}

export type DrivePlan =
  | { kind: 'rematch' }
  /** best first; `noneAllowed` when none of them is for this person */
  | { kind: 'ready'; routes: DriveRoute[]; noneAllowed: boolean }
  /** the road data does not hold the start, or no road leads from there. The lot is a map reference only */
  | { kind: 'outside'; lot: Lot; arrivalUnknown: true }
  /** without a drive time, only the current rules are known */
  | { kind: 'none'; near: boolean; current?: 'closed' | 'no-match'; partial?: boolean }

export interface DriveRequest {
  from: StopPoint
  to: StopPoint
  leave: number
  permit: string | null
  /** when the class ends; two hours after the arrival without one */
  until?: number
  /** only this lot, for a new route on the way */
  lot?: string
  /** degrees from north, when the car moves */
  heading?: number | null
  /** of the position, in metres */
  accuracy?: number
  /** the car drives already, so that the plan can't wait for live speeds */
  enRoute?: boolean
}

export interface DriveFiles {
  index: () => RoadIndex
  roads: (id: string) => Promise<ArrayBuffer>
  campus: () => GraphFile
  town: () => GraphFile
}

/** Gives a promise where it waits for a file, and nothing where the phone may do something else. */
export type DrivePlanner = (request: DriveRequest) => Generator<Promise<unknown> | undefined, DrivePlan>
