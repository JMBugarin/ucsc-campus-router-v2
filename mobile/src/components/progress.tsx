import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/use-theme';

/**
 * Material's indeterminate `LinearProgressIndicator` in the app theme: a 6 pt rounded bar on a separator track. Like
 * Flutter's, it has no label, so a screen reader passes over it.
 */
export function LinearProgress({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  const [width, setWidth] = useState(0);
  const [run] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(run, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [run]);
  const bar = width * 0.4;
  return (
    <View
      testID="linear-progress"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: c.separator }, style]}>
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

/** Material's `CircularProgressIndicator` in the accent colour. */
export function CircularProgress({ size = 'large' }: { size?: 'small' | 'large' }) {
  const { colors: c } = useTheme();
  return <ActivityIndicator size={size} color={c.accentFill} />;
}

const styles = StyleSheet.create({
  track: { height: 6, borderRadius: 3, overflow: 'hidden', alignSelf: 'stretch' },
  bar: { height: 6, borderRadius: 3 },
});
