import { useEffect, useState } from 'react'
import { GlassBanner } from '../design/components'
import { AMP_PARK, lotFacts, lotsOf, parkingAt, readText, type Parking, type ParkingFile } from '../data/parking'

const TONE = { free: 'success', pay: 'accent', permit: 'warning', closed: 'danger', unknown: 'warning' } as const satisfies Record<Parking['kind'], string>

/** What parking in a lot takes now, for someone without a permit. */
export function ParkingCard({ id }: { id: string }) {
  const [file, setFile] = useState<ParkingFile | 'missing' | null>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/parking.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setFile, () => setFile('missing'))
    const tick = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(tick)
  }, [])
  if (file === null) return null
  const lot = file === 'missing' ? undefined : lotsOf(file).find((l) => l.id === id)
  const taps = (
    <a href="https://transportation.ucsc.edu/" target="_blank" rel="noopener">
      Transportation &amp; Parking Services
    </a>
  )
  if (file === 'missing' || !lot)
    return (
      <GlassBanner tone="warning" title="Check the sign">
        The parking rules did not load. See {taps}.
      </GlassBanner>
    )
  const parking = parkingAt(lot, now, now, null)
  return (
    <>
      <GlassBanner tone={TONE[parking.kind]} title={parking.label}>
        {parking.detail}
        {parking.kind === 'pay' && (
          <>
            {' '}
            Get AMP Park for{' '}
            <a href={AMP_PARK.ios} target="_blank" rel="noopener">
              iPhone
            </a>{' '}
            or{' '}
            <a href={AMP_PARK.android} target="_blank" rel="noopener">
              Android
            </a>
            .
          </>
        )}
      </GlassBanner>
      <dl className="facts">
        {lotFacts(lot).map(([name, value]) => (
          <div key={name} style={{ display: 'contents' }}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="note">
        Rules from {taps}, read {readText(file)}. The sign at the lot decides.
      </p>
    </>
  )
}
