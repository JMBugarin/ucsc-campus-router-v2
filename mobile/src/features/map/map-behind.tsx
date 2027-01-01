import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { GlassSurface } from '@/components/glass';
import { usePanel } from '@/components/panel';
import { panelLayout } from '@/components/panel-layout';
import { Shortcuts, useFloatingShortcuts } from '@/features/directions/shortcuts';
import { DriveWatch } from '@/features/driving/drive-watch';
import { TurnBanner, useFloatingBanner } from '@/features/driving/turn-banner';
import { useSelectTab } from '@/features/navigation/tabs';
import { placeFor, type Place } from '@/features/search/place';
import { finalsOf } from '@/features/schedule/finals';
import { presentMeetings, schedulesOf } from '@/features/schedule/quarter';
import { planDay } from '@/features/today/day-plan';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { clock12 } from '@/lib/format';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import { withAlpha } from '@/theme/colors';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { CampusMap, type ClassPin } from './campus-map';
import { MapCredit } from './map-credit';

/** The places of a schedule, one pin for each: those of the day that the Schedule page shows, or else of the whole quarter. */
function useClassPins(page: string): ClassPin[] {
  const s = useServices();
  const now = useStore(s.now);
  const viewDay = useStore(s.viewedDay);
  const { open, view } = useStore(s.schedulePage);
  const today = isoDate(pacificTime(now));
  const classes = valueOf(useStore(s.schedule)) ?? [];
  const holidays = holidaysOf(s.terms, s.academic);
  const finals = finalsOf(classes, s.academic, holidays);
  const schedules = schedulesOf([...classes, ...finals.keys()], today);
  const opened = page === 'schedule' ? schedules.find((q) => q.name === open) : undefined;
  const meetings = opened?.meetings ?? presentMeetings(schedules, today);
  const byDay = opened !== undefined && view === 'day';
  const plan = planDay({ meetings, now, holidays, viewDay: byDay ? viewDay : null });
  const occurrences = new Map(plan.classes.map((o) => [o.meeting, o]));
  const stops = byDay
    ? plan.classes.map((o) => o.meeting)
    : meetings.filter((m) => (m.endDate >= today || opened !== undefined) && !((finals.get(m)?.endDate ?? '') >= today));
  const pins = new Map<string, ClassPin>();
  for (const meeting of stops) {
    const occurrence = occurrences.get(meeting);
    const label = byDay && occurrence ? `${clock12(occurrence.start.hour, occurrence.start.minute)} ${meeting.label}` : meeting.label;
    const next = plan.next?.meeting === meeting;
    const until = occurrence?.end.millisecondsSinceEpoch;
    const place = placeFor(s.campus(), meeting.location);
    if (place === null) continue;
    const before = pins.get(place.label);
    const labels = before === undefined ? [] : before.label.split('\n');
    // The next meeting may be on another day. Only a class on the displayed day can supply an end.
    const previousEnd = before?.place.until;
    const prefer = occurrence === plan.next || previousEnd === undefined || (previousEnd <= now && until !== undefined && until > now);
    const ends = prefer ? until : previousEnd;
    pins.set(place.label, { place: { ...place, until: ends }, label: [...new Set([...labels, label])].join('\n'), next: before?.next === true || next });
  }
  return [...pins.values()];
}

/**
 * The one campus map behind all pages. It marks the chosen place on the Map page, or else the places of the schedule,
 * in the part that the panel leaves free. A tap on a marker opens the place on the Map page.
 */
export function MapBehind({ page, onMove }: { page: 'index' | 'schedule' | 'settings'; onMove: () => void }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const { land } = useTheme().colors;
  const { detent, layout } = usePanel();
  const window = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const session = useStore(s.directions);
  const drive = useStore(s.driving);
  const banner = useFloatingBanner();
  const floating = useFloatingShortcuts();
  const place = useStore(s.focusedPlace);
  const { text, category } = useStore(s.mapSearch);
  const day = useStore(s.viewedDay);
  const onMap = page === 'index';
  const pins = useClassPins(page);
  const classPins = onMap && (session !== null || drive !== null || place !== null || category !== null || text !== '') ? [] : pins;

  // Not the height above a keyboard, which would move the map with each search.
  const panel = panelLayout(window, safe, 0);
  const top = safe.top + space.sm;
  const cover = panel.side
    ? { top, left: panel.left + panel.width }
    : { top, bottom: panel.bottom + panel.heights[detent === 'peek' ? 'peek' : 'half'] };
  const covered = !layout.side && detent === 'full';

  const open = (chosen: Place) => {
    // A tap on the map does not end a route that is followed.
    if (session?.following || (onMap && drive)) return;
    s.directions.close();
    Keyboard.dismiss();
    // A marker of the category that the Map page lists is a place of that list.
    if (onMap && category !== null) s.focusedPlace.choose(chosen);
    else s.focusedPlace.focus(chosen);
    if (!onMap) selectTab('map');
  };
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
      <CampusMap
        page={[page, text, category, day && isoDate(day)].join()}
        route={onMap ? (drive ?? session)?.route : undefined}
        position={onMap ? (drive ? drive.car : session?.position) : undefined}
        selected={onMap ? place : null}
        classPins={classPins}
        category={onMap ? category : null}
        riding={onMap && session?.mode === 'bike'}
        cover={cover}
        controls={{ top, right: Math.max(safe.right, space.sm) }}
        onSelect={open}
        onMove={() => {
          Keyboard.dismiss();
          onMove();
        }}>
        <MapCredit />
      </CampusMap>
      <DriveWatch />
      {drive && banner && onMap && (
        <GlassSurface strong style={{ position: 'absolute', top, left: safe.left + space.sm, right: safe.right + 72 }} contentStyle={styles.banner}>
          <TurnBanner drive={drive} />
        </GlassSurface>
      )}
      {floating && onMap && !session && !drive && !place && !text.trim() && !category && (
        <GlassSurface style={{ position: 'absolute', top, left: safe.left + space.sm, maxWidth: window.width - safe.left - safe.right - 84 }} contentStyle={styles.shortcuts}>
          <Shortcuts />
        </GlassSurface>
      )}
      {/* The clock and the battery stay readable over the names on the map. */}
      {safe.top > 0 ? (
        <View
          pointerEvents="none"
          style={[styles.veil, { height: top, backgroundImage: `linear-gradient(to bottom, ${withAlpha(land, 0.92)} 0%, ${withAlpha(land, 0.88)} 74%, ${withAlpha(land, 0)} 100%)` }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shortcuts: { paddingHorizontal: space.xs },
  banner: { padding: space.sm },
  veil: { position: 'absolute', top: 0, left: 0, right: 0 },
});
