import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type ScaledSize, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { pageWidth } from '@/components/panel-layout';
import { Text } from '@/components/text';
import { wholeTimes } from '@/lib/format';
import { secondLine, toneColor, toneWash, withAlpha, type ColorToken, type Tone } from '@/theme/colors';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** A small pill with a word in it, and a dot in the color of its tone. */
export function StatusPill({ label, tone = 'accent', dot = true }: { label: string; tone?: Tone; dot?: boolean }) {
  const { colors: c } = useTheme();
  const { wash, line } = toneWash(c, tone);
  return (
    <View style={[styles.pill, { backgroundColor: wash }, edge(line)]}>
      {dot ? <View style={[styles.dot, { backgroundColor: toneColor(c, tone) }]} /> : null}
      <Text style={[type.caption, styles.pillText]}>{label}</Text>
    </View>
  );
}

export type ClassRole = 'next' | 'now' | 'later' | 'past';

/** The room of a class. With [onPress] it is a button that a screen reader calls [label]. */
export type ClassRoom = { text: string; icon?: IconName; onPress?: () => void; label?: string; spoken?: string };

/** The width that a class card has left beside its time and its name. Below 0, the name goes under the time. */
const roomBeside = (window: ScaledSize): number => pageWidth(window) - 2 * cardInset - (timeWidth + mainWidth) * window.fontScale - columnGap;

/** Where the names of a day's classes start, for a line between two cards. */
export const nameInset = (window: ScaledSize): number => cardInset + (roomBeside(window) < 0 ? 0 : timeWidth * window.fontScale + columnGap);

/**
 * One class of a day: its time in a column, its name with a pill for the role, its room, and [trailing] beside them or,
 * where the text needs the room, under them. The name of the class that is on goes over [trailing], so that its pill fits
 * beside it. [action] is the main button. A class that is over has weaker colors.
 */
export function ClassCard({
  role,
  start,
  end,
  title,
  room,
  flag,
  trailing,
  action,
}: {
  role: ClassRole;
  start: string;
  end: string;
  title: string;
  room: ClassRoom;
  /** What is wrong with the room. */
  flag?: string;
  trailing?: ReactNode;
  action?: ReactNode;
}) {
  const { colors: c } = useTheme();
  const window = useWindowDimensions();
  const { fontScale } = window;
  const rest = roomBeside(window);
  const stacked = rest < 0;
  const beside = rest >= columnGap + (role === 'next' ? 48 : 96);
  const aside = trailing === undefined || trailing === null ? null : <View style={styles.trailing}>{trailing}</View>;
  const under = beside && role === 'now' && aside !== null;
  const past = role === 'past';
  const line = role === 'next' ? edge(c.accentLine, 1.5) : role === 'now' ? edge(withAlpha(c.success, 0.6), 1.5) : null;
  const strong = past ? 'labelSecondary' : 'labelPrimary';
  return (
    <View style={[styles.classCard, { backgroundColor: past ? withAlpha(c.fill, 0.03) : c.fill }, line]}>
      <View key={String(stacked)} style={stacked ? styles.classColumn : styles.classRow}>
        <View accessible accessibilityLabel={`${start}–${end}`} style={{ width: timeWidth * fontScale }}>
          <Text style={[type.footnote, styles.time]} color={strong}>{start}</Text>
          <Text style={[type.footnote, styles.until]} color="labelSecondary">{end}</Text>
        </View>
        <View style={[styles.classMain, !stacked && styles.grow]}>
          <View style={styles.classTitle}>
            <Text style={[type.headline, styles.shrink]} color={strong}>{title}</Text>
            {role === 'next' ? <StatusPill label="Next" /> : null}
            {role === 'now' ? <StatusPill label="Now" tone="success" /> : null}
          </View>
          {under ? (
            <View style={styles.roomRow}>
              <View style={styles.grow}><Room {...room} past={past} /></View>
              {aside}
            </View>
          ) : (
            <Room {...room} past={past} />
          )}
        </View>
        {beside && !under ? aside : null}
      </View>
      {beside ? null : aside}
      {flag !== undefined ? (
        <View style={styles.flag}>
          <Icon name="warn" size={18} color={c.warning} />
          <Text style={[type.footnote, styles.grow]}>{flag}</Text>
        </View>
      ) : null}
      {action !== undefined && action !== null ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

function Room({ text, icon, onPress, label, spoken, past }: ClassRoom & { past: boolean }) {
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const words = (color: ColorToken) => <Text style={[type.footnote, styles.shrink]} color={color}>{text}</Text>;
  if (onPress === undefined) return words('labelSecondary');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: spoken ?? text }}
      onPress={onPress}
      hitSlop={{ top: 14, bottom: 12, left: space.xs, right: space.xs }}
      style={({ pressed }) => [styles.room, pressed && { backgroundColor: c.fillPress }]}>
      {({ pressed }) => (
        <>
          {icon === undefined ? null : (
            <View style={{ height: type.footnote.lineHeight! * fontScale, justifyContent: 'center' }}>
              <Icon name={icon} size={15} color={past ? c.labelTertiary : c.accentFill} />
            </View>
          )}
          {words(past ? secondLine(pressed) : 'labelPrimary')}
        </>
      )}
    </Pressable>
  );
}

/**
 * A class in the list of a day: [when] in a column beside its name and [lines], or over them where the text needs the
 * room. It has no button of its own. [flagged] marks a class that needs a look.
 */
export function ClassLine({ when, title, lines, pressed, selected = false, flagged = false }: {
  when: string;
  title: string;
  lines: readonly string[];
  pressed: boolean;
  selected?: boolean;
  flagged?: boolean;
}) {
  const { colors: c } = useTheme();
  const window = useWindowDimensions();
  const fits = (column: number) => (column + mainWidth) * window.fontScale + 3 * columnGap <= pageWidth(window);
  const column = [timeOnOneLine, timeOnTwoLines].find(fits);
  const line = selected ? edge(c.accentLine) : flagged ? edge(withAlpha(c.warning, 0.5), 1.5) : null;
  return (
    // Yoga keeps the widths of a column in a row unless the view is new.
    <View key={String(column)} style={[styles.classLine, column !== undefined && styles.beside, { backgroundColor: pressed ? c.fillPress : selected ? c.accentTint : c.fill }, line]}>
      <Text style={[type.footnote, styles.until, column !== undefined && [styles.when, { width: column * window.fontScale }]]} color={secondLine(pressed)}>
        {wholeTimes(when)}
      </Text>
      <View style={[styles.lineMain, column !== undefined && styles.grow]}>
        <Text style={type.headline}>{title}</Text>
        {lines.map((text) => <Text key={text} style={type.footnote} color={secondLine(pressed)}>{text}</Text>)}
      </View>
    </View>
  );
}

/** A group of rows or lines on a fill. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.fill }, edge(c.separator), style]}>{children}</View>;
}

/** The small heading over a part of a page. [spoken] is false in a button that says it, [flush] is for a part without rows of its own fill. */
export function SectionLabel({ children, spoken = true, flush = false }: { children: string; spoken?: boolean; flush?: boolean }) {
  return (
    <View style={[styles.section, flush && styles.flush]}>
      <Text accessibilityRole={spoken ? 'header' : undefined} style={[type.caption, styles.sectionText]} color="labelSecondary">{children}</Text>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.divider, { backgroundColor: c.separator }, style]} />;
}

/** The columns of a class at the normal text size. */
const timeWidth = 64;
const mainWidth = 118;
/** Room for `10:40 AM–11:45 AM` in the footnote size, and for `10:40 AM–`. */
const timeOnOneLine = 124;
const timeOnTwoLines = 72;
const cardInset = 10;
const columnGap = 10;

const styles = StyleSheet.create({
  pill: { minHeight: 22, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 2, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { fontWeight: '600', flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: radii.pill },
  classCard: { borderRadius: radii.card, padding: cardInset, overflow: 'hidden' },
  classRow: { flexDirection: 'row', alignItems: 'center', gap: columnGap },
  classColumn: { gap: space.xxs },
  classMain: { gap: 2 },
  roomRow: { flexDirection: 'row', alignItems: 'center', gap: columnGap },
  classLine: { minHeight: 56, gap: 2, marginBottom: space.xxs, paddingHorizontal: cardInset, paddingVertical: space.xs, borderRadius: radii.card },
  beside: { flexDirection: 'row', gap: columnGap },
  when: { paddingTop: 3 },
  lineMain: { gap: 1 },
  classTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 },
  time: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  until: { fontVariant: ['tabular-nums'] },
  room: { flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'flex-start', gap: space.xxs, borderRadius: radii.tile },
  shrink: { flexShrink: 1 },
  trailing: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' },
  flag: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs, marginTop: space.xs },
  grow: { flex: 1 },
  action: { marginTop: space.xs },
  card: { borderRadius: radii.card, overflow: 'hidden' },
  section: { paddingTop: space.md, paddingBottom: space.xxs, paddingHorizontal: space.sm },
  flush: { paddingHorizontal: 0 },
  sectionText: { fontWeight: '600', letterSpacing: 0.7, textTransform: 'uppercase' },
  divider: { height: 1, alignSelf: 'stretch' },
});
