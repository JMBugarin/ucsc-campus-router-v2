import { useActivity } from '../state/activity'
import { GlassBanner, GlassButton, GlassModal, GlassSegmentedControl, GlassSwitch, Divider } from '../design/components'
import { SHUTTLES, TRANSIT_LINKS } from '../data/campus'
import type { ThemeMode } from '../state/prefs'

export function TransitModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <GlassModal open={open} onClose={onClose} title="Shuttles and buses">
      <p className="note" style={{ marginTop: 0 }}>
        Santa Cruz METRO routes 11, 16, 18, 19 and 20 serve campus. Open a METRO stop on the map for its next buses, and use Directions to see when a bus beats walking.
      </p>
      <h3>Campus shuttles</h3>
      <ul className="plain">
        {SHUTTLES.map((s) => (
          <li key={s.name}>
            <strong>{s.name}</strong>
            <span>{s.note}</span>
          </li>
        ))}
      </ul>
      <GlassBanner tone="warning" title="No live shuttle times here">
        UCSC tracks Loop and Upper Campus shuttles only in its flexigo app, with a UCSC login. No public schedule or location feed was found, so this map cannot show them.
      </GlassBanner>
      <div className="links">
        <a href={TRANSIT_LINKS.tapsBuses} target="_blank" rel="noopener">UCSC Buses &amp; Shuttles</a>
        <a href={TRANSIT_LINKS.metro} target="_blank" rel="noopener">Santa Cruz METRO</a>
        <a href="https://apps.apple.com/us/app/flexigo/id1136183245" target="_blank" rel="noopener">flexigo (iOS)</a>
      </div>
    </GlassModal>
  )
}

export function AboutModal({
  open,
  onClose,
  mode,
  onMode,
  reduceMotion,
  onReduceMotion,
  solid,
  onSolid,
  locationOn,
  onLocationOn,
  homeName = null,
  onClearHome = () => {},
  onPickHome = () => {},
}: {
  homeName?: string | null
  onClearHome?: () => void
  onPickHome?: () => void
  locationOn: boolean
  onLocationOn: (v: boolean) => void
  open: boolean
  onClose: () => void
  mode: ThemeMode
  onMode: (m: ThemeMode) => void
  reduceMotion: boolean
  onReduceMotion: (v: boolean) => void
  solid: boolean
  onSolid: (v: boolean) => void
}) {
  const counting = useActivity()
  return (
    <GlassModal open={open} onClose={onClose} title="Settings and about">
      <div className="setrow">
        <span>Appearance</span>
        <GlassSegmentedControl
          label="Appearance"
          value={mode}
          onChange={onMode}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </div>
      <div className="setrow">
        <span>
          Use my location
          <small>Starts directions from where you are and follows you on the way. Your location stays on this device.</small>
        </span>
        <GlassSwitch label="Use my location" checked={locationOn} onChange={onLocationOn} />
      </div>
      <div className="setrow">
        <span>
          Home
          <small>{homeName ? `${homeName}. Get me home routes here, and Today shows the walk back after class.` : 'Not set. Pick your dorm or apartment, then Set as home.'}</small>
        </span>
        {homeName ? (
          <GlassButton size="s" icon="close" onClick={onClearHome}>
            Remove
          </GlassButton>
        ) : (
          <GlassButton size="s" icon="home" onClick={onPickHome}>
            Choose
          </GlassButton>
        )}
      </div>
      <div className="setrow">
        <span>Reduce motion</span>
        <GlassSwitch label="Reduce motion" checked={reduceMotion} onChange={onReduceMotion} />
      </div>
      <div className="setrow">
        <span>
          Opaque panels
          <small>More readable in bright sunlight</small>
        </span>
        <GlassSwitch label="Opaque panels" checked={solid} onChange={onSolid} />
      </div>
      {counting.available && (
        <>
          <div className="setrow">
            <span>
              Count my weekly use
              <small>
                Off unless you turn it on. Once a week, after you open a place, this browser sends a random id and the week, nothing else: no searches,
                routes, location or name. Turning it off deletes what was sent.
              </small>
            </span>
            <GlassSwitch label="Count my weekly use" checked={counting.on} onChange={counting.setOn} />
          </div>
          {counting.code && <p className="note">Participant code: {counting.code}</p>}
        </>
      )}
      <Divider />
      <h3>Data and credits</h3>
      <p className="note">
        Basemap: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> and{' '}
        <a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a>, data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Hillshade: Mapzen terrain tiles on AWS Open Data. Walking paths and some of the stops and landmarks come from OpenStreetMap; academic building names and nicknames come from UCSC&apos;s public classroom data. Parking lots, permits and prices come from UCSC Transportation and Parking Services. Homes, the other landmarks and some buildings come from UCSC&apos;s public campus map. Most bus stops and all bus times are open data from Santa Cruz METRO (CC BY 4.0), which does not endorse this app.
      </p>
      <h3>Limits</h3>
      <ul className="plain note">
        <li>Routes follow mapped paths only. Indoor routing, closures and construction are not known.</li>
        <li>Stairs and bridges come from OpenStreetMap tags. Avoiding stairs is not a verified accessibility route; see the <a href="https://ada.ucsc.edu/accessibility-map/" target="_blank" rel="noopener">UCSC accessibility map</a>.</li>
        <li>Walking times are estimates from distance and 10 m elevation data.</li>
        <li>Not an official UCSC product.</li>
      </ul>
    </GlassModal>
  )
}
