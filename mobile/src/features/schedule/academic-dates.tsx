import { StyleSheet, View } from 'react-native';

import { useServices } from '@/app-services';
import { SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { dayLabel, dayOf } from '@/features/today/day-plan';
import { datesIn, type AcademicDate } from '@/lib/campus/academic-calendar';
import type { AppColors } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const colorOf = (c: AppColors, kind: AcademicDate['kind']) =>
  kind === 'holiday' || kind === 'break' ? c.success : kind === 'finals' ? c.danger : kind === 'deadline' ? c.warning : c.accentFill;

const label = (iso: string) => dayLabel(dayOf(iso));

/** What the registrar's calendar has from [from] to [to], a line for each. */
export function AcademicDates({ from, to, title }: { from: string; to: string; title?: string }) {
  const { academic } = useServices();
  const { colors: c } = useTheme();
  const dates = datesIn(academic, from, to);
  if (dates.length === 0) return null;
  return (
    <View style={styles.list}>
      {title === undefined ? null : <SectionLabel>{title}</SectionLabel>}
      {dates.map(({ kind, name, start, end, note }) => (
        <View key={name + start} accessible style={styles.line}>
          <View style={[styles.dot, { backgroundColor: colorOf(c, kind) }]} />
          <View style={styles.text}>
            <Text style={[type.footnote, styles.name]}>{name}</Text>
            <Text style={type.footnote} color="labelSecondary">{`${start === end ? label(start) : `${label(start)} – ${label(end)}`}${note === undefined ? '' : `. ${note}`}`}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.xxs, marginBottom: space.xs },
  line: { flexDirection: 'row', gap: space.xs },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  text: { flex: 1 },
  name: { fontWeight: '600' },
});
