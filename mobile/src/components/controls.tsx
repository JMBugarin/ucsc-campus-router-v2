import { useState, type ReactNode } from 'react';
import {
  Platform,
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

import { IconButton, useTooltip } from '@/components/buttons';
import { startOfText } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { Icon, type IconName } from '@/components/icon';
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { inputText, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const pressedOverlay = (pressed: boolean, color: string) =>
  pressed && Platform.OS !== 'android' ? { backgroundColor: withAlpha(color, 0.1) } : null;

/**
 * A pill button on glass (`GlassButton`). [prominent] is the accent-tinted one; a solid prominent button
 * (`FilledButton`) is what goes inside a glass card, where glass is not stacked.
 */
export function GlassButton({
  label,
  onPress,
  icon,
  prominent = false,
  expand = false,
}: {
  label: string;
  onPress: (() => void) | null;
  icon?: IconName;
  prominent?: boolean;
  expand?: boolean;
}) {
  const { colors: c } = useTheme();
  const color = prominent ? c.accentOnFill : c.accentText;
  const enabled = onPress !== null;
  return (
    <GlassSurface level="small" prominent={prominent} radius={radii.pill} style={{ alignSelf: expand ? 'stretch' : 'center' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !enabled }}
        disabled={!enabled}
        onPress={onPress ?? undefined}
        android_ripple={{ color: withAlpha(color, 0.2) }}
        style={({ pressed }) => [styles.glassButton, pressedOverlay(pressed, color)]}>
        {icon !== undefined ? <Icon name={icon} color={color} /> : null}
        <NativeText style={[type.headline, styles.centered, { color }]}>{label}</NativeText>
      </Pressable>
    </GlassSurface>
  );
}

/** A round glass button with an icon, such as the buttons beside a large title (`GlassIconButton`). */
export function GlassIconButton({
  icon,
  tooltip,
  onPress,
  size = 50,
}: {
  icon: IconName;
  tooltip: string;
  onPress: (() => void) | null;
  size?: number;
}) {
  const { colors: c } = useTheme();
  const { show, bubble } = useTooltip(tooltip);
  const enabled = onPress !== null;
  return (
    <View>
      <GlassSurface level="small" radius={size / 2} style={{ width: size, height: size }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tooltip}
          accessibilityState={{ disabled: !enabled }}
          disabled={!enabled}
          onPress={onPress ?? undefined}
          onLongPress={show}
          android_ripple={{ color: withAlpha(c.accentText, 0.2), borderless: true, radius: size / 2 }}
          style={({ pressed }) => [styles.round, { borderRadius: size / 2 }, pressedOverlay(pressed, c.accentText)]}>
          <Icon name={icon} color={c.accentText} />
        </Pressable>
      </GlassSurface>
      {bubble}
    </View>
  );
}

/** The search field on glass: a magnifier, the text, and a clear button once there is text (`GlassSearchField`). */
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
    <GlassSurface level="small" radius={radii.pill} contentStyle={styles.search}>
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
        selectionColor={c.accentText}
        cursorColor={c.accentText}
        style={[inputText, styles.searchInput, { color: c.labelPrimary }]}
      />
      {value.length > 0 ? (
        <IconButton icon="cancel" tooltip="Clear search" color={c.labelSecondary} onPress={onClear} />
      ) : (
        <View style={styles.searchEnd} />
      )}
    </GlassSurface>
  );
}

export type ModeOption<T> = { value: T; label: string; icon: IconName };

/** A segmented control on glass. The selected segment is the accent; each segment is at least 44 pt. */
export function ModeSelector<T>({
  options,
  selected,
  onSelected,
}: {
  options: readonly ModeOption<T>[];
  selected: T | null;
  onSelected: (value: T) => void;
}) {
  const { colors: c } = useTheme();
  return (
    <GlassSurface level="small" radius={radii.pill} contentStyle={styles.modes}>
      {options.map((o) => {
        const on = o.value === selected;
        const color = on ? c.accentOnFill : c.labelPrimary;
        return (
          <Pressable
            key={o.label}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelected(o.value)}
            android_ripple={{ color: withAlpha(color, 0.2) }}
            style={({ pressed }) => [styles.mode, on && { backgroundColor: c.accentFill }, !on && pressedOverlay(pressed, color)]}>
            <Icon name={o.icon} color={color} />
            <NativeText style={[type.subhead, { color }]}>{o.label}</NativeText>
          </Pressable>
        );
      })}
    </GlassSurface>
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

/** Two controls side by side, or one above the other once the text is large enough that they would not fit (`TwoUp`). */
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
  glassButton: {
    minHeight: 50,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    overflow: 'hidden',
  },
  centered: { textAlign: 'center', flexShrink: 1 },
  round: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  search: { minHeight: 50, flexDirection: 'row', alignItems: 'center' },
  searchStart: { paddingStart: space.md, paddingEnd: space.xs },
  searchInput: { flex: 1, paddingVertical: space.sm },
  searchEnd: { width: space.md },
  modes: { flexDirection: 'row', padding: space.xxs },
  mode: {
    flex: 1,
    minHeight: 44,
    padding: space.xs,
    borderRadius: radii.pill,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xxs,
    overflow: 'hidden',
  },
  measure: { position: 'absolute', top: 0, left: 0, width: 10000, flexDirection: 'row', alignItems: 'flex-start', opacity: 0 },
  natural: { flexShrink: 0 },
  line: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  column: { gap: 8 },
});
