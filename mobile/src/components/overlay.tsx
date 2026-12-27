import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnouncement } from '@/components/announcement';
import { LabelLimit, touchInset, useTooltip } from '@/components/buttons';
import { Icon } from '@/components/icon';
import { FieldRoom, isTight, useKeyboardHeight, useShownField } from '@/components/keyboard';
import { Modal, useCloseOnResize } from '@/components/modal';
import { usePullDown } from '@/components/pull-down';
import { Text } from '@/components/text';
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

type Entry = { id: number; render: () => ReactNode };

type Overlays = {
  /** Shows [render] above everything until it calls `close`; resolves with the value given to `close`. */
  open: <T>(render: (close: (value?: T) => void) => ReactNode) => Promise<T | undefined>;
};

// On iOS only the current modal can present another modal.
const Nested = createContext<readonly Entry[]>([]);

function NextOverlay({ entries }: { entries: readonly Entry[] }) {
  const first = entries[0];
  if (!first) return null;
  return <Nested.Provider key={first.id} value={entries.slice(1)}>{first.render()}</Nested.Provider>;
}

function NestedOverlay() {
  return <NextOverlay entries={useContext(Nested)} />;
}

const Context = createContext<Overlays | null>(null);

/** Dialogs, sheets and menus that a screen awaits, as Flutter's `showDialog` and `showModalBottomSheet` are. */
export function OverlayHost({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const next = useRef(0);
  const open = <T,>(render: (close: (value?: T) => void) => ReactNode) => {
    next.current += 1;
    const id = next.current;
    return new Promise<T | undefined>((resolve) => {
      let done = false;
      const close = (value?: T) => {
        if (done) return;
        done = true;
        setEntries((all) => all.filter((e) => e.id !== id));
        resolve(value);
      };
      setEntries((all) => [...all, { id, render: () => render(close) }]);
    });
  };
  const value = { open };
  return (
    <Context.Provider value={value}>
      {children}
      <NextOverlay entries={entries} />
    </Context.Provider>
  );
}

export function useOverlay(): Overlays {
  const overlays = useContext(Context);
  if (overlays === null) throw new Error('useOverlay needs an OverlayHost');
  return overlays;
}

/** Android opens no keyboard for a field that took focus before its dialog's window did, so the field takes it again. */
function openKeyboard() {
  if (Platform.OS !== 'android' || Keyboard.isVisible()) return;
  const field = TextInput.State.currentlyFocusedInput();
  field?.blur();
  field?.focus();
}

export function dialogLayout(width: number, height: number, keyboard: number, side: number, scale: number) {
  if (!keyboard || !isTight(height, keyboard) || width < 480) return null;
  return { width: Math.min(560, width - 2 * Math.max(space.md, side)), actions: 2 * space.lg + 64 * Math.min(scale, 2) };
}

/**
 * Material's `AlertDialog` in the app theme: a rounded card over a dimmed screen, a title, the content, and the
 * actions at the end. A tap outside or the back button calls [onDismiss]. The card stays clear of the status bar and
 * the keyboard.
 */
export function Dialog({
  title,
  children,
  problem = null,
  actions,
  onDismiss,
  wide = false,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  /** What is wrong with the input. It stays above the actions while the content scrolls. */
  problem?: string | null;
  actions: ReactNode;
  onDismiss: () => void;
  /** Closer to the sides of the screen, as Material's pickers are. */
  wide?: boolean;
  /** With small margins, for a phone on its side. */
  compact?: boolean;
}) {
  const { colors: c } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const row = dialogLayout(width, height - safe.top, keyboard, Math.max(safe.left, safe.right), fontScale);
  const small = compact || isTight(height - safe.top, keyboard);
  const gap = small ? space.xs : space.xl;
  // Material gives larger text more room: a third of the padding is left at twice the size.
  const padding = small ? space.sm : space.xl * (1 - (2 / 3) * Math.min(Math.max(fontScale - 1, 0), 1));
  const { room, view } = useShownField(keyboard);
  const fieldRoom = Platform.OS === 'android' && !row ? Infinity : room;
  useAnnouncement(problem);
  const message = problem === null ? null : (
    <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={2} style={[styles.problem, { color: c.statusLateFill }]}>
      {problem}
    </Text>
  );
  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={() => void setTimeout(openKeyboard, 100)}
      onRequestClose={onDismiss}>
      <KeyboardAvoidingView behavior="padding" style={styles.center}>
        <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={styles.scrim} onPress={onDismiss} />
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onDismiss}
          style={[
            styles.dialog,
            wide && styles.wide,
            row && [styles.dialogRow, { width: row.width }],
            { backgroundColor: c.surfaceContent, padding, paddingBottom: gap, marginTop: safe.top + gap, marginBottom: (keyboard > 0 ? 0 : safe.bottom) + gap },
          ]}>
          <ScrollView {...view} style={row ? styles.rowContent : styles.dialogScroll} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false}>
            <NativeText accessibilityRole="header" maxFontSizeMultiplier={2} style={[type.title3, styles.dialogTitle, { color: c.labelPrimary }]}>
              {title}
            </NativeText>
            <FieldRoom.Provider value={fieldRoom}>{children}</FieldRoom.Provider>
            {row ? message : null}
          </ScrollView>
          {row ? null : message}
          <LabelLimit.Provider value={2}>
            {row ? (
              <ScrollView
                style={[styles.actionScroll, { width: row.actions }]}
                contentContainerStyle={styles.actionColumn}
                keyboardShouldPersistTaps="handled"
                alwaysBounceVertical={false}>
                {actions}
              </ScrollView>
            ) : (
              <View style={[styles.actions, { paddingTop: gap, paddingHorizontal: small ? 0 : space.xl - padding }]}>{actions}</View>
            )}
          </LabelLimit.Provider>
        </View>
      </KeyboardAvoidingView>
      <NestedOverlay />
    </Modal>
  );
}

/** The text style of dialog content (`dialogTheme.contentTextStyle`). */
export const dialogTextStyle = type.callout;

const SheetScrolls = createContext<(scrolls: boolean) => void>(() => {});

/** The part of a sheet that scrolls. While it has more than it shows, a finger scrolls it and pulls the sheet only by its handle. */
export function SheetScrollView(props: ScrollViewProps) {
  const report = useContext(SheetScrolls);
  const [frame, setFrame] = useState(0);
  const [content, setContent] = useState(0);
  const scrolls = content > frame + 1;
  useEffect(() => report(scrolls), [report, scrolls]);
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      alwaysBounceVertical={false}
      onLayout={(e) => setFrame(e.nativeEvent.layout.height)}
      onContentSizeChange={(_width, height) => setContent(height)}
      {...props}
    />
  );
}

/**
 * Material's modal bottom sheet in the app theme: rounded top corners and a drag handle. It is as tall as its content,
 * up to the status bar and above the keyboard. A pull past half its height, a tap outside or the back button calls
 * [onDismiss].
 */
export function BottomSheet({
  children,
  onDismiss,
  label,
}: {
  children: ReactNode;
  onDismiss: () => void;
  /** What a screen reader calls the sheet. */
  label?: string;
}) {
  const { colors: c } = useTheme();
  const safe = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [height, setHeight] = useState(Infinity);
  const [scrolls, setScrolls] = useState(false);
  const { panHandlers, transform } = usePullDown(height / 2, onDismiss);
  const tight = isTight(useWindowDimensions().height - safe.top, keyboard);
  return (
    <Modal
      transparent
      visible
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={() => void setTimeout(openKeyboard, 100)}
      onRequestClose={onDismiss}>
      <KeyboardAvoidingView behavior="padding" style={[styles.sheetFrame, { paddingTop: safe.top }]}>
        <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={styles.scrim} onPress={onDismiss} />
        <Animated.View
          {...(scrolls ? null : panHandlers)}
          accessibilityViewIsModal
          onAccessibilityEscape={onDismiss}
          accessibilityLabel={label}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
          style={[styles.sheet, { backgroundColor: c.surfaceContent, paddingBottom: keyboard > 0 ? 0 : safe.bottom, transform }]}>
          {/* TalkBack finds a Dismiss button in the area behind the sheet. VoiceOver can't go there, so the handle is one. */}
          <View
            {...(scrolls ? panHandlers : null)}
            {...(Platform.OS === 'ios' && { accessible: true, accessibilityRole: 'button', accessibilityLabel: 'Dismiss', onAccessibilityTap: onDismiss })}
            style={[styles.handleArea, tight && styles.lowHandle]}>
            <View style={[styles.handle, { backgroundColor: c.labelSecondary }]} />
          </View>
          <SheetScrolls.Provider value={setScrolls}>{children}</SheetScrolls.Provider>
          <View style={[styles.underKeyboard, { height: keyboard, backgroundColor: c.surfaceContent }]} />
        </Animated.View>
      </KeyboardAvoidingView>
      <NestedOverlay />
    </Modal>
  );
}

export type MenuItem = { label: string; onPress: () => void };

/** Material's menus are as wide as a whole number of these, from two to five. */
const menuStep = 56;
const narrowestMenu = 2 * menuStep;

/**
 * Material's `PopupMenuButton`: the platform's "more" icon, and a menu next to it. [tooltip] is what a screen reader
 * says and what a long press shows.
 */
export function PopupMenuButton({ tooltip, items }: { tooltip: string; items: readonly MenuItem[] }) {
  const { colors: c } = useTheme();
  const { width, height } = useWindowDimensions();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  const [menuWidth, setMenuWidth] = useState(narrowestMenu);
  const [menuHeight, setMenuHeight] = useState(0);
  const { show, bubble } = useTooltip(tooltip);
  const openMenu = () =>
    anchor.current?.measureInWindow((x, y, w) => setMenu({ top: y, right: Math.max(space.xs, width - (x + w)) }));
  const closeMenu = () => setMenu(null);
  useCloseOnResize(closeMenu);
  return (
    <View ref={anchor} collapsable={false} style={styles.touch}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tooltip}
        onPress={openMenu}
        onLongPress={show}
        hitSlop={touchInset}
        android_ripple={{ color: withAlpha(c.labelPrimary, 0.2), borderless: true, radius: 22 }}
        style={({ pressed }) => [styles.iconButton, pressed && Platform.OS !== 'android' && { backgroundColor: withAlpha(c.labelPrimary, 0.1) }]}>
        <Icon name={Platform.OS === 'ios' ? 'more_horiz' : 'more_vert'} color={c.labelPrimary} />
      </Pressable>
      {bubble}
      {menu !== null ? (
        <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={closeMenu}>
          <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={closeMenu} />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={closeMenu}
            onLayout={(e) => {
              setMenuWidth(Math.ceil(e.nativeEvent.layout.width / menuStep) * menuStep);
              setMenuHeight(e.nativeEvent.layout.height);
            }}
            style={[
              styles.menu,
              { top: Math.min(menu.top, height - menuHeight - space.xs), right: menu.right, minWidth: menuWidth, backgroundColor: c.surfaceContent },
            ]}>
            {items.map((item) => (
              <Pressable
                key={item.label}
                accessibilityRole="menuitem"
                onPress={() => {
                  closeMenu();
                  item.onPress();
                }}
                android_ripple={{ color: withAlpha(c.labelPrimary, 0.1) }}
                style={({ pressed }) => [styles.menuItem, pressed && Platform.OS !== 'android' && { backgroundColor: withAlpha(c.labelPrimary, 0.1) }]}>
                <NativeText style={[roles.labelLarge, { color: c.labelPrimary }]}>{item.label}</NativeText>
              </Pressable>
            ))}
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.54)' },
  dialog: {
    minWidth: 280,
    maxWidth: 560,
    marginHorizontal: 40,
    borderRadius: radii.glass,
    flexShrink: 1,
  },
  wide: { marginHorizontal: space.md },
  dialogTitle: { marginBottom: space.md },
  dialogScroll: { flexGrow: 0 },
  problem: { marginTop: space.sm },
  dialogRow: { flexDirection: 'row', gap: space.xs, marginHorizontal: 0 },
  rowContent: { flex: 1 },
  actionScroll: { flexGrow: 0, flexShrink: 0 },
  actionColumn: { flexDirection: 'column-reverse', gap: space.xs },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: space.xs },
  sheetFrame: { flex: 1, justifyContent: 'flex-end' },
  sheet: { flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', borderTopLeftRadius: radii.glass, borderTopRightRadius: radii.glass },
  underKeyboard: { position: 'absolute', top: '100%', left: 0, right: 0 },
  handleArea: { height: 48, alignItems: 'center', justifyContent: 'center' },
  lowHandle: { height: 20 },
  handle: { width: 32, height: 4, borderRadius: 2 },
  touch: { padding: touchInset },
  iconButton: { width: space.tapMin, height: space.tapMin, borderRadius: space.tapMin / 2, alignItems: 'center', justifyContent: 'center' },
  menu: {
    position: 'absolute',
    maxWidth: 5 * menuStep,
    borderRadius: 4,
    paddingVertical: space.xs,
    boxShadow: '0px 2px 6px rgba(0, 0, 0, 0.25)',
  },
  menuItem: { minHeight: 48, paddingHorizontal: space.sm, justifyContent: 'center' },
});
