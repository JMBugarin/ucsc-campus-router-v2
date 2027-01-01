import { usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassSearchField } from '@/components/controls';
import { Icon, type IconName } from '@/components/icon';
import { Dialog, dialogTextStyle, useOverlay } from '@/components/overlay';
import { PanelPage, usePanel } from '@/components/panel';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { lotTarget, LotCards } from '@/features/driving/lot-options';
import { tabPaths } from '@/features/navigation/tabs';
import { homeTarget, walkTarget } from '@/features/directions/directions';
import type { Place } from '@/features/search/place';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { timeText } from '@/lib/time/pacific';
import { radii, space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { driveDistance } from '../../../../web/src/routing/distances';
import type { Options, Route } from '../../../../web/src/routing/itinerary';
import { useOpenDirections } from './go-buttons';
import { findPosition, foregroundWatch, MyLocation, startAt } from './location';
import type { Directions, Mode, Start } from './planner';
import { minutesText, ModeBar, RouteCard, timesAt } from './route-cards';
import { AllSteps, stepIcon, stepText } from './steps';

type Session = NonNullable<Directions['state']>;

/** What a card says under its times. */
function linesOf(mode: Mode, options: Options): string[] {
  const ride = options.bus?.steps.find((step) => step.bus);
  if (mode === 'bus' && ride) return [`Bus ${ride.bus} at ${timeText(ride.departs!)} from ${ride.stop}`];
  if (mode !== 'bike' || !options.bike) return [];
  const { rack, walkSeconds } = options.bike;
  return [rack ? `Bike rack ${minutesText(walkSeconds * 1000)} from the door` : 'No bike rack nearby'];
}

function End({ icon, label, onPress, name }: { icon: IconName; label: string; name: string; onPress?: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={name} disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [styles.end, pressed && { backgroundColor: c.fillPress }]}>
      <Icon name={icon} size={20} color={onPress ? c.accentLine : c.danger} />
      <Text variant="labelLarge" style={styles.grow}>{label}</Text>
      {onPress && <Icon name="chevron" size={18} color={c.labelTertiary} />}
    </Pressable>
  );
}

/** Says once for each trip that the bike has no rack at its end, until the student turns that off. */
function useNoRackNotice(session: Session, visible: boolean) {
  const { directions } = useServices();
  const { open } = useOverlay();
  const save = useSaveSetting();
  const told = useRef('');
  const { mode, options, busy, to } = session;
  const missing = visible && !busy && mode === 'bike' && !!options?.bike && !options.bike.rack;
  const tell = useEffectEvent(async () => {
    if (told.current === to.label || !directions.warnsNoRack) return;
    told.current = to.label;
    const never = await open<boolean>((close) => (
      <Dialog title="No bike rack nearby" onDismiss={() => close()} actions={<>
        <TextButton label="Don’t show again" onPress={() => close(true)} />
        <FilledButton label="OK" onPress={() => close()} />
      </>}>
        <Text style={dialogTextStyle}>We don’t know of a bike rack within a 5-minute walk of {to.label}. The route goes to the door.</Text>
      </Dialog>
    ));
    if (never) save(directions.stopNoRackWarning());
  });
  useEffect(() => {
    if (missing) void tell();
  }, [missing]);
}

/** Keeps the times true while the page is open. A trip from where the phone is starts from its new position. */
function useFreshTimes(visible: boolean, session: Session) {
  const { directions, clock, now } = useServices();
  const minute = useStore(now);
  const late = directions.left(Math.max(minute, clock()));
  const bus = visible && session.mode === 'bus' && !session.following && !late ? session.route : undefined;
  useEffect(() => {
    if (!bus) return;
    const timer = setTimeout(() => now.refresh(), Math.max(0, bus.leave + 1 - clock()));
    return () => clearTimeout(timer);
  }, [bus, clock, now]);
  useEffect(() => {
    if (!visible || !directions.stale(clock())) return;
    if (!directions.state?.live) return directions.refresh(clock());
    return findPosition((fix) => directions.refresh(clock(), startAt(fix) ?? undefined));
  }, [visible, minute, late, directions, clock]);
  return { now: minute, late };
}

/** Where to start, and then the ways from there. [results] lists the places for a search. */
export function DirectionsPage({ session, results }: {
  session: Session;
  results: (query: string, onChoose: (p: Place) => void) => ReactNode;
}) {
  const s = useServices();
  const { show } = usePanel();
  const { colors: c } = useTheme();
  const [query, setQuery] = useState('');
  const home = s.housing().byId(useStore(s.home));
  const save = useSaveSetting();
  const { route, from, to, mode, busy, options, live } = session;
  const external = useOpenDirections();
  const visible = usePathname() === tabPaths.map;
  const following = visible && session.following;
  const { now, late } = useFreshTimes(visible, session);
  useNoRackNotice(session, visible);
  useEffect(() => {
    if (following) return foregroundWatch(true, fix => s.directions.update(fix), () => s.directions.follow(false, true));
  }, [following, s]);
  if (session.following && route) return <Following session={session} route={route} now={now} />;

  const start = (target: Start, isLive = false) => {
    Keyboard.dismiss();
    setQuery('');
    s.directions.start(target, s.clock(), isLive);
    show('half');
  };
  const choose = (p: Place) => {
    const target = s.campus().buildings.has(p.buildingId) ? walkTarget(s.campus(), p.query) : null;
    if (target) start(target);
    else if (p.point) start({ label: p.label, point: p.point });
  };
  const nextBus = !busy && !options?.bus && (options?.busSavesNothing ? 'No bus helps on this trip' : 'No buses running') + (options?.nextBus
    ? ' · Next ' + new Date(options.nextBus).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' })
    : '');
  const facts = mode === 'bike' && options?.bike ? [driveDistance(options.bike.metres)] : [];
  return (
    <PanelPage title="Directions" actions={<IconButton icon="close" tooltip="Close" onPress={() => s.directions.close()} />}>
      {session.arrived ? <Text accessibilityRole="alert">You’ve arrived at {to.label}</Text> : from ? <>
        <ModeBar mode={mode} onChoose={(way) => save(s.directions.choose(way, s.clock()))}
          can={(way) => busy || !!options?.[way] || (way === 'drive' && !options?.drives) || (way === 'bike' && options?.bike === undefined)} />
        <Card style={styles.ends}>
          <End icon="locate" label={from.label} name={`From ${from.label}. Change`} onPress={() => s.directions.changeStart()} />
          <View style={[styles.line, { backgroundColor: c.separator }]} />
          <End icon="pin" label={to.label} name={`To ${to.label}`} />
        </Card>
        {session.lost && <Text accessibilityRole="alert">Location unavailable. The route ended.</Text>}
        {from.rough && <Text accessibilityLiveRegion="polite">Your location is rough</Text>}
        {session.driveFailed && <Text accessibilityRole="alert">The roads did not load. Tap Drive to try again.</Text>}
        {mode === 'drive' && options?.drives
          ? <LotCards plan={options.drives} chosen={options.drive} now={now} onGo={live && !busy ? (drive) => {
              s.driving.begin(to, drive);
              show('half');
            } : undefined} />
          : route && !late ? <RouteCard route={route} mode={mode} now={now} facts={facts} lines={linesOf(mode, options!)}
              onGo={live && !busy ? () => s.directions.go(s.clock()) : undefined} />
          : <Text>{busy || route ? 'Planning…' : 'No route found'}</Text>}
        {nextBus && mode !== 'drive' && mode !== 'bike' && <Text variant="bodySmall">{nextBus}</Text>}
        {/* Nobody is led along a route from elsewhere, so its steps are here to read. */}
        {!live && route && !late && <AllSteps key={mode} route={route} mode={mode} />}
      </> : <>
        <Text variant="labelLarge">To {to.label}</Text>
        <Text>Start from</Text>
        <MyLocation auto={!session.choosing} onStart={target => start(target, true)} />
        {home && home.point.metresTo(to.point) > 0 && <OutlinedButton label="Home" onPress={() => start(homeTarget(home.name, home.point, home.area))} />}
        <GlassSearchField value={query} onChangeText={setQuery} onClear={() => setQuery('')} onFocus={() => show('full')} />
        {query.trim() && results(query.trim(), choose)}
      </>}
      <TextButton label={Platform.OS === 'android' ? 'Open in Google Maps' : 'Open in Apple Maps'}
        onPress={() => void external[mode](mode === 'drive' && options?.drive && to.ownParking === undefined && !to.lot ? lotTarget(options.drive.lot) : to)} />
    </PanelPage>
  );
}

/** The panel on the way: what to do now, when it ends, and the rest behind a button. */
function Following({ session, route, now }: { session: Session; route: Route; now: number }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const { mode, busy, rough, to, step = 0 } = session;
  const at = route.steps[step]!;
  const { title, more } = stepText(at);
  const arrive = Math.max(now, mode === 'bus' ? timesAt(route, mode, now).arrive : route.arrive);
  return (
    <PanelPage title={`${minutesText(arrive - now)} · ${timeText(arrive)}`} actions={<OutlinedButton label="End" accessibilityLabel="End route" onPress={() => s.directions.follow(false)} />}>
      <View accessible accessibilityLiveRegion="polite" style={styles.now}>
        <Icon name={busy ? 'locate' : stepIcon(at, mode)} size={36} color={c.labelPrimary} />
        <View style={styles.grow}>
          <Text variant="titleLarge">{busy ? 'Updating route…' : title}</Text>
          {!busy && more !== '' && <Text color="labelSecondary">{more}</Text>}
        </View>
      </View>
      {rough && <Text accessibilityLiveRegion="polite">Your location is rough</Text>}
      <Text color="labelSecondary">To {to.label}</Text>
      <AllSteps route={route} mode={mode} now={step} />
    </PanelPage>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  ends: { marginBottom: space.xs },
  end: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: space.tapMin, paddingHorizontal: space.sm, paddingVertical: space.xxs, borderRadius: radii.card },
  line: { height: StyleSheet.hairlineWidth, marginStart: 44 },
  now: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
});
