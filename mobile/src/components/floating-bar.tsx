import { createContext, useContext } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { isTight } from '@/components/keyboard';
import { withAlpha } from '@/theme/colors';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

/** The height the tab bar takes at the default text size, margins included (`GlassTabBar.height`). */
export const tabBarHeight = 66;

/** Where the floating tab bar sits for a phone's bottom safe area, and how far it reaches up from the bottom. */
export function tabBarPlacement(safeBottom: number): { barBottom: number; inset: number } {
  const barBottom = Math.max(safeBottom, space.sm);
  return { barBottom, inset: tabBarHeight + barBottom + space.sm };
}

/**
 * The same above the keyboard, which keeps the small margin the way the Flutter app's resized body did. In landscape
 * the bar stays behind the keyboard, because above it there is only room for the search results.
 */
export function floatingBarLayout(safeBottom: number, keyboard: number, height: number): { barBottom: number; inset: number } {
  if (keyboard <= 0) return tabBarPlacement(safeBottom);
  if (isTight(height, keyboard)) return { ...tabBarPlacement(safeBottom), inset: keyboard + space.sm };
  const barBottom = keyboard + space.sm;
  return { barBottom, inset: barBottom + tabBarHeight + space.sm };
}

const Inset = createContext(0);

/** How far the floating tab bar reaches up from the bottom, so a list can scroll beneath it and still end clear of it. */
export const FloatingBarInset = Inset.Provider;

export const useFloatingBarInset = (): number => useContext(Inset);

/**
 * The soft edge under the floating bar: list text fades out into the canvas colour instead of running behind the tab
 * labels. It takes no taps.
 */
export function ScrollEdgeFade({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundImage: `linear-gradient(to bottom, ${withAlpha(c.bgCanvas, 0)} 0%, ${withAlpha(c.bgCanvas, 0.94)} 60%, ${c.bgCanvas} 100%)`,
        },
        style,
      ]}
    />
  );
}
