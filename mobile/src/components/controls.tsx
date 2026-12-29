import { useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { disabledOpacity, IconButton, useTooltip } from '@/components/buttons';
import { startOfText } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { Icon, type IconName } from '@/components/icon';
import { useReduceMotion } from '@/theme/accessibility';
import { edge, motion, radii, space } from '@/theme/scale';
import { inputText, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** An icon on a face of its own: a fill in the panel, glass over the map. */
export function GlassIconButton({ icon, tooltip, onPress }: { icon: IconName; tooltip: string; onPress: (() => void) | null }) {
  const { colors: c } = useTheme();
  const { show, bubble } = useTooltip(tooltip);
  const enabled = onPress !== null;
  return (
    <View style={!enabled && styles.disabled}>
      <GlassSurface elevation="raised" radius={radii.control} style={styles.iconFace}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tooltip}
          accessibilityState={{ disabled: !enabled }}
          disabled={!enabled}
          onPress={onPress ?? undefined}
          onLongPress={show}
          style={({ pressed }) => [styles.iconTouch, pressed && { backgroundColor: c.fillPress }]}>
          <Icon name={icon} color={c.labelPrimary} />
        </Pressable>
      </GlassSurface>
      {bubble}
    </View>
  );
}

/** The search field: a magnifier, the text, and a clear button once there is text. */
export function GlassSearchField({
  value,
  onChangeText,
  onClear,
  placeholder = 'Search a room or building',
  autoFocus,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onClear: () => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  return (
    <GlassSurface elevation="raised" radius={radii.card} contentStyle={styles.search}>
      <View style={styles.searchStart}>
        <Icon name="search" color={c.labelSecondary} />
      </View>
      <TextInput
        // An iPhone keeps the height of a filled field when the text size changes, so the field starts again.
        key={fontScale}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.labelSecondary}
        returnKeyType="search"
        autoFocus={autoFocus}
        selection={startOfText(focused || autoFocus === true)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={c.accentFill}
        cursorColor={c.accentFill}
        style={[inputText, styles.searchInput, { color: c.labelPrimary }]}
      />
      {value.length > 0 ? (
        <IconButton icon="close" tooltip="Clear search" color={c.labelSecondary} onPress={onClear} />
      ) : (
        <View style={styles.searchEnd} />
      )}
      {focused ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.focused, edge(c.accentLine, 1.5)]} /> : null}
    </GlassSurface>
  );
}

export type Segment<T> = { value: T; label: string; icon?: IconName };

const segmentInset = 2;

/** One choice of a few, on one line. The thumb slides to the chosen one. */
export function SegmentedControl<T>({
  options,
  selected,
  onSelected,
}: {
  options: readonly Segment<T>[];
  selected: T | null;
  onSelected: (value: T) => void;
}) {
  const { colors: c } = useTheme();
  const still = useReduceMotion();
  const [width, setWidth] = useState(0);
  const at = options.findIndex((o) => o.value === selected);
  const step = (width - 2 * segmentInset) / options.length;
  const [place] = useState(() => new Animated.Value(at));
  useEffect(() => {
    if (at >= 0) Animated.timing(place, { toValue: at, duration: still ? 0 : motion.base, easing: motion.ease, useNativeDriver: true }).start();
  }, [at, place, still]);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.segments, { backgroundColor: c.fill }, edge(c.separator)]}>
      {width > 0 && at >= 0 ? (
        <Animated.View
          style={[
            styles.thumb,
            { width: step, backgroundColor: c.thumb, transform: [{ translateX: Animated.multiply(place, step) }] },
            edge(c.thumbEdge),
          ]}
        />
      ) : null}
      {options.map((o) => {
        const on = o.value === selected;
        const color = on ? c.labelPrimary : c.labelSecondary;
        return (
          <Pressable
            key={o.label}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelected(o.value)}
            style={({ pressed }) => [styles.segment, pressed && !on && { backgroundColor: c.fill }]}>
            {o.icon === undefined ? null : <Icon name={o.icon} size={20} color={color} />}
            <NativeText maxFontSizeMultiplier={2} style={[type.subhead, styles.segmentText, { color }]}>{o.label}</NativeText>
          </Pressable>
        );
      })}
    </View>
  );
}

type Box = { width: number; height: number };
type Rect = { left: number; top: number; width: number; height: number };

/**
 * Where `SideBySide` puts its two children in [width]: on one line, the primary taking the room the secondary leaves,
 * both centred on the line; or one above the other at full width when their natural widths do not fit.
 */
export function sideBySideLayout(
  width: number,
  primary: Box,
  secondary: Box,
  gap: number,
  rtl = false,
): { stacked: boolean; primary: Rect; secondary: Rect } {
  if (primary.width + gap + secondary.width > width) {
    return {
      stacked: true,
      primary: { left: 0, top: 0, width, height: primary.height },
      secondary: { left: 0, top: primary.height + gap, width, height: secondary.height },
    };
  }
  const first = width - gap - secondary.width;
  const height = Math.max(primary.height, secondary.height);
  return {
    stacked: false,
    primary: { left: rtl ? secondary.width + gap : 0, top: (height - primary.height) / 2, width: first, height: primary.height },
    secondary: { left: rtl ? 0 : first + gap, top: (height - secondary.height) / 2, ...secondary },
  };
}

/**
 * [primary] and [secondary] on one line, the primary taking the room that is left; or one above the other at full
 * width when they would not fit on one line, as with large text on a small phone. Their natural widths come from a
 * hidden copy that a screen reader and taps never reach.
 */
export function SideBySide({ primary, secondary, gap = space.xs, onHeight }: {
  primary: ReactNode;
  secondary: ReactNode;
  gap?: number;
  onHeight?: (height: number) => void;
}) {
  const [width, setWidth] = useState<number | null>(null);
  const [natural, setNatural] = useState<{ primary?: number; secondary?: number }>({});
  const measure = (key: 'primary' | 'secondary') => (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setNatural((before) => (before[key] === w ? before : { ...before, [key]: w }));
  };
  const known = width !== null && natural.primary !== undefined && natural.secondary !== undefined;
  const stacked =
    known && sideBySideLayout(width, { width: natural.primary!, height: 0 }, { width: natural.secondary!, height: 0 }, gap).stacked;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View
        testID="side-by-side-measure"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measure}>
        <View style={styles.natural} onLayout={measure('primary')}>
          {primary}
        </View>
        <View style={styles.natural} onLayout={measure('secondary')}>
          {secondary}
        </View>
      </View>
      <View
        key={onHeight && known ? 'measured' : 'row'}
        testID="side-by-side"
        onLayout={known && onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined}
        style={stacked ? { gap } : [styles.line, { gap }]}>
        <View style={stacked ? null : styles.grow}>{primary}</View>
        <View>{secondary}</View>
      </View>
    </View>
  );
}

/** Two controls side by side, or one above the other once the text is large enough that they would not fit. */
export function TwoUp({ first, second, style }: { first: ReactNode; second?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { fontScale } = useWindowDimensions();
  const column = 14 * fontScale > 21;
  const items = second === undefined || second === null ? [first] : [first, second];
  return (
    // Yoga takes the heights from the column for widths in the row unless the views are new.
    <View key={String(column)} testID={column ? 'two-up-column' : 'two-up-row'} style={[column ? styles.column : styles.row, style]}>
      {items.map((item, i) => (
        <View key={i} style={column ? null : styles.grow}>
          {item}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  disabled: { opacity: disabledOpacity },
  iconFace: { width: space.tapMin, height: space.tapMin },
  iconTouch: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control },
  search: { minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  searchStart: { paddingStart: space.sm, paddingEnd: space.xs },
  searchInput: { flex: 1, paddingVertical: space.sm },
  searchEnd: { width: space.sm },
  focused: { borderRadius: radii.card },
  segments: { flexDirection: 'row', padding: segmentInset, borderRadius: radii.pill },
  thumb: { position: 'absolute', top: segmentInset, bottom: segmentInset, left: segmentInset, borderRadius: radii.pill },
  segment: {
    flex: 1,
    minHeight: space.tapMin,
    padding: space.xxs,
    borderRadius: radii.pill,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    alignContent: 'center',
    gap: 5,
  },
  segmentText: { fontWeight: '600' },
  measure: { position: 'absolute', top: 0, left: 0, width: 10000, flexDirection: 'row', alignItems: 'flex-start', opacity: 0 },
  natural: { flexShrink: 0 },
  line: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  column: { gap: space.xs },
});
