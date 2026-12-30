import { Tabs, useSegments } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useEffect, useEffectEvent, useState } from 'react';
import { Keyboard, StyleSheet, useWindowDimensions } from 'react-native';

import { useServices } from '@/app-services';
import { useOverlay } from '@/components/overlay';
import { Panel, PanelBar } from '@/components/panel';
import type { Detent } from '@/components/panel-layout';
import { TabBar, type TabDestination } from '@/components/tab-bar';
import { MapBehind } from '@/features/map/map-behind';

type TabRoute = 'index' | '(today)' | 'schedule' | 'settings';

const destinations: Record<TabRoute, TabDestination> = {
  index: { label: 'Map', icon: 'map' },
  '(today)': { label: 'Today', icon: 'today' },
  schedule: { label: 'Schedule', icon: 'calendar' },
  settings: { label: 'Settings', icon: 'settings' },
};

/** What the map marks behind each tab. */
const marks = { index: 'place', '(today)': 'classes', schedule: null, settings: null } as const;

/**
 * The map, and over it the panel with the pages and the tab bar. Each tab keeps the height that the student gave it. Large
 * text starts with the full height, because half of the screen shows only a few words of it.
 */
export default function TabsLayout() {
  const { focusedPlace, mapSearch } = useServices();
  const [, tab = 'index'] = useSegments() as [string, TabRoute?];
  const half: Detent = useWindowDimensions().fontScale > 1.5 ? 'full' : 'half';
  const mapHeight = (): Detent => {
    const { text, category } = mapSearch.state;
    if (focusedPlace.state !== null) return half;
    return text !== '' ? 'full' : category !== null ? half : 'peek';
  };
  const [heights, setHeights] = useState<Record<TabRoute, Detent>>(() => ({ index: mapHeight(), '(today)': half, schedule: 'full', settings: half }));
  const setHeight = (of: TabRoute, detent: Detent) => setHeights((all) => ({ ...all, [of]: detent }));
  const placeChanged = useEffectEvent(() => setHeight('index', mapHeight()));
  useEffect(() => focusedPlace.subscribe(() => placeChanged()), [focusedPlace]);
  const categoryChanged = useEffectEvent(() => {
    if (mapSearch.state.category !== null) setHeight('index', half);
  });
  useEffect(() => mapSearch.subscribe(() => categoryChanged()), [mapSearch]);
  return (
    <Panel
      detent={heights[tab]}
      onDetent={(detent) => setHeight(tab, detent)}
      behind={<MapBehind marks={marks[tab]} onMove={() => setHeight(tab, 'peek')} />}>
      <Tabs tabBar={(props) => <PanelTabs {...props} />} screenOptions={{ headerShown: false, lazy: false, sceneStyle: styles.clear }}>
        <Tabs.Screen name="index" options={{ title: 'Map' }} />
        <Tabs.Screen name="(today)" options={{ title: 'Today', popToTopOnBlur: true }} />
        <Tabs.Screen name="schedule" options={{ title: 'Schedule' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>
    </Panel>
  );
}

function PanelTabs({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { covered } = useOverlay();
  const routes = state.routes;
  const select = (index: number) => {
    const route = routes[index];
    // A quick tap can land here before the form that it follows is on the screen.
    if (route === undefined || covered()) return;
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (index === state.index || event.defaultPrevented) return;
    // iOS would open the keyboard again on the way back to a field that kept its focus.
    Keyboard.dismiss();
    navigateToTab(route.key);
  };
  return (
    <PanelBar>
      <TabBar destinations={routes.map((r) => destinations[r.name as TabRoute])} selectedIndex={state.index} onSelected={select} />
    </PanelBar>
  );
}

const styles = StyleSheet.create({
  clear: { backgroundColor: 'transparent' },
});
