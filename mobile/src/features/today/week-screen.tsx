import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { IconButton } from '@/components/buttons';
import { ListTile } from '@/components/fields';
import { Icon } from '@/components/icon';
import { edge } from '@/components/surfaces';
import { Text } from '@/components/text';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { dayLabel, type Day } from './day-plan';
import { scheduleSpan, weekDayText, weekFrom, type WeekDay } from './week';

/** A week at a glance, from the schedule saved on the phone. Tapping a day opens it in Today. */
export function WeekScreen() {
  const s = useServices();
  const router = useRouter();
  const meetings = valueOf(useStore(s.schedule)) ?? [];
  const viewed = useStore(s.viewedDay);
  const [chosenStart, setStart] = useState<Day | null>(null);
  const nowPacific = pacificTime(s.clock());
  const today = utcDay(nowPacific.year, nowPacific.month, nowPacific.day);
  const start = chosenStart ?? today;
  const span = scheduleSpan(meetings, today);
  const week = weekFrom({ meetings, start, holidays: holidaysOf(s.terms) });
  const weeks = (n: number) => utcDay(start.year, start.month, start.day + 7 * n);
  const end = week[week.length - 1]!.day;
  const shownIso = isoDate(viewed ?? today);
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.list}>
        <View style={styles.row}>
          <IconButton icon="chevron_left" tooltip="Previous week" onPress={start.isAfter(span.first) ? () => setStart(weeks(-1)) : null} />
          <Text variant="titleMedium" style={styles.range}>
            {dayLabel(start)} to {dayLabel(end)}
          </Text>
          <IconButton icon="chevron_right" tooltip="Next week" onPress={end.isBefore(span.last) ? () => setStart(weeks(1)) : null} />
        </View>
        {week.map((d) => (
          <WeekRow
            key={isoDate(d.day)}
            day={d}
            isToday={isoDate(d.day) === isoDate(today)}
            isShown={isoDate(d.day) === shownIso}
            onPress={() => {
              s.viewedDay.show(d.day);
              router.back();
            }}
          />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function WeekRow({ day, isToday, isShown, onPress }: { day: WeekDay; isToday: boolean; isShown: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  const quiet = day.classes.length === 0;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surfaceContent },
        isShown ? edge(c.accentFill, 2) : edge(c.separator),
      ]}>
      <ListTile
        title={isToday ? `Today, ${dayLabel(day.day)}` : dayLabel(day.day)}
        subtitle={weekDayText(day)}
        selected={isShown}
        textColor={quiet ? c.labelSecondary : undefined}
        trailing={<Icon name="chevron_right" color={isShown ? c.accentFill : c.labelSecondary} />}
        onPress={onPress}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { padding: space.md },
  row: { flexDirection: 'row', alignItems: 'center' },
  range: { flex: 1, textAlign: 'center' },
  card: { marginTop: space.xs, borderRadius: 12, overflow: 'hidden' },
});
