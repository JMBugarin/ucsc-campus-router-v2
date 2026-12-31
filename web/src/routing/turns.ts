import type { DriveStep, TurnKind } from './drive-types'
import type { Point } from './itinerary'
import { FREEWAY, LINK, PRIVATE, ROUNDABOUT, SERVICE, headOf, lineOf, nameOf, turnAngle, type Drive, type Roads } from './roads'

const MILE = 1609.344
const FOOT = 0.3048

/** Distances for a driver, in the units of the road signs. */
export function driveDistance(m: number): string {
  if (m < 0.1 * MILE) return `${Math.max(50, Math.round(m / FOOT / 50) * 50)} ft`
  const miles = m / MILE
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`
}
export function spokenDistance(m: number): string {
  if (m < 0.2 * MILE) return `${Math.max(100, Math.round(m / FOOT / 100) * 100)} feet`
  const quarters = Math.round((m / MILE) * 4)
  if (quarters < 4) return ['a quarter mile', 'a quarter mile', 'half a mile', 'three quarters of a mile'][quarters]
  const miles = Math.round(m / MILE)
  return miles === 1 ? '1 mile' : `${miles} miles`
}

/** "CA 17 South" as people say it. */
export const highway = (ref: string) => ref.replace(/\bCA (?=\d)/g, 'Highway ').replace(/\bI (?=\d)/g, 'Interstate ').replace(/\bUS (?=\d)/g, 'Highway ')

/** The road a driver reads on the signs, or '' without one. A ramp has the place on its sign after '>'. */
function roadOf(r: Roads, d: number): string {
  const { name, ref } = nameOf(r, d >> 1)
  if (name.startsWith('>')) return name
  const numbered = /^(CA|I|US) \d/.test(ref) && (r.flags[d >> 1] & FREEWAY || !name || /highway|freeway|^CA \d/i.test(name))
  return numbered ? highway(ref) : name
}

const VERB: Partial<Record<TurnKind, string>> = {
  left: 'Turn left', right: 'Turn right', 'slight-left': 'Bear left', 'slight-right': 'Bear right',
  'sharp-left': 'Turn sharp left', 'sharp-right': 'Turn sharp right', 'u-turn': 'Turn round',
  'keep-left': 'Keep left', 'keep-right': 'Keep right', exit: 'Take the exit', ramp: 'Take the ramp',
}
const SOFT = new Set<TurnKind>(['keep-left', 'keep-right', 'slight-left', 'slight-right'])
const NTH = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']

function say(turn: TurnKind, road: string, exit = 0): string {
  const verb = turn === 'roundabout' ? `At the roundabout, take the ${NTH[exit] ?? 'next'} exit` : VERB[turn]!
  if (!road) return verb
  return road.startsWith('>') ? `${verb} toward ${highway(road.slice(1))}` : `${verb} onto ${road}`
}

/** Which turn a driver makes from one directed segment into the next, or null where the road just goes on. */
function turnOf(r: Roads, from: number, to: number, onto: string): TurnKind | null {
  if (to === (from ^ 1)) return 'u-turn'
  const node = headOf(r, from)
  const angle = turnAngle(r, from, to)
  const others: number[] = []
  for (let i = r.off[node]; i < r.off[node + 1]; i++) {
    const d = r.out[i]
    if (d !== to && d !== (from ^ 1) && !(r.flags[d >> 1] & PRIVATE)) others.push(turnAngle(r, from, d))
  }
  const size = Math.abs(angle)
  const was = r.flags[from >> 1]
  const now = r.flags[to >> 1]
  // Around a corner a road can take another name without a junction.
  if (!others.length) return size > 60 && size < 140 && !((was | now) & LINK) && onto && !sameRoad(r, from, to) ? (angle > 0 ? 'right' : 'left') : null
  const ahead = others.filter((a) => Math.abs(a) < 45)
  const ramp = now & LINK && !(was & LINK) && onto.startsWith('>')
  if (size < 45 && ramp) return was & FREEWAY ? 'exit' : 'ramp'
  if (size < 45 && ahead.length && (was | now) & (LINK | FREEWAY)) {
    if (was & FREEWAY && now & LINK) return 'exit'
    if (was & FREEWAY && now & FREEWAY && sameRoad(r, from, to)) return null
    return angle > Math.max(...ahead) ? 'keep-right' : angle < Math.min(...ahead) ? 'keep-left' : null
  }
  if (size < 25) return null
  if (size < 50) {
    // A bend of the road itself, with side streets.
    if (sameRoad(r, from, to) || (!ahead.length && !(now & SERVICE))) return size < 40 || sameRoad(r, from, to) ? null : angle > 0 ? 'slight-right' : 'slight-left'
    return angle > 0 ? 'slight-right' : 'slight-left'
  }
  if (sameRoad(r, from, to) && size < 75 && !others.some((a) => Math.abs(a) < 30)) return null
  if (size > 140) return angle > 0 ? 'sharp-right' : 'sharp-left'
  return angle > 0 ? 'right' : 'left'
}

const sameRoad = (r: Roads, p: number, q: number) => roadOf(r, p) !== '' && roadOf(r, p) === roadOf(r, q)

/** A drive as the stretches between the things a driver has to do. */
export function driveSteps(r: Roads, drive: Drive, to: string): DriveStep[] {
  const { segments } = drive
  const steps: DriveStep[] = []
  const share = (i: number): [number, number] => [i === 0 ? drive.from : 0, i === segments.length - 1 ? drive.to : 1]
  const add = (turn: TurnKind, text: string, road: string) => steps.push({ turn, text, road, metres: 0, seconds: 0, line: [] })
  const first = segments.find((d) => roadOf(r, d) && !roadOf(r, d).startsWith('>'))
  const road = first === undefined ? '' : roadOf(r, first)
  add('start', road ? `Start on ${road}` : 'Start', road)
  let exits = 0
  segments.forEach((d, i) => {
    const flags = r.flags[d >> 1]
    if (i > 0) {
      const before = segments[i - 1]
      const inside = flags & ROUNDABOUT
      const was = r.flags[before >> 1] & ROUNDABOUT
      if (inside && !was) {
        exits = 0
        add('roundabout', '', '')
      } else if (was) {
        const node = headOf(r, before)
        for (let k = r.off[node]; k < r.off[node + 1]; k++) if (!(r.flags[r.out[k] >> 1] & (ROUNDABOUT | PRIVATE))) exits++
        if (!inside) {
          const step = steps[steps.length - 1]
          step.road = plain(roadOf(r, d))
          step.text = say('roundabout', roadOf(r, d), exits)
        }
      } else {
        const onto = ahead(r, segments, i)
        const turn = turnOf(r, before, d, onto)
        const last = steps[steps.length - 1]
        const again = turn && SOFT.has(turn) && SOFT.has(last.turn) && last.metres < 60 && last.road === plain(onto)
        if (turn && !again) add(turn, say(turn, onto), plain(onto))
      }
    }
    const step = steps[steps.length - 1]
    const [a, b] = share(i)
    const line: Point[] = lineOf(r, d, a, b)
    step.metres += (b - a) * r.metres[d >> 1]
    step.line.push(...(step.line.length ? line.slice(1) : line))
    if (!step.text) step.text = 'Enter the roundabout'
  })
  // The time of each stretch, with its lights and turns.
  const total = steps.reduce((sum, s) => sum + s.metres, 0) || 1
  for (const s of steps) s.seconds = (drive.seconds * s.metres) / total
  const end = steps[steps.length - 1].line
  add('arrive', `Park at ${to}`, '')
  steps[steps.length - 1].line = [end[end.length - 1], end[end.length - 1]]
  return steps.filter((s, i) => i === 0 || s.turn === 'arrive' || s.metres > 0)
}

const plain = (road: string) => (road.startsWith('>') ? highway(road.slice(1)) : road)

/** The road that a turn leads to, also when its first few metres have no name. A ramp without a sign is called after the freeway it joins. */
function ahead(r: Roads, segments: number[], i: number): string {
  let metres = 0
  let k = i
  for (; k < segments.length && (metres < 60 || r.flags[segments[k] >> 1] & LINK); k++) {
    const road = roadOf(r, segments[k])
    if (road) return r.flags[segments[i] >> 1] & LINK && r.flags[segments[k] >> 1] & FREEWAY ? '>' + road : road
    if (r.flags[segments[k] >> 1] & ROUNDABOUT) return ''
    metres += r.metres[segments[k] >> 1]
  }
  const road = k < segments.length ? roadOf(r, segments[k]) : ''
  return r.flags[segments[i] >> 1] & LINK && road && r.flags[segments[k] >> 1] & FREEWAY ? '>' + road : ''
}
