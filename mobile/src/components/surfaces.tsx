import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Text } from '@/components/text';
import { toneColor, toneWash, withAlpha, type Tone } from '@/theme/colors';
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

export type ClassRole = 'next' | 'now' | 'later';

/**
 * One class: when, what, where, and for the next one how to get there. [arrival] and [flag] are optional lines,
 * [trailing] sits beside the room, and [action] is the main button.
 */
export function ClassCard({
  role,
  time,
  title,
  room,
  header,
  arrival,
  arrivalIcon = 'walk',
  flag,
  trailing,
  extra,
  action,
  onPress,
}: {
  role: ClassRole;
  time: string;
  title: string;
  room: string;
  /** Something above the time, such as how this class follows the one before it. */
  header?: ReactNode;
  arrival?: string;
  arrivalIcon?: IconName;
  flag?: string;
  trailing?: ReactNode;
  /** More under the lines above. */
  extra?: ReactNode;
  action?: ReactNode;
  /** Makes the whole card tappable. */
  onPress?: () => void;
}) {
  const { colors: c } = useTheme();
  const line = role === 'next' ? edge(c.accentLine, 1.5) : role === 'now' ? edge(withAlpha(c.success, 0.6), 1.5) : undefined;
  const content = (
    <>
      {header !== undefined && header !== null ? <View style={styles.below}>{header}</View> : null}
      <View style={styles.line}>
        <Text style={[type.subhead, styles.grow]} color="labelSecondary">
          {time}
        </Text>
        {role === 'next' ? <StatusPill label="Next" /> : null}
        {role === 'now' ? <StatusPill label="Now" tone="success" /> : null}
      </View>
      <Text style={[type.headline, styles.title]}>{title}</Text>
      <View style={styles.line}>
        <Text style={[type.callout, styles.grow]} color="labelSecondary">
          {room}
        </Text>
        {trailing}
      </View>
      {arrival !== undefined ? (
        <View style={[styles.top, styles.gapAbove]}>
          <Icon name={arrivalIcon} color={c.accentFill} />
          <Text style={[type.headline, styles.grow]}>{arrival}</Text>
        </View>
      ) : null}
      {flag !== undefined ? (
        <View style={[styles.top, styles.gapAbove]}>
          <Icon name="warn" size={20} color={c.warning} />
          <Text style={[type.subhead, styles.grow]}>{flag}</Text>
        </View>
      ) : null}
      {extra !== undefined && extra !== null ? <View style={styles.gapAbove}>{extra}</View> : null}
      {action !== undefined && action !== null ? <View style={styles.action}>{action}</View> : null}
    </>
  );
  const card = [styles.classCard, { backgroundColor: c.fill }, line];
  if (onPress === undefined) return <View style={card}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, pressed && { backgroundColor: c.fillHover }]}>
      {content}
    </Pressable>
  );
}

/** A group of rows or lines on a fill. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.fill }, edge(c.separator), style]}>{children}</View>;
}

/** The title of a page, with its buttons beside it. */
export function LargeTitleHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" variant="displayMedium" style={styles.grow}>
        {title}
      </Text>
      {actions}
    </View>
  );
}

/** The small heading over a part of a page. */
export function SectionLabel({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.section, style]}>
      <Text accessibilityRole="header" style={[type.caption, styles.sectionText]} color="labelSecondary">{children}</Text>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.divider, { backgroundColor: c.separator }, style]} />;
}

const styles = StyleSheet.create({
  pill: { minHeight: 22, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 2, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { fontWeight: '600', flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: radii.pill },
  classCard: { borderRadius: radii.card, padding: space.sm, overflow: 'hidden' },
  below: { marginBottom: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  grow: { flex: 1 },
  title: { marginTop: space.xxs, marginBottom: 2 },
  gapAbove: { marginTop: space.xs },
  action: { marginTop: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: space.tapMin },
  card: { borderRadius: radii.card, overflow: 'hidden' },
  section: { paddingTop: space.md, paddingBottom: space.xxs },
  sectionText: { fontWeight: '600', letterSpacing: 0.7, textTransform: 'uppercase' },
  divider: { height: 1, alignSelf: 'stretch' },
});
