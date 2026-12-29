import { useContext, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
  useWindowDimensions,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { GlassSurface } from '@/components/glass';
import { Icon, type IconName } from '@/components/icon';
import { FieldRoom } from '@/components/keyboard';
import { Modal, useCloseOnResize } from '@/components/modal';
import { useReduceMotion } from '@/theme/accessibility';
import { withAlpha, type AppColors } from '@/theme/colors';
import { edge, motion, radii, space } from '@/theme/scale';
import { inputText, roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** Android leaves a one-line field scrolled to the end of its text. One without focus goes back to the start. */
export const startOfText = (focused: boolean) => (Platform.OS === 'android' && !focused ? { start: 0, end: 0 } : undefined);

/** The marks of the selection in a field. An iPhone tints with its color, Android lays the color itself under the text. */
export const selectionColors = (c: AppColors) => ({
  selectionColor: Platform.OS === 'android' ? withAlpha(c.accentFill, 0.3) : c.accentFill,
  selectionHandleColor: c.accentFill,
  cursorColor: c.accentFill,
});

/** The label above a field. The field itself says it to a screen reader. */
function FieldLabel({ text }: { text: string }) {
  const { colors: c } = useTheme();
  return (
    <NativeText importantForAccessibility="no" accessibilityElementsHidden style={[type.footnote, styles.label, { color: c.labelSecondary }]}>
      {text}
    </NativeText>
  );
}

/**
 * A text field under its label, with a line in the accent color while it is in use. One line holds a course or a room,
 * which autocorrect would change.
 */
export function OutlinedField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  minLines,
  maxLines,
  autoCapitalize = 'none',
  keyboardType,
  autoFocus,
  invalid = false,
  style,
  inputProps,
}: {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
  minLines?: number;
  maxLines?: number;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  keyboardType?: KeyboardTypeOptions;
  autoFocus?: boolean;
  /** Its content needs a change. The caller says why. */
  invalid?: boolean;
  style?: StyleProp<ViewStyle>;
  inputProps?: Omit<TextInputProps, 'value' | 'onChangeText'>;
}) {
  const { colors: c } = useTheme();
  const [focused, setFocused] = useState(false);
  const { line, most, bottom } = fieldSpace(useContext(FieldRoom), useWindowDimensions().fontScale);
  const lines = (count: number) => Math.min(count * line + textInset + bottom, most);
  return (
    <View style={[label !== undefined && styles.labelled, style]}>
      {label === undefined ? null : <FieldLabel text={label} />}
      <View style={[styles.field, { backgroundColor: c.fill }, invalid ? edge(c.danger, 1.5) : focused ? edge(c.accentLine, 1.5) : edge(c.separator)]}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          disableFullscreenUI
          placeholder={placeholder}
          placeholderTextColor={c.labelSecondary}
          multiline={multiline}
          numberOfLines={multiline ? maxLines : undefined}
          autoCapitalize={autoCapitalize}
          autoCorrect={multiline ? undefined : false}
          keyboardType={keyboardType}
          returnKeyType={multiline ? 'default' : 'done'}
          autoFocus={autoFocus}
          rejectResponderTermination={false}
          selection={multiline ? undefined : startOfText(focused || autoFocus === true)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...selectionColors(c)}
          textAlignVertical={multiline ? 'top' : 'center'}
          style={[
            multiline ? type.body : inputText,
            styles.input,
            { paddingBottom: bottom, color: c.labelPrimary },
            multiline && minLines !== undefined && { minHeight: lines(minLines) },
            multiline && maxLines !== undefined && { maxHeight: lines(maxLines) },
          ]}
          {...inputProps}
        />
      </View>
    </View>
  );
}

export type Option<T> = { value: T; label: string };

/** A field that shows the chosen one of a few options and opens a menu of them. */
export function Dropdown<T>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}) {
  const { colors: c } = useTheme();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const chosen = options.find((o) => o.value === value)?.label ?? '';
  return (
    <View style={styles.labelled}>
      <FieldLabel text={label} />
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${chosen}`}
        onPress={() => anchor.current?.measureInWindow((x, y, width, height) => setMenu({ x, y, width, height }))}
        style={({ pressed }) => [styles.field, styles.dropdown, { backgroundColor: pressed ? c.fillPress : c.fill }, edge(c.separator)]}>
        <NativeText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.body, styles.grow, { color: c.labelPrimary }]}>
          {chosen}
        </NativeText>
        <Icon name="down" size={20} color={c.labelSecondary} />
      </Pressable>
      {menu !== null ? (
        <OptionMenu
          at={menu}
          items={options.map((o) => ({ label: o.label, selected: o.value === value, onPress: () => onChange(o.value) }))}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

type MenuAnchor = { x: number; y: number; width: number; height: number };

const menuRow = 48;

/**
 * The menu of a dropdown, with the chosen item over the field it opened from. It stays a row clear of the screen's top
 * and bottom, and scrolls when it is longer than that.
 */
function OptionMenu({
  at,
  items,
  onClose,
}: {
  at: MenuAnchor;
  items: readonly { label: string; selected: boolean; onPress: () => void }[];
  onClose: () => void;
}) {
  useCloseOnResize(onClose);
  const { height, fontScale } = useWindowDimensions();
  const row = Math.max(menuRow, type.body.lineHeight! * fontScale);
  const chosen = Math.max(0, items.findIndex((item) => item.selected));
  const top = at.y + at.height / 2 - row * (chosen + 0.5) - menuInset;
  const lowest = height - menuRow - row * items.length - 2 * menuInset;
  const tallest = height - 2 * menuRow;
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} />
      <GlassSurface
        strong
        radius={radii.card + menuInset}
        style={[styles.menu, { left: at.x - menuInset, width: at.width + 2 * menuInset, top: Math.max(menuRow, Math.min(top, lowest)), maxHeight: tallest }]}>
        <ScrollView
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          contentOffset={{ x: 0, y: Math.max(0, row * (chosen + 1) + 2 * menuInset - tallest) }}
          contentContainerStyle={styles.menuItems}
          style={styles.menuScroll}>
          {items.map((item) => (
            <MenuRow
              key={item.label}
              label={item.label}
              selected={item.selected}
              onPress={() => {
                onClose();
                item.onPress();
              }}
            />
          ))}
        </ScrollView>
      </GlassSurface>
    </Modal>
  );
}

/** The space between a menu's edge and its rows. */
export const menuInset = space.xxs;

/** One row of a menu. [selected] marks the present choice of a dropdown. */
export function MenuRow({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.menuItem, selected && [{ backgroundColor: c.accentTint }, edge(c.accentLine)], pressed && { backgroundColor: c.fillPress }]}>
      <NativeText numberOfLines={selected === undefined ? undefined : 1} style={[type.body, { color: c.labelPrimary }]}>
        {label}
      </NativeText>
    </Pressable>
  );
}

const chipHeight = 34;
/** How far a chip can be tapped above and below its edge. */
export const chipInset = (48 - chipHeight) / 2;

/** A small label that is on or off. */
export function FilterChip({ label, icon, selected, onPress }: { label: string; icon?: IconName; selected: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: chipInset, bottom: chipInset }}
      style={({ pressed }) => [
        styles.chip,
        selected ? [{ backgroundColor: c.accentTint }, edge(c.accentLine)] : [{ backgroundColor: c.fill }, edge(c.separator)],
        pressed && { backgroundColor: c.fillPress },
      ]}>
      {icon === undefined ? null : <Icon name={icon} size={18} color={c.labelPrimary} />}
      <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]}>{label}</NativeText>
    </Pressable>
  );
}

/** A small label with an icon that does one thing when tapped. It has a fill in the panel and is glass over the map. */
export function ActionChip({ label, icon, accessibilityLabel = label, onPress }: {
  label: string;
  icon: IconName;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const { colors: c } = useTheme();
  return (
    <GlassSurface elevation="raised" radius={radii.control} style={styles.actionChip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        hitSlop={{ top: chipInset, bottom: chipInset }}
        style={({ pressed }) => [styles.chip, pressed && { backgroundColor: c.fillPress }]}>
        <Icon name={icon} size={18} color={c.labelPrimary} />
        <NativeText style={[roles.labelLarge, styles.chipLabel, { color: c.labelPrimary }]}>{label}</NativeText>
      </Pressable>
    </GlassSurface>
  );
}

/**
 * The track and the thumb of a switch. The row around it takes the tap and speaks for it (`SwitchRow`). One that cannot
 * change now is flat and has only the secondary color: a full track for on, a line with a dot for off.
 */
export function SwitchTrack({ value, enabled }: { value: boolean; enabled: boolean }) {
  const { colors: c } = useTheme();
  const still = useReduceMotion();
  const [position] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.timing(position, { toValue: value ? 1 : 0, duration: still ? 0 : motion.base, easing: motion.ease, useNativeDriver: true }).start();
  }, [position, still, value]);
  const [on, off] = enabled ? [c.accentFill, c.fillPress] : [c.labelSecondary, c.fillOff];
  return (
    <View style={[styles.track, { backgroundColor: value ? on : off }, !value ? edge(c.labelSecondary) : enabled && edge(c.separator)]}>
      <Animated.View style={[styles.thumb, enabled ? styles.liveThumb : { backgroundColor: value ? c.solidTop : c.labelSecondary }, { transform: [{ translateX: Animated.multiply(position, trackWidth - trackHeight) }] }]} />
    </View>
  );
}

const trackWidth = 44;
const trackHeight = 26;

/** From a field's edge to its text. */
const textInset = 16;

export function fieldSpace(room: number, scale: number) {
  const line = type.body.lineHeight! * scale;
  // Give up the margin above the field before taking space from its line.
  const top = line + 2 * textInset > room - space.sm + 2 ? 2 : space.sm;
  const most = Math.max(54, Math.ceil(line) + textInset, room - top + 2);
  const bottom = Math.min(textInset, Math.floor(most - line - textInset));
  return { line, most, bottom };
}

const styles = StyleSheet.create({
  labelled: { gap: space.xxs, paddingTop: space.xs },
  label: { fontWeight: '600' },
  field: { flexDirection: 'row', alignItems: 'center', borderRadius: radii.control },
  // As large as the field, because Android scrolls to the input only and would cut off the line around it.
  input: { flex: 1, padding: textInset, paddingHorizontal: space.sm, minHeight: 54 },
  dropdown: { minHeight: 54, paddingHorizontal: space.sm, gap: space.xs },
  grow: { flex: 1 },
  menu: { position: 'absolute' },
  menuScroll: { flexGrow: 0 },
  menuItems: { padding: menuInset },
  menuItem: { minHeight: menuRow, paddingHorizontal: space.sm, justifyContent: 'center', borderRadius: radii.card },
  chip: { minHeight: chipHeight, maxWidth: '100%', borderRadius: radii.control, paddingVertical: 6, paddingHorizontal: space.sm, flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionChip: { maxWidth: '100%', alignSelf: 'flex-start' },
  chipLabel: { flexShrink: 1 },
  track: { width: trackWidth, height: trackHeight, borderRadius: radii.pill },
  thumb: { position: 'absolute', top: 3, left: 3, width: trackHeight - 6, height: trackHeight - 6, borderRadius: radii.pill },
  liveThumb: { backgroundColor: '#FFFFFF', boxShadow: '0px 1px 3px #00000059' },
});
