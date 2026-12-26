import { Camera, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useIsFocused } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { TextButton } from '@/components/buttons';
import { GlassSearchField } from '@/components/controls';
import { ActionChip, chipInset } from '@/components/fields';
import { useFloatingBarInset } from '@/components/floating-bar';
import { GlassSurface } from '@/components/glass';
import { Icon } from '@/components/icon';
import { useKeyboardHeight } from '@/components/keyboard';
import { useSnackbar } from '@/components/snackbar';
import { Divider, ListRow } from '@/components/surfaces';
import { Text } from '@/components/text';
import { GoButtons } from '@/features/directions/go-buttons';
import { walkTarget, type WalkTarget } from '@/features/directions/directions';
import { roomPlaceId } from '@/features/feedback/easy-rooms';
import { MissingRoom, RoomFeedback } from '@/features/feedback/room-feedback';
import { isRoom, placeFor, placeFromHousing, placeFromStop, type Place } from '@/features/search/place';
import { dayPlanOf } from '@/features/today/today-controller';
import { NextBuses } from '@/features/transit/next-buses';
import { valueOf } from '@/lib/async-value';
import type { RoomGuide } from '@/lib/campus/campus';
import type { GeoPoint } from '@/lib/campus/geo';
import { dartDateTimeTryParse } from '@/lib/dart/date';
import { dartRound } from '@/lib/dart/num';
import { withAlpha } from '@/theme/colors';
import { elevation, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { DestinationPin } from './destination-pin';
import { MapCredit } from './map-credit';
import { campusCenter, campusZoom, lngLatOf, mapStyleUrl, placeZoom } from './map-style';

type Results = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; places: readonly Place[] };

/**
 * Results for [query] as typed, with no delay: the search runs on the phone (`searchResultsProvider`). Bus stops come
 * last, and only here: a class is never at a bus stop.
 */
function useResults(query: string): { results: Results; retry: () => void } {
  const { search, busStops } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [reply, setReply] = useState<{ query: string; attempt: number; results: Results }>();
  useEffect(() => {
    if (query === '') return;
    let active = true;
    const finish = (results: Results) => active && setReply({ query, attempt, results });
    search.search(query).then(
      (places) => {
        // Two letters start a word of nearly every stop.
        const stops = busStops === null || query.length < 3 ? [] : busStops().search(query, busStops().all.length);
        finish({ kind: 'ready', places: [...places, ...stops.map(([stop]) => placeFromStop(stop))] });
      },
      () => finish({ kind: 'error' }),
    );
    return () => {
      active = false;
    };
  }, [search, busStops, query, attempt]);
  const results: Results = reply?.query === query && reply.attempt === attempt ? reply.results : { kind: 'loading' };
  return { results, retry: () => setAttempt((n) => n + 1) };
}

/**
 * Search for a building or room and see where it is, and see the day's classes on the campus map (`MapScreen`).
 * No schedule is needed. Directions are left to the phone's maps app.
 */
export function MapScreen() {
  const s = useServices();
  const { colors: c } = useTheme();
  const safe = useSafeAreaInsets();
  const sides = { paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md };
  const inset = useFloatingBarInset();
  const keyboardOpen = useKeyboardHeight() > 0;
  const { width, height, fontScale } = useWindowDimensions();
  const camera = useRef<CameraRef>(null);
  const mapLoaded = useRef(false);
  const selectedPoint = useRef<GeoPoint | null>(null);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Place | null>(null);
  const [fieldHeight, setFieldHeight] = useState(0);
  const schedule = useStore(s.schedule);
  const viewDay = useStore(s.viewedDay);
  const now = useStore(s.now);

  // The place card takes up to 60% of the height, so the pin goes above it, between the search field and the credit.
  const showOnMap = (point: GeoPoint) =>
    camera.current?.easeTo({ center: lngLatOf(point), zoom: placeZoom, padding: { bottom: height * 0.6 }, duration: 400 });

  const choose = (place: Place) => {
    Keyboard.dismiss();
    // The map can finish loading before React commits this selection.
    selectedPoint.current = place.point;
    setSelected(place);
    setQuery('');
    setText(place.label);
    // MapLibre drops camera moves made before the map has loaded. Loading shows the place selected by then.
    if (place.point !== null && mapLoaded.current) showOnMap(place.point);
    // The weekly count is of students who found a room or opened a class, as Settings says.
    if (place.stops === undefined) void s.activity.meaningfulAction();
  };

  const takeFocused = useEffectEvent(() => {
    const place = s.focusedPlace.getSnapshot();
    if (place === null) return;
    s.focusedPlace.clear();
    choose(place);
  });
  useEffect(() => {
    // A place focused before the map mounted is a one-shot event from another tab, taken once here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    takeFocused();
    return s.focusedPlace.subscribe(takeFocused);
  }, [s.focusedPlace]);

  const campus = s.campus();
  const classes = valueOf(dayPlanOf(schedule, s.terms, viewDay, now))?.classes ?? [];
  const classPlaces = new globalThis.Map<string, Place>();
  for (const occurrence of classes) {
    const place = placeFor(campus, occurrence.meeting.location);
    if (place !== null) classPlaces.set(place.label, place);
  }
  // Below the search field, which grows with the text.
  const cardRoom = height - inset - space.sm - (safe.top + space.md + fieldHeight + space.xs);
  const pins = (selected === null ? [...classPlaces.values()] : [selected]).filter((p) => p.point !== null);

  return (
    <View style={styles.screen}>
      <View style={StyleSheet.absoluteFill} accessible={false} accessibilityLabel="Campus map">
        {/* With Android's default surface view, the strip behind the gesture bar turns black on the other tabs. */}
        <Map style={StyleSheet.absoluteFill} mapStyle={mapStyleUrl} logo={false} compass={false} attribution={false} androidView="texture"
          onDidFinishLoadingMap={() => {
            if (mapLoaded.current) return;
            mapLoaded.current = true;
            if (selectedPoint.current !== null) showOnMap(selectedPoint.current);
          }}>
          <Camera ref={camera} initialViewState={{ center: campusCenter, zoom: campusZoom }} />
          {pins.map((place) => (
            <Marker
              key={`${place.label}|${place.point!.toString()}`}
              lngLat={lngLatOf(place.point!)}
              anchor="bottom"
              // Android's markers pass no touches to their children (maplibre-react-native#1617).
              onPress={Platform.OS === 'android' ? () => choose(place) : undefined}>
              <Pressable accessibilityRole="button" onPress={() => choose(place)}>
                <DestinationPin label={place.label} />
              </Pressable>
            </Marker>
          ))}
        </Map>
      </View>
      {/* The clock and battery are white in dark mode and the map is always light, so they get a veil. */}
      <View testID="status-bar-veil" style={[styles.veil, { height: safe.top, backgroundColor: withAlpha(c.bgCanvas, 0.85) }]} />
      <View style={[styles.bottom, sides, { bottom: inset }]} pointerEvents="box-none">
        {/* The results would cut its text in half. */}
        {query === '' ? <MapCredit /> : null}
        {/* While the student types, the card would cover the field and its results. */}
        {selected !== null && query === '' && !keyboardOpen ? (
          <View style={styles.card}>
            <PlaceCard key={`${selected.label}:${width}:${fontScale}`} place={selected} maxHeight={Math.min(height * 0.6, cardRoom)} />
          </View>
        ) : null}
      </View>
      <View style={[styles.top, sides, { paddingTop: safe.top + space.md, bottom: inset }]} pointerEvents="box-none">
        <View onLayout={(e) => setFieldHeight(e.nativeEvent.layout.height)}>
          <GlassSearchField
            value={text}
            onChangeText={(t) => {
              setText(t);
              setQuery(t.trim());
            }}
            onClear={() => {
              selectedPoint.current = null;
              setSelected(null);
              setQuery('');
              setText('');
            }}
          />
        </View>
        {query !== '' ? (
          <SearchResults query={query} onChoose={choose} />
        ) : selected === null ? (
          <View style={styles.chips}>
            <HomeChip onChoose={choose} />
            {s.busStops !== null ? (
              <ActionChip
                icon="directions_bus_outlined"
                label="Bus stops"
                onPress={() => {
                  setText('Bus stops');
                  setQuery('Bus stops');
                }}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A number names a room, so only a room, a home or a stop answers it. Anything answers a query without one. */
const roomMissing = (query: string, places: readonly Place[]) =>
  /\d/.test(query) ? !places.some((p) => p.roomKnown === true || p.isHousing || p.stops !== undefined) : places.length === 0;

function SearchResults({ query, onChoose }: { query: string; onChoose: (p: Place) => void }) {
  const { colors: c } = useTheme();
  const { results, retry } = useResults(query);
  if (results.kind === 'loading') return null;
  return (
    <View style={[styles.results, { backgroundColor: c.surfaceContent, borderColor: c.separator }]}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {results.kind === 'error' ? (
          <View style={styles.message}>
            <Text variant="bodyLarge">Search failed. Try again.</Text>
            <TextButton label="Try again" onPress={retry} style={styles.start} />
          </View>
        ) : results.places.length === 0 ? (
          <View style={styles.message}>
            <Text variant="bodyLarge">No match. Try the building name and room, like &quot;Kresge 3201&quot;.</Text>
          </View>
        ) : (
          results.places.map((p, i) => (
            <View key={`${i}|${p.label}`}>
              {i > 0 ? <Divider /> : null}
              <ListRow
                title={p.label}
                subtitle={p.roomKnown === false ? "Not on the building's room list" : (p.subtitle ?? undefined)}
                icon={
                  p.stops !== undefined
                    ? 'directions_bus_outlined'
                    : p.isHousing
                      ? 'home_outlined'
                      : isRoom(p)
                        ? 'meeting_room_outlined'
                        : 'apartment_outlined'
                }
                flagged={p.roomKnown === false}
                onPress={() => onChoose(p)}
              />
            </View>
          ))
        )}
        {results.kind === 'ready' && roomMissing(query, results.places) ? <MissingRoom query={query} /> : null}
      </ScrollView>
    </View>
  );
}

const accessText: Record<string, string> = {
  outside: 'Outside access: the door is on a patio, plaza or outdoor walkway.',
  lobby: 'Inside the building: go in and find the room inside.',
  library: 'Inside the library: the room is past the library doors.',
};
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** When and how a room guide was checked (`_checkedText`). Dart reads the date in local time, as here. */
export function checkedText(g: RoomGuide): string {
  const parsed = dartDateTimeTryParse(g.checked);
  let when = g.checked;
  if (parsed !== null) {
    const d = new Date(parsed.ms);
    const [year, month, day] = parsed.isUtc ? [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()] : [d.getFullYear(), d.getMonth(), d.getDate()];
    when = `${months[month]} ${day}, ${year}`;
  }
  if (g.source === 'published') return `From ${g.cite ?? 'UCSC'}'s published directions, read ${when}.`;
  return g.source === 'student-tip' ? `From a student tip, checked ${when}.` : `Checked on foot ${when}.`;
}

/** Where the room is from the door Walk there ends at (`_fromDoor`). */
export function fromDoor(door: GeoPoint, room: GeoPoint): string {
  const m = door.metresTo(room);
  if (m < 6) return 'Walk there ends at the door nearest the room.';
  const about = Math.max(5, dartRound(m / 5) * 5);
  return `Walk there ends at the door nearest the room; the room is about ${about} m ${door.compassTo(room)} of it.`;
}

export function scrollCard(room: number, name: number, buttons: number, scale: number) {
  return room < 2 * (space.lg + 1) + name + Math.ceil(type.subhead.lineHeight! * scale) + buttons;
}

function PlaceCard({ place, maxHeight }: { place: Place; maxHeight: number }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const focused = useIsFocused();
  const home = useStore(s.home);
  const campus = s.campus();
  const whole = place.isHousing || place.stops !== undefined;
  const target: WalkTarget | null = whole
    ? place.point === null
      ? null
      : { label: place.label, point: place.point }
    : walkTarget(campus, place.query);
  const resolved = whole ? null : campus.resolve(place.query);
  const guide = resolved?.guide ?? null;
  const roomPoint = resolved?.roomPoint?.point ?? null;
  const floor = campus.roomFloor(place.buildingId, place.room)?.text ?? null;
  const lines: string[] = [
    ...(guide?.access != null ? [accessText[guide.access] ?? guide.access] : []),
    ...(guide?.doorLabel != null ? [`Door: ${guide.doorLabel}`] : []),
    ...(guide?.steps.map((step, i) => `${i + 1}. ${step}`) ?? []),
    ...(guide?.stepFree === true ? ['Step-free from that door.'] : []),
    ...(guide?.stepFree === false ? ['Stairs between that door and the room.'] : []),
    ...(guide?.elevator != null ? [`Elevator: ${guide.elevator}`] : []),
    ...(guide === null && isRoom(place) && roomPoint !== null && target !== null && !target.point.equals(roomPoint)
      ? [fromDoor(target.point, roomPoint)]
      : []),
  ];
  const isHome = place.isHousing && home === place.buildingId;
  const detail = [floor, guide?.wing ?? null].filter((part) => part !== null);
  // Measure only at the fixed layout's width. More room on either side can unwrap a label.
  const [name, setName] = useState<number>();
  const [directions, setDirections] = useState<number>();
  const [homeAction, setHomeAction] = useState<number>();
  const go = target ? directions : 0;
  const homeHeight = place.isHousing ? homeAction : 0;
  const ready = name !== undefined && go !== undefined && homeHeight !== undefined;
  const allScrolls = ready && scrollCard(maxHeight, name, go + homeHeight + (target ? space.sm : 0), fontScale);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (ready && Platform.OS === 'ios') scroll.current?.flashScrollIndicators();
  }, [ready]);
  const buttons = (
    <>
      {target !== null ? (
        <View style={styles.buttons} onLayout={place.stops && !allScrolls ? (e) => setDirections(e.nativeEvent.layout.height) : undefined}>
          <GoButtons target={target} home={isHome} walkOnly={place.stops !== undefined} onHeight={allScrolls ? undefined : setDirections} />
        </View>
      ) : null}
      {place.isHousing ? (
        <View testID="home-action" onLayout={allScrolls ? undefined : (e) => setHomeAction(e.nativeEvent.layout.height)}>
          <TextButton
            label={isHome ? 'Remove home' : 'Set as home'}
            icon={isHome ? 'close' : 'home_outlined'}
            onPress={() => void s.home.set(isHome ? null : place.buildingId)}
          />
        </View>
      ) : null}
    </>
  );
  return (
    <GlassSurface level="strong" strong style={{ maxHeight, opacity: ready ? 1 : 0 }} contentStyle={{ maxHeight, padding: allScrolls ? space.sm : space.lg }}>
      <ScrollView ref={scroll} style={styles.shrink} persistentScrollbar>
        <Text style={type.title3} onLayout={allScrolls ? undefined : (e) => setName(e.nativeEvent.layout.height)}>{place.label}</Text>
        {allScrolls && !place.stops ? <View style={styles.underName}>{buttons}</View> : null}
        {place.subtitle !== null ? (
          <Text style={type.subhead} color="labelSecondary">
            {place.subtitle}
          </Text>
        ) : null}
        {/* Unmounted on another tab, so it stops asking there and never shows old times on the way back. */}
        {place.stops !== undefined && focused ? (
          <View style={styles.buses}>
            <NextBuses key={place.label} stops={place.stops} />
          </View>
        ) : null}
        {allScrolls && place.stops ? buttons : null}
        {detail.length > 0 ? (
          <Text style={type.subhead} color="labelSecondary">
            {detail.join(' · ')}
          </Text>
        ) : null}
        {guide?.note != null ? <Text style={[type.subhead, styles.line, styles.strong]}>{guide.note}</Text> : null}
        {lines.map((line, i) => (
          <Text key={i} style={[type.subhead, styles.line]}>
            {line}
          </Text>
        ))}
        {isRoom(place) && place.roomKnown !== false ? (
          <Text style={[type.footnote, styles.line]} color="labelSecondary">
            {guide === null ? 'Not checked on foot yet.' : checkedText(guide)}
          </Text>
        ) : null}
        {place.roomKnown === false ? (
          <View style={[styles.line, styles.row]}>
            <Icon name="warning_amber_rounded" color={c.statusTightFill} />
            <Text style={[type.subhead, styles.shrink]}>
              This room is not on the building&apos;s list, so the pin marks the building.
            </Text>
          </View>
        ) : null}
        {place.room !== null && place.roomKnown === true ? <RoomFeedback room={roomPlaceId(place.buildingId, place.room)} /> : null}
      </ScrollView>
      {allScrolls ? null : buttons}
    </GlassSurface>
  );
}

/** The saved home, one tap from the map, or a nudge to save one (`_HomeChip`). */
function HomeChip({ onChoose }: { onChoose: (p: Place) => void }) {
  const s = useServices();
  const snackbar = useSnackbar();
  const inset = useFloatingBarInset();
  const home = s.housing().byId(useStore(s.home));
  return (
    <ActionChip
      icon="home_outlined"
      label={home === null ? 'Set your home' : `Home · ${home.short ?? home.name}`}
      onPress={() => {
        if (home !== null) {
          onChoose(placeFromHousing(home));
          return;
        }
        snackbar.show({
          message: 'Search your dorm or apartment, like "C9 Apt 2" or "Casa Primera", then tap Set as home.',
          inset,
        });
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  veil: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: space.md },
  results: { marginTop: space.xs, borderRadius: radii.xl, borderWidth: 1, overflow: 'hidden', boxShadow: elevation.raised, flexShrink: 1 },
  message: { padding: space.md },
  start: { alignSelf: 'flex-start' },
  chips: { marginTop: space.xs + chipInset, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  bottom: { position: 'absolute', left: 0, right: 0 },
  card: { paddingBottom: space.sm },
  shrink: { flexShrink: 1 },
  line: { marginTop: space.xs },
  strong: { fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  buttons: { marginTop: space.sm },
  underName: { marginBottom: space.xs },
  buses: { marginTop: space.sm },
});
