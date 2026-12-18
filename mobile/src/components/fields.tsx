import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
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
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const pressedLayer = (pressed: boolean, color: string) =>
  pressed && Platform.OS !== 'android' ? { backgroundColor: withAlpha(color, 0.1) } : null;

/**
 * A text field in the app theme (`inputDecorationTheme`): an outline that turns accent when focused, and a label that
 * moves up onto the outline once the field is focused or filled. [placeholder] shows while it is focused and empty.
 */
export function OutlinedField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  minLines,
  maxLines,
  autoCapitalize,
  keyboardType,
  autoFocus,
  background,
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
  /** The colour behind the field, which the raised label sits on. */
  background?: string;
  style?: StyleProp<ViewStyle>;
  inputProps?: Omit<TextInputProps, 'value' | 'onChangeText'>;
}) {
  const { colors: c } = useTheme();
  const [focused, setFocused] = useState(false);
  const raised = focused || value.length > 0;
  const line = type.body.lineHeight!;
  return (
    <View style={[styles.field, style]}>
      <View
        style={[
          styles.outline,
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
          keyboardType={keyboardType}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          selectionColor={c.accentText}
          cursorColor={c.accentText}
          textAlignVertical={multiline ? 'top' : 'center'}
          style={[
            type.body,
            styles.input,
            { color: c.labelPrimary },
            multiline && minLines !== undefined && { minHeight: minLines * line + 2 * space.md },
            multiline && maxLines !== undefined && { maxHeight: maxLines * line + 2 * space.md },
          ]}
          {...inputProps}
        />
      </View>
      {label !== undefined ? (
        <View pointerEvents="none" style={[styles.label, raised ? styles.labelRaised : styles.labelInside]}>
          <NativeText
            importantForAccessibility="no"
            accessibilityElementsHidden
            style={[
              raised ? type.caption : type.body,
              { color: focused ? c.accentFill : c.labelSecondary, backgroundColor: raised ? (background ?? c.surfaceContent) : 'transparent' },
              raised && styles.labelPatch,
            ]}>
            {label}
          </NativeText>
        </View>
      ) : null}
    </View>
  );
}

/** Material's `DropdownButtonFormField` in an outlined field: the chosen value, an arrow, and a menu of the options. */
export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  background,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  background?: string;
}) {
  const { colors: c } = useTheme();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  return (
    <View style={styles.field}>
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        onPress={() => anchor.current?.measureInWindow((x, y, width) => setMenu({ x, y, width }))}
        style={[styles.outline, styles.dropdown, { borderColor: c.separator }]}>
        <NativeText numberOfLines={1} style={[type.body, styles.grow, { color: c.labelPrimary }]}>
          {value}
        </NativeText>
        <Icon name="arrow_drop_down" color={c.labelSecondary} />
      </Pressable>
      <View pointerEvents="none" style={[styles.label, styles.labelRaised]}>
        <NativeText
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={[type.caption, styles.labelPatch, { color: c.labelSecondary, backgroundColor: background ?? c.surfaceContent }]}>
          {label}
        </NativeText>
      </View>
      {menu !== null ? (
        <OptionMenu
          at={menu}
          items={options.map((o) => ({ label: o, selected: o === value, onPress: () => onChange(o) }))}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

type MenuAnchor = { x: number; y: number; width: number };

/** The menu of a dropdown, over the field it opened from and kept on the screen. */
function OptionMenu({
  at,
  items,
  onClose,
}: {
  at: MenuAnchor;
  items: readonly { label: string; selected: boolean; onPress: () => void }[];
  onClose: () => void;
}) {
  const { colors: c } = useTheme();
  const { height } = useWindowDimensions();
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View
        accessibilityViewIsModal
        style={[
          styles.menu,
          { left: at.x, width: at.width, top: Math.min(at.y, height - 48 * items.length - 2 * space.xs - space.xl), backgroundColor: c.surfaceContent },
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
            style={({ pressed }) => [styles.menuItem, item.selected && { backgroundColor: withAlpha(c.labelPrimary, 0.08) }, pressedLayer(pressed, c.labelPrimary)]}>
            <NativeText numberOfLines={1} style={[type.body, { color: c.labelPrimary }]}>
              {item.label}
            </NativeText>
          </Pressable>
        ))}
      </View>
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
        onPress={() => anchor.current?.measureInWindow((x, y, width) => setMenu({ x, y, width }))}
        style={styles.underlineDropdown}>
        <NativeText numberOfLines={1} style={[type.headline, styles.grow, { color: c.labelPrimary }]}>
          {chosen}
        </NativeText>
        <Icon name="arrow_drop_down" color={dark ? 'rgba(255, 255, 255, 0.7)' : '#616161'} />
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

/** Material's `FilterChip`: a rounded label that toggles, with a check mark when it is on. */
export function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.12) }}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: c.bannerFill, borderColor: c.bannerFill } : { borderColor: c.separator },
        pressedLayer(pressed, c.labelPrimary),
      ]}>
      {selected ? <Icon name="check" size={18} color={c.labelPrimary} /> : null}
      <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]}>{label}</NativeText>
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
      hitSlop={{ top: 6, bottom: 6 }}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.12) }}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: c.separator, backgroundColor: c.surfaceContent, alignSelf: 'flex-start' },
        pressedLayer(pressed, c.labelPrimary),
      ]}>
      <Icon name={icon} size={18} color={c.accentText} />
      <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]}>{label}</NativeText>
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
        {typeof title === 'string' ? <NativeText style={[roles.bodyLarge, { color }]}>{title}</NativeText> : title}
        {typeof subtitle === 'string' ? <NativeText style={[roles.bodyMedium, { color }]}>{subtitle}</NativeText> : subtitle}
      </View>
      {trailing}
    </>
  );
  const padding = [tilePadding(contentPadding), subtitle !== undefined && styles.twoLine];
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

const styles = StyleSheet.create({
  field: { marginTop: space.xs, paddingTop: 6 },
  outline: { borderRadius: radii.md },
  input: { paddingHorizontal: space.sm, paddingVertical: space.md, minHeight: 56 },
  label: { position: 'absolute', left: space.sm - 4 },
  labelInside: { top: 6 + 17, left: space.sm },
  labelRaised: { top: 0 },
  labelPatch: { paddingHorizontal: 4 },
  dropdown: { minHeight: 56, borderWidth: 1, paddingStart: space.sm, paddingEnd: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  grow: { flex: 1 },
  menu: { position: 'absolute', borderRadius: 4, paddingVertical: space.xs, boxShadow: '0px 2px 6px rgba(0, 0, 0, 0.25)' },
  menuItem: { minHeight: 48, paddingHorizontal: space.md, justifyContent: 'center' },
  chip: { height: 32, borderRadius: radii.sm, borderWidth: 1, paddingHorizontal: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  track: { width: 52, height: 32, borderRadius: 16 },
  thumb: { position: 'absolute', borderRadius: 12 },
  tile: { minHeight: 56, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.md },
  twoLine: { minHeight: 72 },
  underlineDropdown: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  underline: { height: StyleSheet.hairlineWidth, backgroundColor: '#BDBDBD' },
  leading: { minWidth: 24, alignItems: 'center' },
});
