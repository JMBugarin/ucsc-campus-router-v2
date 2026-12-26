import { Platform, Pressable, StyleSheet, Text as NativeText, View } from 'react-native';

import { GlassSurface } from '@/components/glass';
import { tabBarHeight } from '@/components/floating-bar';
import { Icon, type IconName } from '@/components/icon';
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

export type TabDestination = { label: string; icon: IconName; selectedIcon: IconName };

/**
 * The floating tab bar (`GlassTabBar`): a glass capsule around Material navigation destinations. Each one is a tab
 * for a screen reader. Label text grows with the phone's text size up to 1.2 times, as in the Flutter app.
 */
export function GlassTabBar({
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
    <GlassSurface radius={radii.pill} style={styles.bar} contentStyle={styles.inside}>
      <View accessibilityRole="tablist" style={styles.row}>
        {destinations.map((d, i) => {
          const selected = i === selectedIndex;
          const color = selected ? c.accentText : c.labelSecondary;
          return (
            <Pressable
              key={d.label}
              accessibilityRole="tab"
              accessibilityLabel={d.label}
              accessibilityState={{ selected }}
              onPress={() => onSelected(i)}
              android_ripple={{ color: withAlpha(color, 0.2), borderless: true, radius: 32 }}
              style={styles.destination}>
              {({ pressed }) => (
                <>
                  <View
                    // Android would create this view only once it has a colour, and then without its round corners.
                    collapsable={false}
                    style={[
                      styles.indicator,
                      selected && { backgroundColor: c.accentTint },
                      pressed && !selected && Platform.OS !== 'android' && { backgroundColor: withAlpha(color, 0.1) },
                    ]}>
                    <Icon name={selected ? d.selectedIcon : d.icon} color={color} />
                  </View>
                  <NativeText maxFontSizeMultiplier={1.2} numberOfLines={1} style={[type.caption, { color }]}>
                    {d.label}
                  </NativeText>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  bar: { height: tabBarHeight },
  inside: { padding: space.xxs },
  row: { flex: 1, flexDirection: 'row' },
  destination: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  indicator: { width: 64, height: 32, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
});
