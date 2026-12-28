import { Pressable, StyleSheet, Text as NativeText, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

export type TabDestination = { label: string; icon: IconName };

/** The height of the tab bar without the space under it. */
export const tabBarHeight = 56;

/** The tabs of the app. Each one is a tab for a screen reader. Its text grows with the phone's text size up to 1.2 times. */
export function TabBar({
  destinations,
  selectedIndex,
  onSelected,
}: {
  destinations: readonly TabDestination[];
  selectedIndex: number;
  onSelected: (index: number) => void;
}) {
  const { colors: c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={styles.row}>
      {destinations.map((d, i) => {
        const selected = i === selectedIndex;
        return (
          <Pressable
            key={d.label}
            accessibilityRole="tab"
            accessibilityLabel={d.label}
            accessibilityState={{ selected }}
            onPress={() => onSelected(i)}
            style={styles.destination}>
            {({ pressed }) => (
              <>
                <View
                  // Android would create this view only once it has a color, and then without its round corners.
                  collapsable={false}
                  style={[styles.indicator, selected ? { backgroundColor: c.accentTint } : pressed && { backgroundColor: c.fillPress }]}>
                  <Icon name={d.icon} color={selected ? c.accentFill : c.labelSecondary} />
                </View>
                <NativeText maxFontSizeMultiplier={1.2} numberOfLines={1} style={[type.caption, styles.label, { color: selected ? c.labelPrimary : c.labelSecondary }]}>
                  {d.label}
                </NativeText>
              </>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: tabBarHeight, flexDirection: 'row', paddingHorizontal: space.xxs },
  destination: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  indicator: { width: 56, height: 28, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  label: { fontWeight: '600' },
});
