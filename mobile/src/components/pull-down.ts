import { useState } from 'react';
import { Animated, PanResponder } from 'react-native';

/** Points per millisecond. A quicker pull closes from any distance. */
const fling = 0.7;

/** Lets a finger pull an `Animated.View` down and away: past [distance] points, or with a fling. */
export function usePullDown(distance: number, onAway: () => void) {
  const [translateY] = useState(() => new Animated.Value(0));
  const back = () => Animated.timing(translateY, { toValue: 0, duration: 150, useNativeDriver: true }).start();
  const { panHandlers } = PanResponder.create({
    // Inside a `Modal` the native host claims a touch that nothing claims at its start.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 4 && dy > Math.abs(dx),
    onPanResponderMove: (_, { dy }) => translateY.setValue(Math.max(0, dy)),
    onPanResponderRelease: (_, { dy, vy }) => {
      if (dy > distance || (dy > 0 && vy > fling)) onAway();
      else back();
    },
    onPanResponderTerminate: back,
  });
  return { panHandlers, transform: [{ translateY }] };
}
