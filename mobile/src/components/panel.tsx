import { BlurView } from 'expo-blur';
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { IconButton } from '@/components/buttons';
import { GlassSurface } from '@/components/glass';
import { Grabber, sheetCorner } from '@/components/grabber';
import { useKeyboardHeight, useShownField } from '@/components/keyboard';
import { detents, grabberHeight, headerGap, nearestDetent, nextDetent, panelLayout, type Detent, type PanelLayout } from '@/components/panel-layout';
import { useSnackbarFloor } from '@/components/snackbar';
import { SpokenHeading, Text } from '@/components/text';
import { useGlassOn, useReduceMotion } from '@/theme/accessibility';
import { motion, radii, space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

type PanelState = {
  layout: PanelLayout;
  detent: Detent;
  /** Moves the panel to another height. */
  show: (detent: Detent) => void;
  height: SharedValue<number>;
  keyboard: number;
  /** Ends a drag at [at], the height that it moves to. */
  release: (at: number) => void;
};

const Context = createContext<PanelState | null>(null);

export const usePanel = (): PanelState => {
  const panel = useContext(Context);
  if (panel === null) throw new Error('A page needs a Panel around it');
  return panel;
};

const ease = Easing.bezier(0.22, 0.61, 0.36, 1);
/** How far a swipe goes on after the finger leaves, in seconds of its speed. */
const throwTime = 0.2;

const names: Record<Detent, string> = { peek: 'Low', half: 'Half', full: 'Full' };

/**
 * The glass panel over the map: a sheet with three heights on an upright phone, and a side panel on a wide or low
 * screen. [children] are its pages and end in a [PanelBar]. [behind] fills the window under it.
 */
export function Panel({
  detent,
  onDetent,
  behind,
  children,
}: {
  detent: Detent;
  onDetent: (detent: Detent) => void;
  behind?: ReactNode;
  children: ReactNode;
}) {
  const { colors: c } = useTheme();
  const window = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const still = useReduceMotion();
  const keyboard = useKeyboardHeight();
  const [typing, setTyping] = useState(false);
  // A dialog has a keyboard of its own, which must not move the panel under it.
  const layout = panelLayout(window, safe, typing ? keyboard : 0);
  const shown = typing && keyboard > 0 ? 'full' : detent;
  const to = layout.heights[shown];
  const height = useSharedValue(to);
  const bottom = useSharedValue(layout.bottom);
  // A low panel shows little more than its head, so a message goes over it and not into it.
  useSnackbarFloor(shown === 'peek' && !layout.side ? layout.bottom + to : layout.clear);

  const move = (animated: boolean) => {
    const go = (value: number) => (animated && !still ? withTiming(value, { duration: motion.slow, easing: ease }) : value);
    height.set(go(to));
    bottom.set(go(layout.bottom));
  };
  const size = `${window.width}x${window.height}`;
  const lastSize = useRef(size);
  const follow = useEffectEvent(() => {
    move(lastSize.current === size);
    lastSize.current = size;
  });
  useEffect(() => follow(), [to, layout.bottom, size]);

  const release = (at: number) => {
    const next = nearestDetent(layout.heights, at);
    if (typing) Keyboard.dismiss();
    if (next === shown) move(true);
    onDetent(next);
  };
  const place = useAnimatedStyle(() => ({ height: height.get(), bottom: bottom.get() }));
  const corner = layout.side ? radii.panel : sheetCorner(typing ? keyboard : 0, safe.bottom);
  const shape = { borderRadius: radii.panel, borderBottomLeftRadius: corner, borderBottomRightRadius: corner };
  return (
    <Context.Provider value={{ layout, detent: shown, show: onDetent, height, keyboard, release }}>
      <View style={[styles.window, { backgroundColor: c.land, minWidth: window.fontScale }]}>
        {behind}
        <Animated.View
          testID="panel"
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          style={[styles.panel, { left: layout.left, width: layout.width }, place]}>
          <GlassSurface radius={{ top: radii.panel, bottom: corner }} style={styles.fill} contentStyle={[styles.content, shape]}>
            {layout.side ? <View style={styles.sideTop} /> : <Handle />}
            {children}
          </GlassSurface>
        </Animated.View>
      </View>
    </Context.Provider>
  );
}

/** The grabber: a tap goes to the next height, and a screen reader hears the height and changes it by swipes. */
function Handle() {
  const { detent, show } = usePanel();
  const go = (next: Detent | undefined) => {
    if (next === undefined) return;
    // An open keyboard would hold the panel at its full height.
    Keyboard.dismiss();
    show(next);
  };
  return (
    <DragArea name="grabber">
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Panel height"
        accessibilityValue={{ text: names[detent] }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) => go(detents[detents.indexOf(detent) + (nativeEvent.actionName === 'increment' ? 1 : -1)])}
        hitSlop={{ top: space.sm, bottom: space.xxs }}
        onPress={() => go(nextDetent(detent))}
        style={styles.handle}>
        <Grabber />
      </Pressable>
    </DragArea>
  );
}

/** A part of the panel that a finger can drag to change the height, such as the head of a page. The buttons in it still work. */
export function DragArea({ name, children }: { name: string; children: ReactNode }) {
  const { layout, height, release } = usePanel();
  const start = useSharedValue(0);
  const { peek, full } = layout.heights;
  const pan = usePanGesture({
    testID: `panel-${name}`,
    enabled: !layout.side,
    activeOffsetY: [-6, 6],
    onActivate: ({ translationY }) => {
      'worklet';
      start.set(height.get() + translationY);
    },
    onUpdate: ({ translationY }) => {
      'worklet';
      height.set(Math.min(full, Math.max(peek, start.get() - translationY)));
    },
    onDeactivate: ({ velocityY }) => {
      'worklet';
      scheduleOnRN(release, height.get() - velocityY * throwTime);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}

/**
 * A page in the panel: its title with [actions] beside it, then [children] in a list that scrolls behind the tab bar and
 * ends clear of it. [onBack] puts a back button before the title. [head] takes the place of that row, and then only a
 * screen reader finds the title. A field in use stays in view.
 */
export function PanelPage({ title, actions, onBack, head, children }: {
  title: string;
  actions?: ReactNode;
  onBack?: () => void;
  head?: ReactNode;
  children: ReactNode;
}) {
  const { layout, keyboard } = usePanel();
  const { covered } = layout;
  const { fontScale } = useWindowDimensions();
  const { view } = useShownField(keyboard, covered);
  return (
    // An iPhone lays a page out in a new text size only when a style in it changes, so its least width does.
    <View style={[styles.fill, { minWidth: fontScale }]}>
      <DragArea name="header">
        {head === undefined ? (
          <View style={styles.header}>
            {onBack === undefined ? null : <IconButton icon="back" tooltip="Back" onPress={onBack} />}
            <Text accessibilityRole="header" variant="displayMedium" style={[styles.grow, onBack === undefined && styles.indent]}>
              {title}
            </Text>
            {actions}
          </View>
        ) : (
          <View style={styles.head}>
            <SpokenHeading>{title}</SpokenHeading>
            {head}
          </View>
        )}
      </DragArea>
      <ScrollView
        {...view}
        keyboardShouldPersistTaps="handled"
        scrollIndicatorInsets={{ bottom: covered }}
        style={styles.fill}
        contentContainerStyle={[styles.list, { paddingBottom: covered + space.sm }]}>
        {children}
      </ScrollView>
    </View>
  );
}

/** The bottom edge of the panel, for the tab bar. The pages scroll behind it. A keyboard takes its place. */
export function PanelBar({ children }: { children: ReactNode }) {
  const { layout } = usePanel();
  const { colors: c } = useTheme();
  const glass = useGlassOn();
  if (layout.bar === 0) return null;
  return (
    <View style={[styles.bar, { paddingBottom: layout.barPad }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.veil, { borderTopColor: c.separator }]}>
        {glass ? <BlurView intensity={40} tint="systemUltraThinMaterial" style={StyleSheet.absoluteFill} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: glass ? c.glassBottom : c.solidBottom }]} />
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1 },
  panel: { position: 'absolute' },
  fill: { flex: 1 },
  grow: { flex: 1 },
  content: { flex: 1, overflow: 'hidden' },
  sideTop: { height: space.sm },
  handle: { height: grabberHeight, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: space.tapMin, marginBottom: headerGap, paddingHorizontal: space.xs },
  head: { marginBottom: headerGap, paddingHorizontal: space.xs },
  indent: { marginStart: space.xxs },
  list: { paddingHorizontal: space.sm },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  veil: { borderTopWidth: StyleSheet.hairlineWidth },
});
