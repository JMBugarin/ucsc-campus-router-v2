import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text as NativeText, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnouncement } from '@/components/announcement';
import { GlassSurface } from '@/components/glass';
import { usePullDown } from '@/components/pull-down';
import { useReduceMotion } from '@/theme/accessibility';
import { edge, motion, radii, space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

export type SnackbarRequest = {
  message: string;
  /** A message with an action stays until it is used, swiped down or replaced. */
  action?: { label: string; onPress: () => void };
  /** Without an action: four seconds unless the screen asks for longer. */
  durationMs?: number;
};

type Shown = SnackbarRequest & { id: number };

/** How far down, in points, a pull sends the message away. */
const swipeAway = 28;

type Snackbars = { show: (request: SnackbarRequest) => void; hide: () => void; setFloor: (height: number) => void };

const Context = createContext<Snackbars | null>(null);

/** Shows one message at a time above everything: a new one replaces the current one. */
export function SnackbarHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [floor, setFloor] = useState(0);
  const next = useRef(0);
  const show = useCallback((request: SnackbarRequest) => {
    next.current += 1;
    setShown({ ...request, id: next.current });
  }, []);
  const hide = useCallback(() => setShown(null), []);
  const value = useMemo(() => ({ show, hide, setFloor }), [show, hide]);
  return (
    <Context.Provider value={value}>
      {children}
      {shown !== null ? <Snackbar key={shown.id} shown={shown} floor={floor} onDone={hide} /> : null}
    </Context.Provider>
  );
}

export function useSnackbar(): Snackbars {
  const snackbars = useContext(Context);
  if (snackbars === null) throw new Error('useSnackbar needs a SnackbarHost');
  return snackbars;
}

/** Keeps messages above what reaches up to [height] from the bottom of the window, also while it changes. */
export function useSnackbarFloor(height: number) {
  const { setFloor } = useSnackbar();
  useEffect(() => {
    setFloor(height);
    return () => setFloor(0);
  }, [setFloor, height]);
}

function Snackbar({ shown, floor, onDone }: { shown: Shown; floor: number; onDone: () => void }) {
  const { colors: c } = useTheme();
  const safe = useSafeAreaInsets();
  const still = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  const { panHandlers, transform } = usePullDown(swipeAway, onDone);
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: still ? 0 : motion.base, easing: motion.ease, useNativeDriver: true }).start();
  }, [opacity, still]);
  useAnnouncement(shown.message);
  const stays = shown.action !== undefined;
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(onDone, shown.durationMs ?? 4000);
    return () => clearTimeout(timer);
  }, [stays, onDone, shown.durationMs]);
  // Large text leaves the message no room beside the action.
  const stacked = useWindowDimensions().fontScale > 1.5 && shown.action !== undefined;
  const bottom = Math.max(floor, safe.bottom) + space.sm;
  // TalkBack has no escape gesture, so what it can focus here offers this.
  const dismissable = { accessibilityActions: [{ name: 'dismiss', label: 'Dismiss' }], onAccessibilityAction: onDone };
  return (
    <Animated.View
      {...panHandlers}
      accessibilityLiveRegion="polite"
      onAccessibilityEscape={onDone}
      style={[styles.place, { left: safe.left + space.md, right: safe.right + space.md, bottom, opacity, transform }]}>
      <GlassSurface strong radius={radii.sheet} contentStyle={[styles.bar, stacked && styles.stack]}>
        <NativeText {...dismissable} style={[type.subhead, styles.message, stacked ? styles.above : styles.beside, { color: c.labelPrimary }]}>{shown.message}</NativeText>
        {shown.action !== undefined ? (
          <Pressable
            {...dismissable}
            accessibilityRole="button"
            onPress={() => {
              shown.action!.onPress();
              onDone();
            }}
            style={({ pressed }) => [styles.action, { backgroundColor: pressed ? c.fillPress : c.fill }, edge(c.separator)]}>
            <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]}>{shown.action.label}</NativeText>
          </Pressable>
        ) : null}
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute' },
  bar: { minHeight: 52, paddingStart: space.md, paddingEnd: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  stack: { flexDirection: 'column', alignItems: 'flex-end', gap: 0, paddingBottom: space.xs },
  message: { fontWeight: '600', paddingVertical: 14 },
  beside: { flex: 1 },
  above: { alignSelf: 'stretch' },
  action: { minHeight: space.tapMin, minWidth: space.tapMin, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radii.control },
});
