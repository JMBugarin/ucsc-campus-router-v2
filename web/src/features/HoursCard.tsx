import { useEffect, useState } from 'react'
import { placeHours } from '../data/placeHours'

export function useHoursClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])
  return now
}

export function HoursCard({ id }: { id: string }) {
  const h = placeHours(id, useHoursClock())
  if (!h) return null
  const color = h.state === 'open' ? 'rgb(var(--success-rgb))' : h.state === 'soon' ? 'rgb(var(--warning-rgb))' : undefined
  return (
    <section aria-label="Hours" style={{ overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        {h.state === 'check'
          ? <a className="linkbtn" style={{ fontWeight: 700 }} href={h.source} target="_blank" rel="noreferrer">{h.text}</a>
          : <strong style={{ color }}>{h.text}</strong>}
        {h.menu && <a className="gbtn gbtn--s" href={h.menu} target="_blank" rel="noreferrer">Menu</a>}
      </div>
      <details className="more">
        <summary>Today · {h.today} · Week</summary>
        {h.week.map(row => <div key={row.day}>{row.day} · {row.hours}</div>)}
      </details>
      <a className="note" href={h.source} target="_blank" rel="noreferrer">{h.credit}</a>
    </section>
  )
}
