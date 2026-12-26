import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text as NativeText, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { withAlpha } from '@/theme/colors';
import { space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** Material's opacity for a pressed state layer, and for disabled content and fills. */
const pressedLayer = 0.1;
const disabledContent = 0.38;
const disabledFill = 0.12;

/** Material's 48 points of touch reach this far past a button of 44. */
export const touchInset = (48 - space.tapMin) / 2;

/** How many times its size a button's label can grow, where it shares a dialog with the content. */
export const LabelLimit = createContext<number | undefined>(undefined);

type ButtonVariant = 'filled' | 'outlined' | 'text';

type ButtonProps = {
  label: string;
  /** Null or missing disables the button. */
  onPress?: (() => void) | null;
  icon?: IconName;
  /** What a screen reader says, when it should differ from the label. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/** A Material button in the app theme: `FilledButton`, `OutlinedButton` or `TextButton`, with an optional icon. */
function MaterialButton({ variant, label, onPress, icon, accessibilityLabel, style }: ButtonProps & { variant: ButtonVariant }) {
  const { colors: c } = useTheme();
  const limit = useContext(LabelLimit);
  const enabled = typeof onPress === 'function';
  const foreground = enabled
    ? variant === 'filled'
      ? c.accentOnFill
      : c.accentText
    : withAlpha(c.labelPrimary, disabledContent);
  const fill = variant === 'filled' ? (enabled ? c.accentFill : withAlpha(c.labelPrimary, disabledFill)) : 'transparent';
  const border =
    variant === 'outlined' ? { borderWidth: 1, borderColor: enabled ? c.separator : withAlpha(c.labelPrimary, disabledFill) } : null;
  const padding =
    variant === 'filled'
      ? { paddingHorizontal: space.lg }
      : variant === 'outlined'
        ? icon === undefined
          ? { paddingHorizontal: space.xl }
          : { paddingStart: space.md, paddingEnd: space.xl }
        : { paddingHorizontal: space.xs };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={enabled ? onPress : undefined}
      hitSlop={variant === 'text' ? { top: touchInset, bottom: touchInset } : undefined}
      android_ripple={enabled ? { color: withAlpha(foreground, pressedLayer * 2) } : undefined}
      style={({ pressed }) => [
        variant === 'text' ? styles.textButton : styles.pillButton,
        padding,
        { backgroundColor: fill },
        border,
        style,
        pressed && Platform.OS !== 'android' && { backgroundColor: variant === 'filled' ? fill : withAlpha(foreground, pressedLayer) },
      ]}>
      {({ pressed }) => (
        <>
          {pressed && Platform.OS !== 'android' && variant === 'filled' ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pill, { backgroundColor: withAlpha(c.accentOnFill, pressedLayer) }]} />
          ) : null}
          {icon !== undefined ? <Icon name={icon} size={18} color={foreground} /> : null}
          <NativeText maxFontSizeMultiplier={limit} style={[type.headline, styles.label, { color: foreground }]}>{label}</NativeText>
        </>
      )}
    </Pressable>
  );
}

export const FilledButton = (props: ButtonProps) => <MaterialButton variant="filled" {...props} />;
export const OutlinedButton = (props: ButtonProps) => <MaterialButton variant="outlined" {...props} />;
export const TextButton = (props: ButtonProps) => <MaterialButton variant="text" {...props} />;

/** Shows [message] under its child for a moment after a long press, as Flutter's `Tooltip` does. */
export function useTooltip(message: string): { show: () => void; bubble: ReactNode } {
  const { colors: c } = useTheme();
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const show = () => {
    setVisible(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(false), 1500);
  };
  const bubble = visible ? (
    <View pointerEvents="none" style={styles.tooltipAnchor} importantForAccessibility="no-hide-descendants">
      <View style={[styles.tooltip, { backgroundColor: c.inverseSurface }]}>
        <NativeText style={[roles.bodySmall, { color: c.onInverseSurface }]} numberOfLines={2}>
          {message}
        </NativeText>
      </View>
    </View>
  ) : null;
  return { show, bubble };
}

/** Material's `IconButton`: a 44 pt circle. [tooltip] is what a screen reader says and what a long press shows. */
export function IconButton({
  icon,
  tooltip,
  onPress,
  color,
  size = 24,
}: {
  icon: IconName;
  tooltip: string;
  onPress?: (() => void) | null;
  color?: string;
  size?: number;
}) {
  const { colors: c } = useTheme();
  const { show, bubble } = useTooltip(tooltip);
  const enabled = typeof onPress === 'function';
  const foreground = enabled ? (color ?? c.labelPrimary) : withAlpha(c.labelPrimary, disabledContent);
  return (
    <View style={styles.touch}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tooltip}
        accessibilityState={{ disabled: !enabled }}
        disabled={!enabled}
        onPress={enabled ? onPress : undefined}
        onLongPress={show}
        hitSlop={touchInset}
        android_ripple={{ color: withAlpha(foreground, pressedLayer * 2), borderless: true, radius: 22 }}
        style={({ pressed }) => [
          styles.iconButton,
          pressed && Platform.OS !== 'android' && { backgroundColor: withAlpha(foreground, pressedLayer) },
        ]}>
        <Icon name={icon} size={size} color={foreground} />
      </Pressable>
      {bubble}
    </View>
  );
}

const styles = StyleSheet.create({
  // Half the height of one line, so that the corners don't cut into a label of several lines.
  pillButton: {
    minHeight: 50,
    maxWidth: '100%',
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    overflow: 'hidden',
  },
  pill: { borderRadius: 25 },
  textButton: {
    minHeight: space.tapMin,
    minWidth: space.tapMin,
    maxWidth: '100%',
    marginVertical: touchInset,
    borderRadius: space.tapMin / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    overflow: 'hidden',
  },
  label: { textAlign: 'center', flexShrink: 1 },
  touch: { padding: touchInset },
  iconButton: {
    width: space.tapMin,
    height: space.tapMin,
    borderRadius: space.tapMin / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tooltipAnchor: { position: 'absolute', top: '100%', left: -100, right: -100, alignItems: 'center', zIndex: 10, elevation: 10 },
  tooltip: { borderRadius: 4, paddingHorizontal: space.xs, paddingVertical: space.xxs, marginTop: 4, maxWidth: 240 },
});
