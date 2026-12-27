import { useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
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

import { Icon, type IconName } from '@/components/icon';
import { FieldRoom } from '@/components/keyboard';
import { Modal, useCloseOnResize } from '@/components/modal';
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { inputText, roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const pressedLayer = (pressed: boolean, color: string) =>
  pressed && Platform.OS !== 'android' ? { backgroundColor: withAlpha(color, 0.1) } : null;

/** Android leaves a one-line field scrolled to the end of its text. One without focus goes back to the start. */
export const startOfText = (focused: boolean) => (Platform.OS === 'android' && !focused ? { start: 0, end: 0 } : undefined);

/** The arrow of Flutter's dropdowns, which the app theme leaves at Material's grey. */
const dropdownArrow = (dark: boolean) => (dark ? 'rgba(255, 255, 255, 0.7)' : '#616161');

/**
 * A field under its label. The raised label sits on the field's outline, which stops for it as Material's does, and the
 * field moves down for the half of it that stands above.
 */
function Labelled({
  label,
  raised = true,
  style,
  children,
}: {
  label: string;
  raised?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const above = 8 * fontScale - 3;
  return (
    <View style={[{ paddingTop: above }, style]}>
      {children}
      <View pointerEvents="none" style={[styles.label, raised ? [styles.onOutline, { top: above + 0.5 }] : { top: above + 2 + textInset }]}>
        <View style={styles.labelBox}>
          {raised ? <View style={[styles.labelGap, { backgroundColor: c.surfaceContent }]} /> : null}
          <NativeText numberOfLines={1} importantForAccessibility="no" accessibilityElementsHidden style={[raised ? type.caption : type.body, { color: c.labelSecondary }]}>
            {label}
          </NativeText>
        </View>
      </View>
    </View>
  );
}

/**
 * A text field in the app theme (`inputDecorationTheme`): an outline that turns accent when focused, and a label that
 * moves up onto the outline once the field is focused or filled. [placeholder] shows while it is focused and empty.
 * [end] sits inside the outline, after the text. One line holds a course or a room, which autocorrect would change.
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
  end,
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
  end?: ReactNode;
  style?: StyleProp<ViewStyle>;
  inputProps?: Omit<TextInputProps, 'value' | 'onChangeText'>;
}) {
  const { colors: c } = useTheme();
  const [focused, setFocused] = useState(false);
  const { line, most, bottom } = fieldSpace(useContext(FieldRoom), useWindowDimensions().fontScale);
  const lines = (count: number) => Math.min(count * line + textInset + bottom, most);
  const field = (
    <View
      style={[
        styles.outline,
        styles.textRow,
        { borderColor: focused ? c.accentFill : c.separator, borderWidth: focused ? 2 : 1, padding: focused ? 0 : 1 },
      ]}>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={label === undefined || focused ? placeholder : undefined}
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
        selectionColor={c.accentText}
        cursorColor={c.accentText}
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
      {/* An iPhone scrolls the text through the space at the top, where it would meet the label. */}
      {multiline && Platform.OS === 'ios' ? <View pointerEvents="none" style={[styles.above, { backgroundColor: c.surfaceContent }]} /> : null}
      {end}
    </View>
  );
  if (label === undefined) return <View style={style}>{field}</View>;
  return (
    <Labelled label={label} raised={focused || value.length > 0} style={style}>
      {field}
    </Labelled>
  );
}

/** Material's `DropdownButtonFormField` in an outlined field: the chosen value, an arrow, and a menu of the options. */
export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  const { colors: c, dark } = useTheme();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  return (
    <Labelled label={label}>
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        onPress={() => anchor.current?.measureInWindow((x, y, width, height) => setMenu({ x, y, width, height }))}
        style={[styles.outline, styles.dropdown, { borderColor: c.separator }]}>
        <NativeText numberOfLines={1} style={[type.headline, styles.grow, { color: c.labelPrimary }]}>
          {value}
        </NativeText>
        <Icon name="arrow_drop_down" color={dropdownArrow(dark)} />
      </Pressable>
      {menu !== null ? (
        <OptionMenu
          at={menu}
          items={options.map((o) => ({ label: o, selected: o === value, onPress: () => onChange(o) }))}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </Labelled>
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
  const { colors: c } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const row = Math.max(menuRow, type.headline.lineHeight! * fontScale);
  const chosen = Math.max(0, items.findIndex((item) => item.selected));
  const top = at.y + at.height / 2 - row * (chosen + 0.5) - space.xs;
  const lowest = height - menuRow - row * items.length - 2 * space.xs;
  const tallest = height - 2 * menuRow;
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} />
      <ScrollView
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        contentOffset={{ x: 0, y: Math.max(0, row * (chosen + 1) + 2 * space.xs - tallest) }}
        contentContainerStyle={styles.menuItems}
        style={[
          styles.menu,
          {
            left: at.x - space.md,
            width: at.width + space.md + space.xl,
            top: Math.max(menuRow, Math.min(top, lowest)),
            maxHeight: tallest,
            backgroundColor: c.bgCanvas,
          },
        ]}>
        {items.map((item) => (
          <Pressable
            key={item.label}
            accessibilityRole="menuitem"
            accessibilityState={{ selected: item.selected }}
            onPress={() => {
              onClose();
              item.onPress();
            }}
            style={({ pressed }) => [styles.menuItem, item.selected && { backgroundColor: withAlpha(c.labelPrimary, 0.12) }, pressedLayer(pressed, c.labelPrimary)]}>
            <NativeText numberOfLines={1} style={[type.headline, { color: c.labelPrimary }]}>
              {item.label}
            </NativeText>
          </Pressable>
        ))}
      </ScrollView>
    </Modal>
  );
}

/**
 * Material's plain `DropdownButton` (`isExpanded`): the chosen item in the title style, an arrow, and the fixed grey
 * hairline Flutter draws under it.
 */
export function UnderlineDropdown<T>({
  value,
  options,
  onChange,
  accessibilityLabel,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  accessibilityLabel: string;
}) {
  const { colors: c, dark } = useTheme();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const chosen = options.find((o) => o.value === value)?.label ?? '';
  return (
    <View>
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}, ${chosen}`}
        onPress={() => anchor.current?.measureInWindow((x, y, width, height) => setMenu({ x, y, width, height }))}
        style={styles.underlineDropdown}>
        <NativeText numberOfLines={1} style={[type.headline, styles.grow, { color: c.labelPrimary }]}>
          {chosen}
        </NativeText>
        <Icon name="arrow_drop_down" color={dropdownArrow(dark)} />
      </Pressable>
      <View style={styles.underline} />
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

const chipHeight = 38;
/** How far a chip can be tapped above and below its border. */
export const chipInset = (48 - chipHeight) / 2;

const ChipIcon = ({ name, color }: { name: IconName; color: string }) => (
  <View style={styles.chipIcon}>
    <Icon name={name} size={18} color={color} />
  </View>
);

/** Material's `FilterChip`: a rounded label that toggles, with a check mark when it is on. */
export function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: chipInset, bottom: chipInset }}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.12) }}
      style={({ pressed }) => [
        styles.chip,
        selected
          ? [styles.chipWithIcon, { backgroundColor: c.bannerFill, borderColor: c.bannerFill }]
          : { backgroundColor: c.bgCanvas, borderColor: c.separator },
        pressedLayer(pressed, c.labelPrimary),
      ]}>
      {selected ? <ChipIcon name="check" color={c.labelPrimary} /> : null}
      <NativeText style={[roles.labelLarge, { color: selected ? c.labelPrimary : c.labelSecondary }]}>{label}</NativeText>
    </Pressable>
  );
}

/** Material's `ActionChip`: a rounded label with an icon that does one thing when tapped. */
export function ActionChip({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: chipInset, bottom: chipInset }}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.12) }}
      style={({ pressed }) => [
        styles.chip,
        styles.chipWithIcon,
        { borderColor: c.separator, backgroundColor: c.bgCanvas, alignSelf: 'flex-start' },
        pressedLayer(pressed, c.labelPrimary),
      ]}>
      <ChipIcon name={icon} color={c.accentText} />
      <NativeText numberOfLines={1} style={[roles.labelLarge, styles.chipLabel, { color: c.labelPrimary }]}>{label}</NativeText>
    </Pressable>
  );
}

/** Material's `Switch` in the app theme: an accent track when on, a separator track when off. */
export function Switch({ value, onValueChange, label }: { value: boolean; onValueChange: (on: boolean) => void; label?: string }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onValueChange(!value)}>
      <SwitchTrack value={value} />
    </Pressable>
  );
}

function SwitchTrack({ value }: { value: boolean }) {
  const { colors: c } = useTheme();
  const [position] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.timing(position, { toValue: value ? 1 : 0, duration: 200, useNativeDriver: false }).start();
  }, [position, value]);
  const size = position.interpolate({ inputRange: [0, 1], outputRange: [16, 24] });
  const left = position.interpolate({ inputRange: [0, 1], outputRange: [8, 24] });
  const top = position.interpolate({ inputRange: [0, 1], outputRange: [8, 4] });
  return (
    <View style={[styles.track, { backgroundColor: value ? c.accentFill : c.separator }]}>
      <Animated.View
        style={[
          styles.thumb,
          { width: size, height: size, left, top, backgroundColor: value ? c.accentOnFill : c.surfaceRaised },
        ]}
      />
    </View>
  );
}

/** Material 3 list rows: 16 at the start and 24 at the end, unless the screen sets its own. */
const tilePadding = (padding: number | undefined) =>
  padding === undefined ? { paddingStart: space.md, paddingEnd: space.xl } : { paddingHorizontal: padding };

/** Material's `ListTile`: an optional leading icon, a title, a subtitle under it and something at the end. */
export function ListTile({
  leading,
  title,
  subtitle,
  trailing,
  onPress,
  contentPadding,
  accessibilityLabel,
  dense = false,
  selected = false,
  textColor,
}: {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  contentPadding?: number;
  accessibilityLabel?: string;
  /** Smaller text in a lower row. */
  dense?: boolean;
  /** Title and subtitle in the accent colour, as Material marks the selected row. */
  selected?: boolean;
  /** Title and subtitle colour when not selected. The app theme gives both the primary label colour. */
  textColor?: string;
}) {
  const { colors: c } = useTheme();
  const color = selected ? c.accentFill : (textColor ?? c.labelPrimary);
  const content = (
    <>
      {leading !== undefined ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.grow}>
        {typeof title === 'string' ? <NativeText style={[roles.bodyLarge, dense && styles.denseTitle, { color }]}>{title}</NativeText> : title}
        {typeof subtitle === 'string' ? <NativeText style={[roles.bodyMedium, dense && styles.denseSubtitle, { color }]}>{subtitle}</NativeText> : subtitle}
      </View>
      {trailing}
    </>
  );
  const minHeight = (subtitle === undefined ? 56 : 72) - (dense ? 8 : 0);
  const padding = [tilePadding(contentPadding), { minHeight }];
  if (onPress === undefined) return <View style={[styles.tile, padding]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.1) }}
      style={({ pressed }) => [styles.tile, padding, pressedLayer(pressed, c.labelPrimary)]}>
      {content}
    </Pressable>
  );
}

/** Material's `SwitchListTile`: a list row with a switch at the end, where a tap anywhere on the row toggles it. */
export function SwitchListTile({
  title,
  subtitle,
  value,
  onValueChange,
  contentPadding,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (on: boolean) => void;
  contentPadding?: number;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={subtitle === undefined ? title : `${title}, ${subtitle}`}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.1) }}
      style={({ pressed }) => [
        styles.tile,
        tilePadding(contentPadding),
        subtitle !== undefined && styles.twoLine,
        pressedLayer(pressed, c.labelPrimary),
      ]}>
      <View style={styles.grow}>
        <NativeText style={[roles.bodyLarge, { color: c.labelPrimary }]}>{title}</NativeText>
        {subtitle !== undefined ? <NativeText style={[roles.bodyMedium, { color: c.labelPrimary }]}>{subtitle}</NativeText> : null}
      </View>
      <SwitchTrack value={value} />
    </Pressable>
  );
}

/** From the inside of a field's 2 pt outline to its text. */
const textInset = 14;

export function fieldSpace(room: number, scale: number) {
  const line = type.body.lineHeight! * scale;
  // Give up the margin above the outline before taking space from the line under the label.
  const top = line + 2 * textInset > room - space.sm - 2 ? 2 : space.sm;
  const most = Math.max(50, Math.ceil(line) + textInset, room - top - 2);
  const bottom = Math.min(textInset, Math.floor(most - line - textInset));
  return { line, most, bottom };
}

const styles = StyleSheet.create({
  outline: { borderRadius: radii.md },
  textRow: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, padding: textInset, minHeight: 50 },
  above: { position: 'absolute', top: 0, left: textInset, right: textInset, height: textInset - 2 },
  label: { position: 'absolute', left: space.sm, right: space.sm, flexDirection: 'row' },
  onOutline: { transform: [{ translateY: '-50%' }] },
  labelBox: { flexShrink: 1, paddingHorizontal: space.xxs },
  labelGap: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: -1.5, height: 3 },
  dropdown: { minHeight: 56, borderWidth: 1, paddingVertical: textInset, paddingStart: 15, paddingEnd: 11, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  grow: { flex: 1 },
  menu: { position: 'absolute', flexGrow: 0, borderRadius: 2, boxShadow: '0px 2px 6px rgba(0, 0, 0, 0.25)' },
  menuItems: { paddingVertical: space.xs },
  menuItem: { minHeight: menuRow, paddingHorizontal: space.md, justifyContent: 'center' },
  chip: { minHeight: chipHeight, maxWidth: '100%', borderRadius: radii.sm, borderWidth: 1, paddingVertical: space.xs, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  chipWithIcon: { paddingStart: 7 },
  chipIcon: { width: 20, alignItems: 'center' },
  chipLabel: { flexShrink: 1 },
  track: { width: 52, height: 32, borderRadius: 16, marginEnd: 4 },
  thumb: { position: 'absolute', borderRadius: 12 },
  tile: { minHeight: 56, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.md },
  twoLine: { minHeight: 72 },
  denseTitle: { fontSize: 13, lineHeight: 17 },
  denseSubtitle: { fontSize: 12, lineHeight: 16 },
  underlineDropdown: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  underline: { height: StyleSheet.hairlineWidth, backgroundColor: '#BDBDBD' },
  leading: { minWidth: 24, alignItems: 'center' },
});
