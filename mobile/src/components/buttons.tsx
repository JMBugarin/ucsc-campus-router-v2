import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text as NativeText, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { edge, elevation, radii, space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** The 48 points of touch that Android asks for reach this far past a button of 44. */
export const touchInset = (48 - space.tapMin) / 2;

/** How many times its size a button's label can grow, where it shares a dialog with the content. */
export const LabelLimit = createContext<number | undefined>(undefined);

type Variant = 'primary' | 'secondary' | 'ghost';

type ButtonProps = {
  label: string;
  /** Null or missing disables the button. */
  onPress?: (() => void) | null;
  icon?: IconName;
  /** What a screen reader says, when it should differ from the label. */
  accessibilityLabel?: string;
  /** Whether it is on, for one of a few choices. */
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
};

function Button({ variant, label, onPress, icon, accessibilityLabel, selected, style }: ButtonProps & { variant: Variant }) {
  const { colors: c } = useTheme();
  const limit = useContext(LabelLimit);
  const enabled = typeof onPress === 'function';
  const color = !enabled ? c.labelSecondary : variant === 'primary' ? c.accentOnFill : c.labelPrimary;
  const face = (pressed: boolean): ViewStyle => {
    if (!enabled) return { backgroundColor: c.fillOff };
    if (variant === 'primary') return { backgroundImage: `linear-gradient(to bottom, ${c.accentFill}, ${c.accentFillEnd})`, boxShadow: 'inset 0px 1px 0px #FFFFFF57' };
    if (selected && !pressed) return { backgroundColor: c.accentTint, ...edge(c.accentLine) };
    if (variant === 'secondary') return { backgroundColor: pressed ? c.fillPress : c.fill, ...edge(c.separator) };
    return { backgroundColor: pressed ? c.fillPress : 'transparent' };
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !enabled, selected }}
      disabled={!enabled}
      onPress={enabled ? onPress : undefined}
      hitSlop={{ top: touchInset, bottom: touchInset }}
      style={({ pressed }) => [styles.button, face(pressed), style]}>
      {({ pressed }) => (
        <>
          {pressed && variant === 'primary' ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pressed]} /> : null}
          {icon !== undefined ? <Icon name={icon} size={20} color={color} /> : null}
          <NativeText maxFontSizeMultiplier={limit} style={[type.headline, styles.label, { color }]}>{label}</NativeText>
        </>
      )}
    </Pressable>
  );
}

/** The one main action of a page, a card or a dialog. */
export const FilledButton = (props: ButtonProps) => <Button variant="primary" {...props} />;
/** An action beside the main one. */
export const OutlinedButton = (props: ButtonProps) => <Button variant="secondary" {...props} />;
/** A quiet action, such as Cancel. */
export const TextButton = (props: ButtonProps) => <Button variant="ghost" {...props} />;

/** Shows [message] under its child for a moment after a long press. */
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
      <View style={[styles.tooltip, { backgroundColor: c.solidTop, boxShadow: elevation(c, 'raised') }]}>
        <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]} numberOfLines={2}>
          {message}
        </NativeText>
      </View>
    </View>
  ) : null;
  return { show, bubble };
}

/** An icon without a face until it is pressed. [tooltip] is what a screen reader says and what a long press shows. */
export function IconButton({
  icon,
  tooltip,
  onPress,
  color,
  size = 22,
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
        style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: c.fillPress }, !enabled && { backgroundColor: c.fillOff }]}>
        <Icon name={icon} size={size} color={enabled ? (color ?? c.labelPrimary) : c.labelSecondary} />
      </Pressable>
      {bubble}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: space.tapMin,
    minWidth: space.tapMin,
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: space.xs,
    marginVertical: touchInset,
    borderRadius: radii.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  pressed: { backgroundColor: '#0000001F' },
  label: { textAlign: 'center', flexShrink: 1 },
  touch: { padding: touchInset },
  iconButton: {
    width: space.tapMin,
    height: space.tapMin,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tooltipAnchor: { position: 'absolute', top: '100%', left: -100, right: -100, alignItems: 'center', zIndex: 10, elevation: 10 },
  tooltip: { borderRadius: radii.tile, paddingHorizontal: 9, paddingVertical: 5, marginTop: space.xxs, maxWidth: 240 },
});
