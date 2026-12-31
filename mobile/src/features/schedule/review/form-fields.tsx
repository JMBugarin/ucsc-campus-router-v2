import { useContext, useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Reveal } from '@/components/keyboard';
import { Text } from '@/components/text';
import { dayCodes, dayNames, weekOrder } from '@/lib/format';
import { secondLine } from '@/theme/colors';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import type { FormField, Issue } from './class-draft';

/** A part of the form with what is wrong in it. A new [issue] about it scrolls it into view. */
export function FormPart({ field, issue, children }: { field: FormField; issue: Issue | null; children: ReactNode }) {
  const { colors: c } = useTheme();
  const reveal = useContext(Reveal);
  const ref = useRef<ComponentRef<typeof View>>(null);
  const mine = issue?.field === field ? issue : null;
  useEffect(() => {
    if (mine !== null && ref.current !== null) reveal(ref.current);
  }, [mine, reveal]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
      {mine === null ? null : (
        <View accessibilityLiveRegion="polite" style={styles.issue}>
          <Icon name="warn" size={18} color={c.danger} />
          <Text style={[type.subhead, styles.grow]}>{mine.text}</Text>
        </View>
      )}
    </View>
  );
}

export const PartLabel = ({ children }: { children: string }) => <Text variant="bodySmall" style={styles.label}>{children}</Text>;

/** A field that shows a time or a date and opens the phone's picker for it. */
export function PickField({ label, value, icon, invalid, onPress }: { label: string; value: string | null; icon: IconName; invalid: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value ?? 'not set'}`} onPress={onPress} style={styles.pick}>
      {({ pressed }) => (
        <>
          <PartLabel>{label}</PartLabel>
          <View style={[styles.value, { backgroundColor: pressed ? c.fillPress : c.fill }, invalid ? edge(c.danger, 1.5) : edge(c.separator)]}>
            <Text style={[type.callout, styles.grow]} color={value === null ? secondLine(pressed) : 'labelPrimary'}>
              {value ?? 'Choose'}
            </Text>
            {width >= 380 * fontScale ? <Icon name={icon} size={18} color={c.labelSecondary} /> : null}
          </View>
        </>
      )}
    </Pressable>
  );
}

const dayGap = 4;

/** One button for each weekday, on one line where the text size leaves room for it. */
export function DayPicker({ days, invalid, onChange }: { days: readonly number[]; invalid: boolean; onChange: (days: number[]) => void }) {
  const { colors: c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const room = Math.min(440, width - 2 * space.md) - 2 * space.lg;
  const perRow = [7, 4, 3].find((n) => n * 28 * fontScale + (n - 1) * dayGap <= room) ?? 2;
  const rows = Array.from({ length: Math.ceil(dayCodes.length / perRow) }, (_, r) => Array.from({ length: perRow }, (_, i) => r * perRow + i));
  return (
    <View style={styles.days}>
      {rows.map((row) => (
        <View key={row[0]} style={styles.dayRow}>
          {row.map((at) => {
            const day = weekOrder[at];
            if (day === undefined) return <View key={`empty ${at}`} style={styles.grow} />;
            const selected = days.includes(day);
            const line = invalid ? edge(c.danger, 1.5) : edge(selected ? c.accentLine : c.separator);
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={dayNames[day]}
                accessibilityState={{ selected }}
                onPress={() => onChange(selected ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b))}
                style={({ pressed }) => [styles.day, { backgroundColor: pressed ? c.fillPress : selected ? c.accentTint : c.fill }, line]}>
                <Text variant="labelLarge" numberOfLines={1}>{dayCodes[day]}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  issue: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingTop: space.xxs },
  label: { fontWeight: '600' },
  pick: { paddingTop: space.xs, gap: space.xxs },
  value: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: space.xxs, paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radii.control },
  days: { gap: dayGap },
  dayRow: { flexDirection: 'row', gap: dayGap },
  day: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control },
});
