import type { BikeRoute } from './bike-types'
import type { DrivePlan, DriveRoute } from './drive-types'

export type Point = [number, number] // longitude, latitude
export type StopPoint = { name: string; lat: number; lon: number; /** a home off campus: whether this person lives there */ ownParking?: boolean; /** the parking lot that this place is */ lot?: string }
export type Step = { text: string; line: Point[]; color?: string; departs?: number; arrives?: number; /** the number of the bus, and where to board it */ bus?: string; stop?: string }
export type Route = { leave: number; arrive: number; steps: Step[] }
/** Without `bus`, `busSavesNothing` says that buses run but need no less walking, and `nextBus` when the first one runs. */
export type Options = { walk?: Route; bus?: Route; nextBus?: number; busSavesNothing?: boolean; drive?: DriveRoute; /** every lot to drive to, or why there is none */ drives?: DrivePlan; /** null when no way by bike joins the two */ bike?: BikeRoute | null }
export type Planner = (from: StopPoint, to: StopPoint, at: number) => Generator<Options | undefined, Options>
