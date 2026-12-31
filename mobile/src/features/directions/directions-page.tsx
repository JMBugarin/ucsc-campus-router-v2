import { usePathname } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassSearchField } from '@/components/controls';
import { Icon, type IconName } from '@/components/icon';
import { PanelPage, usePanel } from '@/components/panel';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { canDriveTo, LotOptions, lotTarget } from '@/features/driving/lot-options';
import { tabPaths } from '@/features/navigation/tabs';
import type { Place } from '@/features/search/place';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { timeText } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import type { Route } from '../../../../web/src/routing/itinerary';
import { walkTarget } from './directions';
import { useOpenDirections } from './go-buttons';
import { foregroundWatch, MyLocation } from './location';
import { modes, type Directions, type Mode, type Start } from './planner';

const labels: Record<Mode, { label: string; icon: IconName }> = {
  walk: { label: 'Walk', icon: 'walk' },
  bus: { label: 'Bus', icon: 'transit' },
  drive: { label: 'Drive', icon: 'car' },
};

/** The parts of a trip, one below the other. [now] is the one that the student is at. */
function Steps({ route, now }: { route: Route; now?: number }) {
  const { colors: c } = useTheme();
  const car = 'drive' in route;
  return (
    <Card style={styles.steps}>
      {route.steps.map((step, i) => {
        const [title, ...more] = step.text.split(' · ');
        return (
          <View key={i} accessible style={[styles.step, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.separator }]}>
            <Icon name={!step.color ? 'walk' : car ? 'car' : 'transit'} size={18} color={i === now ? c.accentLine : c.labelSecondary} />
            <View style={styles.stepText}>
              <Text variant={i === now ? 'labelLarge' : undefined}>{title}</Text>
              {step.departs || more.length > 0 ? (
                <Text variant="labelMedium" color="labelSecondary">{[step.departs && timeText(step.departs), ...more].filter(Boolean).join(' · ')}</Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </Card>
  );
}

/** Where to start, and then the ways from there. [results] lists the places for a search. */
export function DirectionsPage({ session, results }: {
  session: NonNullable<Directions['state']>;
  results: (query: string, onChoose: (p: Place) => void) => ReactNode;
}) {
  const s = useServices();
  const { show } = usePanel();
  const { fontScale } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const home = s.housing().byId(useStore(s.home));
  const save = useSaveSetting();
  const { route, from, to, mode, busy, options } = session;
  const drive = mode === 'drive' ? options?.drive : undefined;
  const external = useOpenDirections();
  const visible = usePathname() === tabPaths.map;
  const following = visible && session.following;
  useEffect(() => {
    if (following) return foregroundWatch(true, fix => s.directions.update(fix), () => s.directions.follow(false, true));
  }, [following, s]);
  const start = (target: Start, live = false) => {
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
  const lots = options?.drives && !(mode === 'bus' && route) ? <LotOptions plan={options.drives} chosen={drive} /> : null;
  return (
    <PanelPage title="Directions" onBack={() => s.directions.close()}>
      <Text variant="labelLarge">To {to.label}</Text>
      {session.arrived ? <Text accessibilityRole="alert">You’ve arrived</Text> : from ? <>
        {following && route && <Text accessibilityLiveRegion="polite" variant="labelLarge">
          {busy ? 'Updating route…' : 'Now · ' + route.steps[session.step ?? 0]?.text}
        </Text>}
        {session.lost && <Text accessibilityRole="alert">Location unavailable. Following stopped.</Text>}
        <TextButton label={'From ' + from.label + ' · Change'} onPress={() => s.directions.changeStart()} style={styles.from} />
        {(following ? session.rough : from.rough) && <Text accessibilityLiveRegion="polite">Your location is rough</Text>}
        <View key={fontScale} style={styles.modes}>
          {modes.map((way) => (
            <OutlinedButton key={way} style={styles.mode} label={labels[way].label} selected={mode === way} icon={mode === way ? 'check' : labels[way].icon}
              onPress={busy || options?.[way] || (way === 'drive' && !options?.drives) ? () => save(s.directions.choose(way, s.clock())) : null} />
          ))}
        </View>
        {!busy && !options?.bus && <Text color="labelSecondary">{options?.busSavesNothing ? 'No bus helps on this trip' : 'No buses running'}{options?.nextBus
          ? ' · Next ' + new Date(options.nextBus).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' })
          : ''}</Text>}
        {session.driveFailed && <Text accessibilityRole="alert">The roads did not load. Tap Drive to try again.</Text>}
        {route ? <>
          <View accessible accessibilityLiveRegion="polite" style={styles.summary}>
            <Text variant="displayMedium">{Math.max(1, Math.round((route.arrive - route.leave) / 60000))} min</Text>
            <Text color="labelSecondary">Leave {timeText(route.leave)} · Arrive {timeText(route.arrive)}</Text>
          </View>
          {session.live && drive && !busy && canDriveTo(drive) && <FilledButton label="Start driving" icon="car" onPress={() => {
            s.driving.begin(to, drive);
            show('half');
          }} />}
          {session.live && mode !== 'drive' && (following
            ? <OutlinedButton label="Stop following" onPress={() => s.directions.follow(false)} />
            : !busy && <FilledButton label="Follow route" icon="route" onPress={() => s.directions.follow(true)} />)}
          {lots}
          <Steps route={route} now={following ? session.step ?? 0 : undefined} />
        </> : <>
          {lots}
          <Text>{busy ? 'Planning…' : 'No route found'}</Text>
        </>}
      </> : <>
        <Text>Start from</Text>
        <MyLocation auto={!session.choosing} onStart={target => start(target, true)} />
        {home && home.point.metresTo(to.point) > 0 && <OutlinedButton label="Home" onPress={() => start({ label: home.name, point: home.point })} />}
        <GlassSearchField value={query} onChangeText={setQuery} onClear={() => setQuery('')} onFocus={() => show('full')} />
        {query.trim() && results(query.trim(), choose)}
      </>}
      <TextButton label={Platform.OS === 'android' ? 'Open in Google Maps' : 'Open in Apple Maps'}
        onPress={() => void external[mode](drive ? lotTarget(drive.lot) : to)} />
    </PanelPage>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs },
  mode: { flexGrow: 1 },
  from: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  steps: { paddingVertical: 0, paddingHorizontal: space.sm },
  summary: { marginTop: space.xs, marginBottom: space.xs },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  stepText: { flex: 1 },
});
