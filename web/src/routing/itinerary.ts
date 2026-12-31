export type Point = [number, number] // longitude, latitude
export type StopPoint = { name: string; lat: number; lon: number }
export type Step = { text: string; line: Point[]; color?: string; departs?: number }
export type Route = { leave: number; arrive: number; steps: Step[] }
export type Options = { walk?: Route; bus?: Route; nextBus?: number }
export type Planner = (from: StopPoint, to: StopPoint, at: number) => Generator<Options | undefined, Options>
