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

import { LabelLimit, touchInset, useTooltip } from '@/components/buttons';
import { MenuRow, menuInset } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { Grabber, sheetCorner, sheetGap } from '@/components/grabber';
import { Icon } from '@/components/icon';
import { FieldRoom, isTight, Reveal, useKeyboardHeight, useShownField } from '@/components/keyboard';
import { Modal, useCloseOnResize } from '@/components/modal';
import { usePullDown } from '@/components/pull-down';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

type Entry = { id: number; closed: boolean; render: () => ReactNode };

type Overlays = {
  /** Shows [render] above everything until it calls `close`; resolves with the value given to `close`. */
  open: <T>(render: (close: (value?: T) => void) => ReactNode) => Promise<T | undefined>;
  /** An overlay is open, or was asked for and is not on the screen yet. */
  covered: () => boolean;
};

// On iOS only the current modal can present another modal.
const Nested = createContext<readonly Entry[]>([]);

/** What is above a closed overlay is inside it and would start again, so it stays until those are closed too. */
const withoutLast = (entries: Entry[]): Entry[] => (entries.at(-1)?.closed ? entries.slice(0, -1) : entries);

function NextOverlay({ entries }: { entries: readonly Entry[] }) {
  const first = entries[0];
  if (!first) return null;
  return <Nested.Provider key={first.id} value={entries.slice(1)}>{first.render()}</Nested.Provider>;
}

function NestedOverlay() {
  return <NextOverlay entries={useContext(Nested)} />;
}

const Context = createContext<Overlays | null>(null);

/** Dialogs and sheets that a screen awaits. */
export function OverlayHost({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const next = useRef(0);
  const showing = useRef(0);
  const last = useRef({ count: 0, went: -Infinity });
  /** An iPhone that closes a modal while the one above it still leaves keeps it, empty and over the app. */
  const leavingFor = () => (Platform.OS === 'ios' ? Math.max(0, last.current.went + 600 - performance.now()) : 0);
  useEffect(() => {
    if (entries.length < last.current.count) last.current.went = performance.now();
    last.current.count = entries.length;
    if (!entries.at(-1)?.closed) return;
    const timer = setTimeout(() => setEntries(withoutLast), leavingFor());
    return () => clearTimeout(timer);
  }, [entries]);
  const open = <T,>(render: (close: (value?: T) => void) => ReactNode) => {
    next.current += 1;
    const id = next.current;
    showing.current += 1;
    return new Promise<T | undefined>((resolve) => {
      let done = false;
      const close = (value?: T) => {
        if (done) return;
        done = true;
        showing.current -= 1;
        const leaving = leavingFor() > 0;
        setEntries((all) => {
          const marked = all.map((e) => (e.id === id ? { ...e, closed: true } : e));
          return leaving ? marked : withoutLast(marked);
        });
        resolve(value);
      };
      setEntries((all) => [...all, { id, closed: false, render: () => render(close) }]);
    });
  };
  const value = { open, covered: () => showing.current > 0 };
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

/** Opens one thing at a time, and answers undefined to a second tap, which can land before the first thing shows. */
export function useAlone(): <T>(work: () => Promise<T>) => Promise<T | undefined> {
  const busy = useRef(false);
  return async (work) => {
    if (busy.current) return undefined;
    busy.current = true;
    try {
      return await work();
    } finally {
      busy.current = false;
    }
  };
}

/** Android opens no keyboard for a field that took focus before its dialog's window did, so the field takes it again. */
function openKeyboard() {
  if (Platform.OS !== 'android' || Keyboard.isVisible()) return;
  const field = TextInput.State.currentlyFocusedInput();
  field?.blur();
  field?.focus();
}

export function dialogLayout(width: number, height: number, keyboard: number, side: number, scale: number) {
  const low = keyboard ? isTight(height, keyboard) : height < 160 * Math.min(scale, 2);
  if (!low || width < 480) return null;
  return { width: Math.min(560, width - 2 * Math.max(space.md, side)), actions: 2 * space.lg + 64 * Math.min(scale, 2) };
}

/**
 * A card of glass over the dimmed screen: a title, the content, and the actions at the end. A tap outside or the back
 * button calls [onDismiss]. The card stays clear of the status bar and the keyboard.
 */
export function Dialog({
  title,
  children,
  actions,
  onDismiss,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onDismiss: () => void;
  /** With small margins, for a phone on its side. */
  compact?: boolean;
}) {
  const { colors: c } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const row = dialogLayout(width, height - safe.top, keyboard, Math.max(safe.left, safe.right), fontScale);
  const small = compact || row !== null || isTight(height - safe.top, keyboard);
  const gap = small ? space.xs : space.lg;
  const padding = small ? space.sm : space.lg;
  const { room, reveal, view } = useShownField(keyboard);
  const fieldRoom = Platform.OS === 'android' && !row ? Infinity : room;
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
        <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} onPress={onDismiss} />
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onDismiss}
          style={[
            styles.shrink,
            { width: row?.width ?? Math.min(440, width - 2 * Math.max(space.md, safe.left, safe.right)) },
            { marginTop: safe.top + gap, marginBottom: (keyboard > 0 ? 0 : safe.bottom) + gap },
          ]}>
          <GlassSurface strong style={styles.shrink} contentStyle={[styles.shrink, row && styles.rowInside, { padding, paddingBottom: small ? gap : padding }]}>
            <ScrollView {...view} style={row ? styles.rowContent : styles.dialogScroll} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false}>
              <NativeText accessibilityRole="header" maxFontSizeMultiplier={2} style={[type.title3, styles.dialogTitle, { color: c.labelPrimary }]}>
                {title}
              </NativeText>
              <FieldRoom.Provider value={fieldRoom}>
                <Reveal.Provider value={reveal}>{children}</Reveal.Provider>
              </FieldRoom.Provider>
            </ScrollView>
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
                <View style={[styles.actions, { paddingTop: gap }]}>{actions}</View>
              )}
            </LabelLimit.Provider>
          </GlassSurface>
        </View>
      </KeyboardAvoidingView>
      <NestedOverlay />
    </Modal>
  );
}

/** The text style of a dialog's content. */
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
 * A sheet of glass with a grabber, a little clear of the sides and the bottom of the screen. It is as tall as its
 * content, up to the status bar and above the keyboard. A pull past half its height, a tap outside or the back button
 * calls [onDismiss].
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
        <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} onPress={onDismiss} />
        <Animated.View
          {...(scrolls ? null : panHandlers)}
          accessibilityViewIsModal
          onAccessibilityEscape={onDismiss}
          accessibilityLabel={label}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
          style={[styles.sheet, { transform }]}>
          <GlassSurface strong radius={{ top: radii.panel, bottom: sheetCorner(keyboard, safe.bottom) }} style={styles.shrink} contentStyle={[styles.shrink, { paddingBottom: keyboard > 0 ? 0 : Math.max(0, safe.bottom - sheetGap) }]}>
            {/* TalkBack finds a Dismiss button in the area behind the sheet. VoiceOver can't go there, so the handle is one. */}
            <View
              testID="sheet-handle"
              {...(scrolls ? panHandlers : null)}
              {...(Platform.OS === 'ios' && { accessible: true, accessibilityRole: 'button', accessibilityLabel: 'Dismiss', onAccessibilityTap: onDismiss })}
              style={[styles.handleArea, tight && styles.lowHandle]}>
              <Grabber />
            </View>
            <SheetScrolls.Provider value={setScrolls}>{children}</SheetScrolls.Provider>
          </GlassSurface>
        </Animated.View>
      </KeyboardAvoidingView>
      <NestedOverlay />
    </Modal>
  );
}

export type MenuItem = { label: string; onPress: () => void };

const narrowestMenu = 160;

/** The button for more actions, and a menu of them over it. [tooltip] is what a screen reader says and what a long press shows. */
export function PopupMenuButton({ tooltip, items }: { tooltip: string; items: readonly MenuItem[] }) {
  const { colors: c } = useTheme();
  const { width, height } = useWindowDimensions();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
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
        style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: c.fillPress }]}>
        <Icon name="more" color={c.labelPrimary} />
      </Pressable>
      {bubble}
      {menu !== null ? (
        <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={closeMenu}>
          <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={closeMenu} />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={closeMenu}
            onLayout={(e) => setMenuHeight(e.nativeEvent.layout.height)}
            style={[styles.menu, { top: Math.min(menu.top, height - menuHeight - space.xs), right: menu.right }]}>
            <GlassSurface strong radius={radii.card + menuInset} contentStyle={styles.menuItems}>
              {items.map((item) => (
                <MenuRow
                  key={item.label}
                  label={item.label}
                  onPress={() => {
                    closeMenu();
                    item.onPress();
                  }}
                />
              ))}
            </GlassSurface>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** The height of a sheet's handle above a keyboard in landscape. */
export const lowHandle = 20;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shrink: { flexShrink: 1 },
  dialogTitle: { marginBottom: space.sm },
  dialogScroll: { flexGrow: 0 },
  rowInside: { flexDirection: 'row', gap: space.xs },
  rowContent: { flex: 1 },
  actionScroll: { flexGrow: 0, flexShrink: 0 },
  actionColumn: { flexDirection: 'column-reverse', gap: space.xs },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: space.xs },
  sheetFrame: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: sheetGap },
  sheet: { flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', marginBottom: sheetGap },
  handleArea: { height: 48, alignItems: 'center', justifyContent: 'center' },
  lowHandle: { height: lowHandle },
  touch: { padding: touchInset },
  iconButton: { width: space.tapMin, height: space.tapMin, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  menu: { position: 'absolute', minWidth: narrowestMenu, maxWidth: 280 },
  menuItems: { padding: menuInset },
});
