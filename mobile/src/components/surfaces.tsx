import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAnnouncement } from '@/components/announcement';
import { TextButton } from '@/components/buttons';
import { GlassSurface } from '@/components/glass';
import { Icon, type IconName } from '@/components/icon';
import { LinearProgress } from '@/components/progress';
import { Text } from '@/components/text';
import { statusFill, statusOn, withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { roles, type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** A line just inside a card's edge. It takes no room, as on a Material shape. */
export const edge = (color: string, width = 1) =>
  ({ outlineStyle: 'solid', outlineColor: color, outlineWidth: width, outlineOffset: -width }) as const;

/** A status that always carries a word, never colour alone: `ok`, `tight`, `late` or anything else for `?`. */
export function StatusChip({ status }: { status: string }) {
  const { colors: c } = useTheme();
  const label = status === 'ok' ? 'OK' : status === 'tight' ? 'Tight' : status === 'late' ? 'Late' : '?';
  return (
    <View style={[styles.chip, { backgroundColor: statusFill(c, status) }]}>
      <Text style={[type.footnote, styles.chipText, { color: statusOn(c, status) }]}>{label}</Text>
    </View>
  );
}

/** A small pill with a word in it, such as Next or Now. */
export function RoleChip({ label, fill, onFill }: { label: string; fill?: string; onFill?: string }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: fill ?? c.accentFill }]}>
      <Text style={[type.footnote, styles.chipText, { color: onFill ?? c.accentOnFill }]}>{label}</Text>
    </View>
  );
}

export type ClassRole = 'next' | 'now' | 'later';

/**
 * One class on a solid surface: when, what, where, and for the next one how to get there. [arrival] and [flag] are
 * optional lines, [trailing] sits beside the room, and [action] is a solid prominent button.
 */
export function ClassCard({
  role,
  time,
  title,
  room,
  header,
  arrival,
  arrivalIcon = 'directions_walk',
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
  const line = role === 'next' ? edge(c.accentFill, 2) : role === 'now' ? edge(c.statusOkFill, 2) : edge(c.separator);
  const content = (
    <>
      {header !== undefined && header !== null ? <View style={styles.below}>{header}</View> : null}
      <View style={styles.line}>
        <Text style={[type.subhead, styles.grow]} color="labelSecondary">
          {time}
        </Text>
        {role === 'next' ? <RoleChip label="Next" /> : null}
        {role === 'now' ? <RoleChip label="Now" fill={c.statusOkFill} onFill={c.statusOkOn} /> : null}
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
          <Icon name={arrivalIcon} color={c.accentText} />
          <Text style={[type.headline, styles.grow]} color="accentText">
            {arrival}
          </Text>
        </View>
      ) : null}
      {flag !== undefined ? (
        <View style={[styles.top, styles.gapAbove]}>
          <Icon name="warning_amber_rounded" color={c.statusTightFill} />
          <Text style={[type.subhead, styles.grow]}>{flag}</Text>
        </View>
      ) : null}
      {extra !== undefined && extra !== null ? <View style={styles.gapAbove}>{extra}</View> : null}
      {action !== undefined && action !== null ? <View style={styles.action}>{action}</View> : null}
    </>
  );
  const card = [styles.classCard, { backgroundColor: c.surfaceContent }, line];
  if (onPress === undefined) return <View style={card}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: withAlpha(c.labelPrimary, 0.1) }}
      style={({ pressed }) => [card, pressed && Platform.OS !== 'android' && { backgroundColor: c.surfaceRaised }]}>
      {content}
    </Pressable>
  );
}

export type BannerKind = 'offline' | 'stale' | 'updating';

/** Says plainly that what is on screen comes from the phone's memory, or that it is asking again. */
export function StatusBanner({
  kind,
  title,
  body,
  actionLabel,
  onAction,
}: {
  kind: BannerKind;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors: c } = useTheme();
  useAnnouncement(`${title}. ${body}`);
  const icon: IconName = kind === 'offline' ? 'cloud_off_outlined' : kind === 'stale' ? 'schedule' : 'sync';
  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: c.bannerFill }]}>
      <View style={styles.line}>
        <Icon name={icon} color={c.accentText} />
        <Text style={[type.headline, styles.grow]}>{title}</Text>
      </View>
      <Text style={[type.subhead, styles.gapAbove]}>{body}</Text>
      {kind === 'updating' ? <LinearProgress style={styles.gapAbove} /> : null}
      {actionLabel !== undefined ? (
        <View style={styles.start}>
          <TextButton label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * What a screen shows while a server that has sat idle wakes up: a progress bar at once and, if the wait drags on,
 * the reason. It is glass over the map and a solid card on a list.
 */
export function WakingCard({
  glass = false,
  afterMs = 0,
  title = 'Waking the server',
  body = 'Still working. The server may be waking up after sitting idle, which can take up to a minute.',
}: {
  glass?: boolean;
  /** How long to wait before saying why. Zero says it at once. */
  afterMs?: number;
  title?: string;
  body?: string;
}) {
  const { colors: c } = useTheme();
  const [explaining, setExplaining] = useState(afterMs === 0);
  useEffect(() => {
    if (afterMs === 0) return;
    const timer = setTimeout(() => setExplaining(true), afterMs);
    return () => clearTimeout(timer);
  }, [afterMs]);
  const content = (
    <View style={styles.padded}>
      <LinearProgress />
      {explaining ? (
        <>
          <Text accessibilityLiveRegion="polite" style={[type.headline, styles.gapAbove]}>
            {title}
          </Text>
          <Text style={[type.subhead, styles.gapAbove]} color="labelSecondary">
            {body}
          </Text>
        </>
      ) : null}
    </View>
  );
  if (glass) return <GlassSurface>{content}</GlassSurface>;
  return <View style={[styles.waking, { backgroundColor: c.surfaceContent, borderColor: c.separator }]}>{content}</View>;
}

/** A row in a solid list, such as a search result. [flagged] puts a warning with a sentence under the title. */
export function ListRow({
  title,
  subtitle,
  icon = 'place_outlined',
  flagged = false,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  flagged?: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessible
      accessibilityRole={onPress === undefined ? undefined : 'button'}
      disabled={onPress === undefined}
      onPress={onPress}
      android_ripple={onPress === undefined ? undefined : { color: withAlpha(c.labelPrimary, 0.1) }}
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: pressed && Platform.OS !== 'android' ? c.surfaceRaised : c.surfaceContent },
      ]}>
      <Icon name={icon} color={c.labelSecondary} />
      <View style={styles.grow}>
        <Text style={type.body}>{title}</Text>
        {subtitle !== undefined ? (
          <View style={styles.top}>
            {flagged ? <Icon name="warning_amber_rounded" size={18} color={c.statusTightFill} /> : null}
            <Text style={[type.subhead, styles.grow]} color={flagged ? 'labelPrimary' : 'labelSecondary'}>
              {subtitle}
            </Text>
          </View>
        ) : null}
      </View>
      {onPress !== undefined ? <Icon name="chevron_right" color={c.labelTertiary} /> : null}
    </Pressable>
  );
}

/** The large title that opens a tab, with round glass buttons beside it. */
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

/** A solid rounded group for settings rows. */
export function GroupCard({ children }: { children: ReactNode }) {
  const { colors: c } = useTheme();
  return <View style={[styles.group, { backgroundColor: c.surfaceContent }, edge(c.separator)]}>{children}</View>;
}

/** Material's `Card` in the app theme: solid, rounded, a hairline edge, a little space above and below. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.surfaceContent }, edge(c.separator), style]}>{children}</View>;
}

/** A 1 pt separator line. */
export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[styles.divider, { backgroundColor: c.separator }, style]} />;
}

/** The secondary text style of a Material `ListTile` subtitle. */
export const subtitleStyle = roles.bodyMedium;

const styles = StyleSheet.create({
  chip: { borderRadius: radii.pill, paddingHorizontal: space.sm, paddingVertical: space.xxs, alignSelf: 'center' },
  chipText: { fontWeight: '600' },
  classCard: { borderRadius: radii.xl, padding: space.md, overflow: 'hidden' },
  below: { marginBottom: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  grow: { flex: 1 },
  title: { marginTop: space.xs, marginBottom: space.xxs },
  gapAbove: { marginTop: space.xs },
  action: { marginTop: space.sm },
  banner: { borderRadius: radii.lg, paddingTop: space.md, paddingHorizontal: space.md, paddingBottom: space.sm },
  start: { alignItems: 'flex-start' },
  padded: { padding: space.md },
  waking: { borderRadius: radii.glass, borderWidth: 1 },
  listRow: {
    minHeight: 56,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  group: { borderRadius: radii.xl, paddingHorizontal: space.md, paddingVertical: space.sm, overflow: 'hidden' },
  card: { borderRadius: radii.xl, marginVertical: space.xxs, overflow: 'hidden' },
  divider: { height: 1, alignSelf: 'stretch' },
});
