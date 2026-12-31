import { usePathname } from 'expo-router';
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
import { dayPlanOf } from '@/features/today/today-controller';
import { valueOf } from '@/lib/async-value';
import { clock12 } from '@/lib/format';
import { isoDate } from '@/lib/time/pacific';
import { withAlpha } from '@/theme/colors';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { CampusMap, type ClassPin } from './campus-map';
import { MapCredit } from './map-credit';

/** The classes of the day that Today shows, one pin for each place. */
function useClassPins(): ClassPin[] {
  const s = useServices();
  const day = valueOf(dayPlanOf(useStore(s.schedule), s.terms, useStore(s.viewedDay), useStore(s.now)));
  const pins = new Map<string, ClassPin>();
  for (const o of day?.classes ?? []) {
    const place = placeFor(s.campus(), o.meeting.location);
    if (place === null) continue;
    const before = pins.get(place.label);
    const label = `${clock12(o.start.hour, o.start.minute)} ${o.label}`;
    pins.set(place.label, {
      place,
      label: before === undefined ? label : `${before.label}\n${label}`,
      next: before?.next === true || day?.next === o,
    });
  }
  return [...pins.values()];
}

/**
 * The one campus map behind all pages. It marks the chosen place on the Map page and the day's classes on Today, each in
 * the part that the panel leaves free. A tap on a marker opens the place on the Map page.
 */
export function MapBehind({ marks, onMove }: { marks: 'place' | 'classes' | null; onMove: () => void }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const { land } = useTheme().colors;
  const { detent, layout } = usePanel();
  const page = usePathname();
  const window = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const session = useStore(s.directions);
  const drive = useStore(s.driving);
  const banner = useFloatingBanner();
  const floating = useFloatingShortcuts();
  const place = useStore(s.focusedPlace);
  const { text, category } = useStore(s.mapSearch);
  const day = useStore(s.viewedDay);
  const classPins = useClassPins();

  // Not the height above a keyboard, which would move the map with each search.
  const panel = panelLayout(window, safe, 0);
  const top = safe.top + space.sm;
  const cover = panel.side
    ? { top, left: panel.left + panel.width }
    : { top, bottom: panel.bottom + panel.heights[detent === 'peek' ? 'peek' : 'half'] };
  const covered = !layout.side && detent === 'full';

  const open = (chosen: Place) => {
    // A tap on the map does not end a drive.
    if (marks === 'place' && drive) return;
    s.directions.close();
    Keyboard.dismiss();
    // A marker of the category that the Map page lists is a place of that list.
    if (marks === 'place' && category !== null) s.focusedPlace.choose(chosen);
    else s.focusedPlace.focus(chosen);
    if (marks !== 'place') selectTab('map');
  };
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
      <CampusMap
        page={[page, text, category, day && isoDate(day)].join()}
        route={marks === 'place' ? (drive ?? session)?.route : undefined}
        position={marks === 'place' ? (drive ? drive.car : session?.position) : undefined}
        selected={marks === 'place' ? place : null}
        classPins={marks === 'classes' ? classPins : []}
        category={marks === 'place' ? category : null}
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
      {drive && banner && marks === 'place' && (
        <GlassSurface strong style={{ position: 'absolute', top, left: safe.left + space.sm, right: safe.right + 72 }} contentStyle={styles.banner}>
          <TurnBanner drive={drive} />
        </GlassSurface>
      )}
      {floating && marks === 'place' && !session && !drive && !place && !text.trim() && !category && (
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
