import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { usePanel } from '@/components/panel';
import { panelLayout } from '@/components/panel-layout';
import { useSelectTab } from '@/features/navigation/tabs';
import { placeFor, type Place } from '@/features/search/place';
import { dayPlanOf } from '@/features/today/today-controller';
import { valueOf } from '@/lib/async-value';
import { clock12 } from '@/lib/format';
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

/** Less room than this beside the panel is not a map. */
const leastMap = 120;

/**
 * The one campus map behind all pages. It marks the chosen place on the Map page and the day's classes on Today, each in
 * the part that the panel leaves free. A tap on a marker opens the place on the Map page.
 */
export function MapBehind({ marks, onMove }: { marks: 'place' | 'classes' | null; onMove: () => void }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const { land } = useTheme().colors;
  const { detent, layout } = usePanel();
  const window = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const place = useStore(s.focusedPlace);
  const { category } = useStore(s.mapSearch);
  const classPins = useClassPins();

  // Not the height above a keyboard, which would move the map with each search.
  const panel = panelLayout(window, safe, 0);
  const top = safe.top + space.sm;
  const beside = panel.left + panel.width;
  const cover = !panel.side
    ? { top, bottom: panel.bottom + panel.heights[detent === 'peek' ? 'peek' : 'half'] }
    : { top, left: window.width - beside < leastMap ? 0 : beside };
  const covered = !layout.side && detent === 'full';

  const open = (chosen: Place) => {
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
  veil: { position: 'absolute', top: 0, left: 0, right: 0 },
});
