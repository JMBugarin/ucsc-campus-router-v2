import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useReduceMotion } from '@/theme/accessibility';
import { useTheme } from '@/theme/use-theme';

function useLoop(duration: number, easing: (t: number) => number) {
  const [run] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(run, { toValue: 1, duration, easing, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [run, duration, easing]);
  return run;
}

const soft = Easing.inOut(Easing.ease);

/** A bar that moves while something loads. It has no label, so a screen reader passes over it. */
export function LinearProgress({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  const [width, setWidth] = useState(0);
  const run = useLoop(1800, soft);
  const bar = width * 0.4;
  return (
    <View testID="linear-progress" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.track, { backgroundColor: c.fillPress }, style]}>
      <Animated.View
        style={[
          styles.bar,
          {
            width: bar,
            backgroundColor: c.accentFill,
            transform: [{ translateX: run.interpolate({ inputRange: [0, 1], outputRange: [-bar, width] }) }],
          },
        ]}
      />
    </View>
  );
}

/** A ring that turns while a page or a picture loads. It turns slowly with Reduce Motion. */
export function Spinner({ size = 28 }: { size?: number }) {
  const { colors: c } = useTheme();
  const run = useLoop(useReduceMotion() ? 2400 : 800, Easing.linear);
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: size / 9,
        borderColor: c.separator,
        borderTopColor: c.accentFill,
        transform: [{ rotate: run.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
      }}
    />
  );
}

const styles = StyleSheet.create({
  track: { height: 6, borderRadius: 3, overflow: 'hidden', alignSelf: 'stretch' },
  bar: { height: 6, borderRadius: 3 },
});
