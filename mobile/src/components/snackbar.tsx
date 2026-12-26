import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, PanResponder, Platform, Pressable, StyleSheet, Text as NativeText } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

export type SnackbarRequest = {
  message: string;
  /** A message with an action stays until it is used, swiped down or replaced. */
  action?: { label: string; onPress: () => void };
  /** Without an action: four seconds unless the screen asks for longer. */
  durationMs?: number;
  /** How far the floating tab bar reaches up (`useFloatingBarInset`), so the message floats above it. */
  inset?: number;
};

type Shown = SnackbarRequest & { id: number };

/** How far, in points, or how fast, in points per millisecond, a swipe down has to be to send the message away. */
const swipeAway = 28;
const swipeSpeed = 0.7;

type Snackbars = { show: (request: SnackbarRequest) => void; hide: () => void };

const Context = createContext<Snackbars | null>(null);

/** Shows one floating message at a time, as Flutter's `ScaffoldMessenger` does: a new one replaces the current one. */
export function SnackbarHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const next = useRef(0);
  const show = useCallback((request: SnackbarRequest) => {
    next.current += 1;
    setShown({ ...request, id: next.current });
  }, []);
  const hide = useCallback(() => setShown(null), []);
  const value = useMemo(() => ({ show, hide }), [show, hide]);
  return (
    <Context.Provider value={value}>
      {children}
      {shown !== null ? <Snackbar key={shown.id} shown={shown} onDone={hide} /> : null}
    </Context.Provider>
  );
}

export function useSnackbar(): Snackbars {
  const snackbars = useContext(Context);
  if (snackbars === null) throw new Error('useSnackbar needs a SnackbarHost');
  return snackbars;
}

function Snackbar({ shown, onDone }: { shown: Shown; onDone: () => void }) {
  const { colors: c } = useTheme();
  const safe = useSafeAreaInsets();
  const [opacity] = useState(() => new Animated.Value(0));
  const [pulled] = useState(() => new Animated.Value(0));
  const [swipe] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 4 && dy > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => pulled.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > swipeAway || vy > swipeSpeed) onDone();
        else Animated.timing(pulled, { toValue: 0, duration: 150, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => pulled.setValue(0),
    }),
  );
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(shown.message);
  }, [opacity, shown.message]);
  const stays = shown.action !== undefined;
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(onDone, shown.durationMs ?? 4000);
    return () => clearTimeout(timer);
  }, [stays, onDone, shown.durationMs]);
  const bottom = Math.max(shown.inset ?? 0, safe.bottom) + space.sm;
  return (
    <Animated.View
      {...swipe.panHandlers}
      accessibilityLiveRegion="polite"
      onAccessibilityEscape={onDone}
      style={[styles.snackbar, { bottom, opacity, transform: [{ translateY: pulled }], backgroundColor: c.inverseSurface }]}>
      <NativeText style={[type.subhead, styles.message, { color: c.onInverseSurface }]}>{shown.message}</NativeText>
      {shown.action !== undefined ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            shown.action!.onPress();
            onDone();
          }}
          android_ripple={{ color: withAlpha(c.inverseAccentText, 0.2) }}
          style={({ pressed }) => [styles.action, pressed && Platform.OS !== 'android' && { backgroundColor: withAlpha(c.inverseAccentText, 0.1) }]}>
          <NativeText style={[type.headline, { color: c.inverseAccentText }]}>{shown.action.label}</NativeText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  snackbar: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    minHeight: 48,
    borderRadius: radii.md,
    paddingStart: space.md,
    paddingEnd: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    boxShadow: '0px 3px 8px rgba(0, 0, 0, 0.3)',
  },
  message: { flex: 1, paddingVertical: 14 },
  action: { minHeight: space.tapMin, minWidth: space.tapMin, paddingHorizontal: space.xs, justifyContent: 'center', borderRadius: radii.pill },
});
