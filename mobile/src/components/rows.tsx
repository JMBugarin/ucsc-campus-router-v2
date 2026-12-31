import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { SwitchTrack } from '@/components/fields';
import { Icon, type IconName } from '@/components/icon';
import { Text } from '@/components/text';
import { categoryInk, withAlpha, type Category } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

/** The icon of a row on a tile in the color of its category, or without color. */
export function IconTile({ name, category }: { name: IconName; category?: Category }) {
  const { colors: c, dark } = useTheme();
  const ink = category === undefined ? c.labelSecondary : categoryInk(category, dark);
  return (
    <View style={[styles.tile, { backgroundColor: category === undefined ? c.fill : withAlpha(ink, 0.15) }]}>
      <Icon name={name} size={18} color={ink} />
    </View>
  );
}

/**
 * A row in a list: an icon tile, a title with a line under it, and something at the end. A row that opens something
 * has a chevron there. [flagged] puts a warning before the second line.
 */
export function ListRow({
  icon,
  category,
  title,
  subtitle,
  trailing,
  flagged = false,
  quiet = false,
  flush = false,
  selected,
  onPress,
}: {
  icon?: IconName;
  category?: Category;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  flagged?: boolean;
  /** The title in the secondary color, for a row with nothing in it. */
  quiet?: boolean;
  /** Without space at the sides, for a row in a card that has its own. */
  flush?: boolean;
  /** Whether it is the chosen one, for a list to choose from. */
  selected?: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useTheme();
  const layout = [styles.row, flush && styles.flush];
  const content = (
    <>
      {icon === undefined ? null : <IconTile name={icon} category={category} />}
      <View style={styles.grow}>
        <Text style={[type.body, styles.title]} color={quiet ? 'labelSecondary' : 'labelPrimary'}>{title}</Text>
        {subtitle === undefined ? null : (
          <View style={styles.second}>
            {flagged ? <Icon name="warn" size={18} color={c.warning} /> : null}
            <Text style={[type.subhead, styles.grow]} color={flagged ? 'labelPrimary' : 'labelSecondary'}>{subtitle}</Text>
          </View>
        )}
      </View>
      {trailing ?? (onPress === undefined || selected === false ? null : selected ? <Icon name="check" size={18} color={c.accentLine} /> : <Icon name="chevron" size={18} color={c.labelTertiary} />)}
    </>
  );
  if (onPress === undefined) return <View style={layout}>{content}</View>;
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [layout, styles.touch, pressed && { backgroundColor: c.fill }]}>
      {content}
    </Pressable>
  );
}

/** A row with a switch at the end. A tap anywhere on the row changes it. A null [onValueChange] is a switch that cannot change now. */
export function SwitchRow({ title, subtitle, value, onValueChange }: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: ((on: boolean) => void) | null;
}) {
  const enabled = onValueChange !== null;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={subtitle === undefined ? title : `${title}, ${subtitle}`}
      accessibilityState={{ checked: value, disabled: !enabled }}
      disabled={!enabled}
      onPress={() => onValueChange?.(!value)}
      style={[styles.row, styles.flush]}>
      <View style={styles.grow}>
        <Text style={[type.body, styles.title]}>{title}</Text>
        {subtitle === undefined ? null : <Text style={type.subhead} color="labelSecondary">{subtitle}</Text>}
      </View>
      <SwitchTrack value={value} enabled={enabled} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { width: 28, height: 28, borderRadius: radii.tile, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 56, paddingHorizontal: space.sm, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flush: { paddingHorizontal: 0 },
  touch: { borderRadius: radii.card },
  grow: { flex: 1 },
  title: { fontWeight: '600' },
  second: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
});
