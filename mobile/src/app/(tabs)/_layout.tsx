import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { floatingBarLayout, FloatingBarInset, ScrollEdgeFade } from '@/components/floating-bar';
import { useKeyboardHeight } from '@/components/keyboard';
import { GlassTabBar, type TabDestination } from '@/components/tab-bar';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

const destinations: Record<string, TabDestination> = {
  index: { label: 'Map', icon: 'map_outlined', selectedIcon: 'map' },
  today: { label: 'Today', icon: 'today_outlined', selectedIcon: 'today' },
  schedule: { label: 'Schedule', icon: 'calendar_month_outlined', selectedIcon: 'calendar_month' },
  settings: { label: 'Settings', icon: 'settings_outlined', selectedIcon: 'settings' },
};

export default function TabsLayout() {
  const { colors: c } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { inset, barBottom } = floatingBarLayout(bottom, useKeyboardHeight(), useWindowDimensions().height);
  return (
    <FloatingBarInset value={inset}>
      <Tabs
        tabBar={(props) => <FloatingTabBar {...props} inset={inset} barBottom={barBottom} />}
        screenOptions={{ headerShown: false, lazy: false, sceneStyle: { backgroundColor: c.bgCanvas } }}>
        <Tabs.Screen name="index" options={{ title: 'Map' }} />
        <Tabs.Screen name="today" options={{ title: 'Today' }} />
        <Tabs.Screen name="schedule" options={{ title: 'Schedule' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>
    </FloatingBarInset>
  );
}

function FloatingTabBar({ state, emitter, navigateToTab, inset, barBottom }: BottomTabBarProps & { inset: number; barBottom: number }) {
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
    <>
      {routes[state.index]?.name !== 'index' && (
        <View pointerEvents="none" style={[styles.fade, { height: inset + space.xl }]}>
          <ScrollEdgeFade />
        </View>
      )}
      <View style={[styles.bar, { bottom: barBottom }]}>
        <GlassTabBar
          destinations={routes.map((r) => destinations[r.name] ?? { label: r.name, icon: 'map_outlined', selectedIcon: 'map' })}
          selectedIndex={state.index}
          onSelected={select}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bar: { position: 'absolute', left: space.md, right: space.md },
});
