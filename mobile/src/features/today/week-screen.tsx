import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { IconButton } from '@/components/buttons';
import { PanelPage } from '@/components/panel';
import { pageWidth } from '@/components/panel-layout';
import { sectionText } from '@/components/surfaces';
import { Text } from '@/components/text';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { clock12 } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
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
    <PanelPage title="Week" onBack={() => router.back()}>
      <View style={styles.row}>
        <IconButton icon="back" tooltip="Previous week" onPress={start.isAfter(span.first) ? () => setStart(weeks(-1)) : null} />
        <Text variant="titleMedium" style={styles.range}>
          {dayLabel(start)} to {dayLabel(end)}
        </Text>
        <IconButton icon="chevron" tooltip="Next week" onPress={end.isBefore(span.last) ? () => setStart(weeks(1)) : null} />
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
    </PanelPage>
  );
}

const timeWidth = 124;

/** A day under its name, with a row for each class. The whole day is one button, which opens it in Today. */
function WeekRow({ day, isToday, isShown, onPress }: { day: WeekDay; isToday: boolean; isShown: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  const window = useWindowDimensions();
  const { fontScale } = window;
  const stacked = (timeWidth + 110) * fontScale > pageWidth(window) - 30;
  const name = isToday ? `Today, ${dayLabel(day.day)}` : dayLabel(day.day);
  const times = day.classes.map((o) => `${clock12(o.start.hour, o.start.minute)}–${clock12(o.end.hour, o.end.minute)}`);
  const spoken = day.classes.map((o, i) => `${o.label}, ${times[i]}, ${o.meeting.location || 'No room'}.`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`${name}.`, weekDayText(day), ...spoken].join(' ')}
      accessibilityState={{ selected: isShown }}
      onPress={onPress}>
      {({ pressed }) => {
        const face = [styles.class, !stacked && styles.beside, { backgroundColor: pressed ? c.fillPress : isShown ? c.accentTint : c.fill }, isShown && edge(c.accentLine)];
        return (
          <>
            <View style={styles.name}>
              <Text style={[type.caption, sectionText]} color="labelSecondary">{name}</Text>
            </View>
            {day.classes.length === 0 ? (
              <View style={face}>
                <Text style={type.footnote} color="labelSecondary">{weekDayText(day)}</Text>
              </View>
            ) : null}
            {day.classes.map((o, i) => (
              <View key={`${stacked}|${i}`} style={face}>
                <Text style={[type.footnote, styles.time, !stacked && { width: timeWidth * fontScale }]} color="labelSecondary">{times[i]}</Text>
                <View style={[styles.main, !stacked && styles.grow]}>
                  <Text style={[type.callout, styles.course]}>{o.label}</Text>
                  <Text style={type.caption} color="labelSecondary">{o.meeting.location || 'No room'}</Text>
                </View>
              </View>
            ))}
          </>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  range: { flex: 1, textAlign: 'center' },
  name: { paddingTop: space.md, paddingBottom: space.xxs, paddingHorizontal: space.sm },
  class: { justifyContent: 'center', marginBottom: space.xxs, paddingHorizontal: 10, paddingVertical: space.xs, borderRadius: radii.card, minHeight: space.tapMin },
  beside: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
  time: { fontVariant: ['tabular-nums'] },
  main: { gap: 1 },
  course: { fontWeight: '600' },
});
