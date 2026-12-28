import { Tabs, useSegments } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useState } from 'react';
import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Panel, PanelBar } from '@/components/panel';
import type { Detent } from '@/components/panel-layout';
import { TabBar, type TabDestination } from '@/components/tab-bar';
import { MapScreen } from '@/features/map/map-screen';

type TabRoute = 'index' | '(today)' | 'schedule' | 'settings';

const destinations: Record<TabRoute, TabDestination> = {
  index: { label: 'Map', icon: 'map' },
  '(today)': { label: 'Today', icon: 'today' },
  schedule: { label: 'Schedule', icon: 'calendar' },
  settings: { label: 'Settings', icon: 'settings' },
};

/**
 * The map, and over it the panel with the pages and the tab bar. Each tab keeps the height that the student gave it. Large
 * text starts with the full height, because half of the screen shows only a few words of it.
 */
export default function TabsLayout() {
  const [, tab = 'index'] = useSegments() as [string, TabRoute?];
  const large = useWindowDimensions().fontScale > 1.5;
  const [heights, setHeights] = useState<Record<TabRoute, Detent>>({ index: 'bar', '(today)': large ? 'full' : 'half', schedule: 'full', settings: 'full' });
  return (
    <Panel detent={heights[tab]} onDetent={(detent) => setHeights((all) => ({ ...all, [tab]: detent }))} behind={<MapPlace shown={tab === 'index'} />}>
      <Tabs tabBar={(props) => <PanelTabs {...props} />} screenOptions={{ headerShown: false, lazy: false, sceneStyle: styles.clear }}>
        <Tabs.Screen name="index" options={{ title: 'Map' }} />
        <Tabs.Screen name="(today)" options={{ title: 'Today', popToTopOnBlur: true }} />
        <Tabs.Screen name="schedule" options={{ title: 'Schedule' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>
    </Panel>
  );
}

/** The map page stays mounted behind the other tabs. They show the plain color of the land there. */
function MapPlace({ shown }: { shown: boolean }) {
  return (
    <View
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      pointerEvents={shown ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, { minWidth: useWindowDimensions().fontScale }, !shown && styles.hidden]}>
      <MapScreen />
    </View>
  );
}

function PanelTabs({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const routes = state.routes;
  const select = (index: number) => {
    const route = routes[index];
    if (route === undefined) return;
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
  hidden: { opacity: 0 },
});
