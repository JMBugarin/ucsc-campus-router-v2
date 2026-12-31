import { usePathname } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OutlinedButton, TextButton } from '@/components/buttons';
import { GlassSearchField } from '@/components/controls';
import type { IconName } from '@/components/icon';
import { PanelPage, usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { tabPaths } from '@/features/navigation/tabs';
import type { Place } from '@/features/search/place';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { clock12 } from '@/lib/format';
import { pacificTime } from '@/lib/time/pacific';
import { space } from '@/theme/scale';

import { walkTarget } from './directions';
import { useOpenDirections } from './go-buttons';
import { foregroundWatch, MyLocation } from './location';
import { modes, type Directions, type Mode, type Start } from './planner';

const labels: Record<Mode, { label: string; icon: IconName }> = {
  walk: { label: 'Walk', icon: 'walk' },
  bus: { label: 'Bus', icon: 'transit' },
};

function time(ms: number) {
  const t = pacificTime(ms);
  return clock12(t.hour, t.minute);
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
  const { route, from, to, mode, busy } = session;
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
  return (
    <PanelPage title="Directions" onBack={() => s.directions.close()}>
      <Text variant="labelLarge">To {to.label}</Text>
      {session.arrived ? <Text accessibilityRole="alert">You’ve arrived</Text> : from ? <>
        {following && route && <Text accessibilityLiveRegion="polite" variant="labelLarge">
          {busy ? 'Updating route…' : 'Now · ' + route.steps[session.step ?? 0]?.text}
        </Text>}
        {session.lost && <Text accessibilityRole="alert">Location unavailable. Following stopped.</Text>}
        {session.live && (following || (route && !busy)) && <OutlinedButton label={following ? 'Stop following' : 'Follow route'}
          onPress={() => s.directions.follow(!following)} />}
        <TextButton label={'From ' + from.label + ' · Change'} onPress={() => s.directions.changeStart()} />
        {(following ? session.rough : from.rough) && <Text accessibilityLiveRegion="polite">Your location is rough</Text>}
        <View key={fontScale} style={styles.modes}>
          {modes.map((way) => (
            <OutlinedButton key={way} style={styles.mode} label={labels[way].label} selected={mode === way} icon={mode === way ? 'check' : labels[way].icon}
              onPress={busy || session.options?.[way] ? () => save(s.directions.choose(way)) : null} />
          ))}
        </View>
        {!busy && !session.options?.bus && <Text color="labelSecondary">{session.options?.busSavesNothing ? 'No bus saves walking here' : 'No buses running'}{session.options?.nextBus
          ? ' · Next ' + new Date(session.options.nextBus).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' })
          : ''}</Text>}
        {route ? <>
          <Text accessibilityLiveRegion="polite">{Math.max(1, Math.round((route.arrive - route.leave) / 60000))} min · Leave {time(route.leave)} · Arrive {time(route.arrive)}</Text>
          {route.steps.map((step, i) => <Text key={i}>{i + 1}. {step.departs ? time(step.departs) + ' · ' : ''}{step.text}</Text>)}
        </> : <Text>{busy ? 'Planning…' : 'No route found'}</Text>}
      </> : <>
        <Text>Start from</Text>
        <MyLocation auto={!session.choosing} onStart={target => start(target, true)} />
        {home && home.point.metresTo(to.point) > 0 && <OutlinedButton label="Home" onPress={() => start({ label: home.name, point: home.point })} />}
        <GlassSearchField value={query} onChangeText={setQuery} onClear={() => setQuery('')} onFocus={() => show('full')} />
        {query.trim() && results(query.trim(), choose)}
      </>}
      <TextButton label={Platform.OS === 'android' ? 'Open in Google Maps' : 'Open in Apple Maps'}
        onPress={() => void external[mode](to)} />
    </PanelPage>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs },
  mode: { flexGrow: 1 },
});
