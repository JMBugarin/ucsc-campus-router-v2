import { useOpenDirections } from '@/features/directions/go-buttons';
import { Shortcuts, useFloatingShortcuts } from '@/features/directions/shortcuts';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { foregroundWatch, MyLocation } from '@/features/directions/location';
import { walkTarget, type WalkTarget } from '@/features/directions/directions';
import type { Directions } from '@/features/directions/planner';
import { clock12 } from '@/lib/format';
import { pacificTime } from '@/lib/time/pacific';
import { usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Banner } from '@/components/banner';
import { OutlinedButton, TextButton } from '@/components/buttons';
import { GlassSearchField, SideBySide } from '@/components/controls';
import { chipInset, FilterChip } from '@/components/fields';
import { DragArea, PanelPage, usePanel } from '@/components/panel';
import { headerGap } from '@/components/panel-layout';
import { ListRow } from '@/components/rows';
import { SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { MissingRoom } from '@/features/feedback/room-feedback';
import { tabPaths } from '@/features/navigation/tabs';
import { placeFromHousing, placeFromStop, type Place } from '@/features/search/place';
import { categoryColors, type Category } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { CATEGORY_LABEL } from '../../../../web/src/design/tokens';
import { kindIcon, kindLine, kindOf, placesIn, popularPlaces, searchMapPlaces } from './campus-places';
import { PlacePage } from './place-page';

type Results =
  | { kind: 'loading' }
  | { kind: 'error' }
  /** [others] are the places that only the map knows. */
  | { kind: 'ready'; places: readonly Place[]; others: readonly Place[] };

/**
 * Results for [query] as typed, with no delay: the search runs on the phone. Bus stops and the places of the map come
 * last, and only here: a class is never at one.
 */
function useResults(query: string, origin: boolean): { results: Results; retry: () => void } {
  const s = useServices();
  const { search, busStops } = s;
  const [attempt, setAttempt] = useState(0);
  const [reply, setReply] = useState<{ query: string; attempt: number; results: Results }>();
  useEffect(() => {
    if (query === '') return;
    let active = true;
    const finish = (results: Results) => active && setReply({ query, attempt, results });
    search.search(query).then(
      (places) => {
        // Two letters start a word of nearly every stop.
        const short = query.length < 3;
        const stops = busStops === null || short ? [] : busStops().search(query, busStops().all.length);
        finish({
          kind: 'ready',
          places: [...places, ...stops.map(([stop]) => placeFromStop(stop))],
          others: short ? [] : [
            ...searchMapPlaces(s, query),
            ...(origin ? placesIn(s, 'transit').filter(p =>
              !stops.some(([stop]) => stop.id === p.buildingId) && p.label.toLowerCase().includes(query.toLowerCase())) : []),
          ],
        });
      },
      () => finish({ kind: 'error' }),
    );
    return () => {
      active = false;
    };
  }, [s, search, busStops, query, attempt, origin]);
  const results: Results = reply?.query === query && reply.attempt === attempt ? reply.results : { kind: 'loading' };
  return { results, retry: () => setAttempt((n) => n + 1) };
}

/**
 * The Map page in the panel: the search field, and under it the chosen place, the results, the places of a category, or
 * where to start. No schedule is needed.
 */
export function MapScreen() {
  const s = useServices();
  const { show, layout } = usePanel();
  const { fontScale } = useWindowDimensions();
  const place = useStore(s.focusedPlace);
  const route = useStore(s.directions);
  const floating = useFloatingShortcuts();
  const { text, category } = useStore(s.mapSearch);
  const query = text.trim();
  const page = usePathname() === tabPaths.map;

  const search = (next: string) => {
    s.mapSearch.type(next);
    if (place !== null) s.focusedPlace.clear();
    if (next.trim() !== '') show('full');
  };
  const choose = (chosen: Place) => {
    Keyboard.dismiss();
    s.focusedPlace.choose(chosen);
  };
  const pick = (next: Category | null) => {
    Keyboard.dismiss();
    s.mapSearch.pick(next);
  };

  const back = useEffectEvent(() => {
    if (route) {
      s.directions.close();
      return true;
    }
    if (place !== null) {
      s.focusedPlace.clear();
      return true;
    }
    if (text === '' && category === null) return false;
    s.mapSearch.clear();
    show('peek');
    return true;
  });
  useEffect(() => {
    if (!page) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => back());
    return () => subscription.remove();
  }, [page]);

  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => list.current?.scrollTo({ y: 0, animated: false }), [query, category]);

  if (route) return <DirectionsPage session={route} />;

  // Above a keyboard that covers the panel, there is room for the results only.
  const chips = query === '' || layout.bar > 0 || layout.covered === 0;
  return (
    // An iPhone lays a page out in a new text size only when a style in it changes, so its least width does.
    <View style={[styles.fill, { minWidth: fontScale }]}>
      <DragArea name="header">
        <View style={styles.search}>
          <GlassSearchField value={text} onChangeText={search} onClear={() => search('')} onFocus={() => show('full')} />
        </View>
      </DragArea>
      {place === null ? null : <PlacePage key={place.label} place={place} onBack={() => s.focusedPlace.clear()} />}
      {/* It stays mounted behind a place, so that the way back leads to the same row. */}
      <ScrollView
        ref={list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollIndicatorInsets={{ bottom: layout.covered }}
        style={place === null ? styles.fill : styles.gone}
        contentContainerStyle={{ paddingBottom: layout.covered + space.sm }}>
        {!query && !category && !floating && <View style={styles.search}><Shortcuts /></View>}
        {chips ? <Chips selected={category} onPick={pick} /> : null}
        <View style={styles.list}>
          {query !== '' ? (
            <SearchResults query={query} onChoose={choose} />
          ) : category !== null ? (
            <CategoryPlaces category={category} onChoose={choose} />
          ) : (
            <Start onChoose={choose} onSearch={search} onPick={pick} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const categories = (Object.keys(categoryColors) as Category[]).filter((c) => c !== 'room');

/** The kinds of places. A chip that is on lists its places and hides the others from the map. */
function Chips({ selected, onPick }: { selected: Category | null; onPick: (category: Category | null) => void }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel="Categories"
      contentContainerStyle={styles.chips}>
      {categories.map((c) => (
        <FilterChip key={c} icon={kindIcon(c)} label={CATEGORY_LABEL[c]} selected={selected === c} onPress={() => onPick(selected === c ? null : c)} />
      ))}
    </ScrollView>
  );
}

function PlaceRows({ places, onChoose }: { places: readonly Place[]; onChoose: (p: Place) => void }) {
  return places.map((p, i) => {
    const unlisted = p.roomKnown === false;
    const kind = kindOf(p);
    return (
      <ListRow
        key={`${i}|${p.label}`}
        icon={kindIcon(kind)}
        category={kind}
        title={p.label}
        subtitle={unlisted ? "Not on the building's room list" : kindLine(p)}
        flagged={unlisted}
        onPress={() => onChoose(p)}
      />
    );
  });
}

/** Nothing typed and no category: the saved home, the popular places and the bus stops. */
function Start({ onChoose, onSearch, onPick }: { onChoose: (p: Place) => void; onSearch: (text: string) => void; onPick: (c: Category) => void }) {
  const s = useServices();
  const home = s.housing().byId(useStore(s.home));
  const popular = useMemo(() => popularPlaces(s), [s]);
  return (
    <>
      <Section title="Home">
        {home === null ? (
          <ListRow
            icon="home"
            category="housing"
            title="Set your home"
            subtitle="Pick your dorm or apartment, then tap Set as home"
            onPress={() => onPick('housing')}
          />
        ) : (
          <ListRow
            icon="home"
            category="housing"
            title="Your home"
            subtitle={`${home.short ?? home.name} · ${home.area}`}
            onPress={() => onChoose(placeFromHousing(home))}
          />
        )}
      </Section>
      <Section title="Popular">
        <PlaceRows places={popular} onChoose={onChoose} />
      </Section>
      {s.busStops === null ? null : (
        <Section title="Getting around">
          <ListRow
            icon="transit"
            category="transit"
            title="Bus stops"
            subtitle="The next METRO buses at each stop"
            onPress={() => onSearch('Bus stops')}
          />
        </Section>
      )}
    </>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View>
    <SectionLabel>{title}</SectionLabel>
    {children}
  </View>
);

/** The places of one kind. Homes are under the name of their college or area. */
function CategoryPlaces({ category, onChoose }: { category: Category; onChoose: (p: Place) => void }) {
  const s = useServices();
  const places = useMemo(() => placesIn(s, category), [s, category]);
  if (category !== 'housing') return <PlaceRows places={places} onChoose={onChoose} />;
  const areas = new Map<string, Place[]>();
  for (const p of places) areas.set(p.buildingName, [...(areas.get(p.buildingName) ?? []), p]);
  return [...areas].map(([area, homes]) => (
    <Section key={area} title={area}>
      <PlaceRows places={homes} onChoose={onChoose} />
    </Section>
  ));
}

/** A number names a room, so only a room, a home, a stop or a parking lot answers it. Anything answers a query without one. */
const roomMissing = (query: string, places: readonly Place[], others: readonly Place[]) =>
  others.length === 0 &&
  (/\d/.test(query) ? !places.some((p) => p.roomKnown === true || p.isHousing || p.stops !== undefined) : places.length === 0);

function SearchResults({ query, onChoose, origin = false }: { query: string; origin?: boolean; onChoose: (p: Place) => void }) {
  const { results, retry } = useResults(query, origin);
  if (results.kind === 'loading') return null;
  if (results.kind === 'error') {
    return (
      <Banner tone="danger" title="Search failed. Try again." style={styles.message}>
        <TextButton label="Try again" onPress={retry} style={styles.retry} />
      </Banner>
    );
  }
  const { places, others } = results;
  return (
    <>
      {places.length + others.length === 0 ? (
        <Banner tone="warning" title="No match" style={styles.message}>
          <Text style={type.subhead}>Try the building name and room, like &quot;Kresge 3201&quot;.</Text>
        </Banner>
      ) : (
        <PlaceRows places={[...places, ...others]} onChoose={onChoose} />
      )}
      {roomMissing(query, places, others) ? <MissingRoom query={query} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  gone: { display: 'none' },
  search: { paddingHorizontal: space.sm, marginBottom: headerGap },
  chips: { gap: 6, paddingHorizontal: space.sm, paddingVertical: chipInset },
  list: { paddingHorizontal: space.xs },
  message: { margin: space.xxs },
  retry: { alignSelf: 'flex-start', marginStart: -14 },
});

function time(ms: number) {
  const t = pacificTime(ms);
  return clock12(t.hour, t.minute);
}

function DirectionsPage({ session }: { session: NonNullable<Directions['state']> }) {
  const s = useServices();
  const { show } = usePanel();
  const [query, setQuery] = useState('');
  const home = s.housing().byId(useStore(s.home));
  const save = useSaveSetting();
  const { route, from, to, mode, busy } = session;
  const external = useOpenDirections();
  const visible = usePathname() === tabPaths.map;
  const following = visible && session.following;
  useEffect(() => {
    if (following) return foregroundWatch(true, fix => s.directions.update(fix), () => s.directions.follow(false, true));
  }, [following, s]);
  const start = (target: WalkTarget, live = false) => {
    Keyboard.dismiss();
    setQuery('');
    s.directions.start(target, s.clock(), live);
    show('half');
  };
  const choose = (p: Place) => {
    const target = s.campus().buildings.has(p.buildingId) ? walkTarget(s.campus(), p.query) : null;
    if (target) start(target);
    else if (p.point) start({ label: p.label, point: p.point });
  };
  return (
    <PanelPage title="Directions" onBack={() => s.directions.close()}>
      <Text variant="labelLarge">To {to.label}</Text>
      {session.arrived ? <Text accessibilityRole="alert">You’ve arrived</Text> : from ? <>
        {following && route && <Text accessibilityLiveRegion="polite" variant="labelLarge">
          {busy ? 'Updating route…' : 'Now · ' + route.steps[session.step ?? 0]?.text}
        </Text>}
        {session.lost && <Text accessibilityRole="alert">Location unavailable. Following stopped.</Text>}
        {session.live && route && !busy && <OutlinedButton label={following ? 'Stop following' : 'Follow route'}
          onPress={() => s.directions.follow(!following)} />}
        <TextButton label={'From ' + from.label + ' · Change'} onPress={() => s.directions.open(to)} />
        <SideBySide primary={<OutlinedButton label={mode === 'walk' ? '✓ Walk' : 'Walk'} onPress={session.options?.walk ? () => save(s.directions.choose('walk')) : null} />}
          secondary={<OutlinedButton label={mode === 'bus' ? '✓ Bus' : 'Bus'} onPress={session.options?.bus ? () => save(s.directions.choose('bus')) : null} />} />
        {!busy && !session.options?.bus && <Text color="labelSecondary">{session.options?.busSavesNothing ? 'No bus saves walking here' : 'No buses running'}{session.options?.nextBus
          ? ' · Next ' + new Date(session.options.nextBus).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' })
          : ''}</Text>}
        {route ? <>
          <Text accessibilityLiveRegion="polite">{Math.max(1, Math.round((route.arrive - route.leave) / 60000))} min · Leave {time(route.leave)} · Arrive {time(route.arrive)}</Text>
          {route.steps.map((step, i) => <Text key={i}>{i + 1}. {step.departs ? time(step.departs) + ' · ' : ''}{step.text}</Text>)}
        </> : <Text>{busy ? 'Planning…' : 'No route found'}</Text>}
      </> : <>
        <Text>Start from</Text>
        <MyLocation onStart={target => start(target, true)} />
        {home && <OutlinedButton label="Home" onPress={() => start({ label: home.name, point: home.point })} />}
        <GlassSearchField value={query} onChangeText={setQuery} onClear={() => setQuery('')} onFocus={() => show('full')} />
        {query.trim() && <SearchResults origin query={query.trim()} onChoose={choose} />}
      </>}
      <TextButton label={Platform.OS === 'android' ? 'Open in Google Maps' : 'Open in Apple Maps'}
        onPress={() => void external[mode](to)} />
    </PanelPage>
  );
}
