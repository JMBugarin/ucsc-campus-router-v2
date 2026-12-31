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
  if (quarters < 4) return ['a quarter mile', 'a quarter mile', 'half a mile', 'three quarters of a mile'][quarters]!
  const miles = Math.round(m / MILE)
  return miles === 1 ? '1 mile' : `${miles} miles`
}

/** "CA 17 South" as people say it. */
export const highway = (ref: string) => ref.replace(/\bCA (?=\d)/g, 'Highway ').replace(/\bI (?=\d)/g, 'Interstate ').replace(/\bUS (?=\d)/g, 'Highway ')
