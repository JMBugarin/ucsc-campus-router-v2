import { useMemo } from 'react'
import { GlassBanner, SectionLabel } from '../design/components'
import { clockText, DAY_NAMES, upcoming, feedCovers, signAt, type Clock, type Departure, type TransitData } from '../transit/schedule'
import { delayAt } from '../transit/realtime'
import type { LiveState } from '../transit/useTransit'
import { useServiceDepartures } from '../transit/useServiceDepartures'
import { freshPredictions, predictedDelay, serviceState, SERVICE_NOTES } from '../transit/serviceState'

const minutes = (s: number) => Math.round(s / 60)

export function NoSchedule({ feed }: { feed: TransitData['feed'] }) {
  return (
    <GlassBanner tone="warning" title="No bus schedule for this date">
      The bundled METRO schedule covers {feed.start.slice(4, 6)}/{feed.start.slice(6)} to {feed.end.slice(4, 6)}/{feed.end.slice(6)}. Check scmetro.org.
    </GlassBanner>
  )
}

export function Departures({ data, stopIds, now, live }: { data: TransitData; stopIds: string[]; now: Clock; live: LiveState }) {
  const service = useServiceDepartures(stopIds)
  const state = serviceState(service.enabled, service.loaded, service.failed, service.value)
  const idx = useMemo(() => stopIds.flatMap((id) => data.stops.flatMap((s, i) => (s.id === id ? [i] : []))), [data, stopIds])
  const delayOf = useMemo(() => {
    const predictions = freshPredictions(service.value)
    const epoch = Math.floor(Date.now() / 1000)
    return (d: Departure) => {
      const stop = data.stops[d.stop].id
      if (service.enabled) return predictedDelay(predictions, d.trip.i, stop, d.secs, now.secs, epoch)
      return live.status === 'live' ? delayAt(live.trips.get(d.trip.i), stop) : null
    }
  }, [data, now, service.enabled, service.value, live])
  const { list, today, day } = useMemo(() => upcoming(data, idx, now, 8, delayOf), [data, idx, now, delayOf])
  const covered = feedCovers(data, now)
  const alerts = live.alerts.filter((a) => (!a.stops.length && !a.routes.length) || a.stops.some((s) => stopIds.includes(s)) || a.routes.some((r) => list.some((d) => d.trip.r === r)))

  return (
    <section aria-label="Next buses" className="departures">
      <SectionLabel>Next buses</SectionLabel>
      {state !== 'off' && <p role="status" className="note">{SERVICE_NOTES[state]}</p>}
      {!covered && <NoSchedule feed={data.feed} />}
      {alerts.slice(0, 2).map((a, i) => (
        <GlassBanner key={i} tone="warning" title={a.header || 'Service alert'}>
          {a.text}
        </GlassBanner>
      ))}
      {covered && !list.length && <p className="note">No scheduled buses in the next week.</p>}
      {!today && list.length > 0 && <p className="note">No more buses today. Next service: {DAY_NAMES[day.dow]} {day.date.slice(4, 6)}/{day.date.slice(6)}.</p>}
      <ul className="deps">
        {list.map((d, i) => {
          const delay = today ? delayOf(d) : null
          const eta = d.secs + (delay ?? 0)
          const away = today ? minutes(eta - now.secs) : null
          return (
            <li key={d.trip.i + i}>
              <span className="route" aria-label={`Route ${d.trip.r}`}>{d.trip.r}</span>
              <span className="deps__main">
                {signAt(data, d)}
                <small>
                  {clockText(d.secs)}
                  {delay !== null && Math.abs(delay) >= 60 ? ` · ${delay > 0 ? `${minutes(delay)} min late` : `${minutes(-delay)} min early`}` : delay !== null ? ' · on time' : ' · scheduled'}
                </small>
              </span>
              <span className="deps__eta tabular">{away === null ? '' : away <= 0 ? 'Now' : `${away} min`}</span>
            </li>
          )
        })}
      </ul>
      <p className="note">
        {service.enabled
          ? 'Scheduled times from METRO, adjusted by fresh service predictions when available.'
          : live.status === 'live'
          ? 'Live delays from METRO. Times in Pacific time.'
          : live.enabled && live.status === 'error'
            ? 'Live feed unavailable; showing the schedule.'
            : 'Scheduled times from METRO. Live tracking is not connected in this build.'}{' '}
        Campus shuttles (Loop, Upper Campus) are not listed: their live positions are only in UCSC's flexigo app.
      </p>
    </section>
  )
}
