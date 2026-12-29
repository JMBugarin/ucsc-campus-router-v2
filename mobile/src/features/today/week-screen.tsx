import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { IconButton } from '@/components/buttons';
import { PanelPage } from '@/components/panel';
import { ClassLine, SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { tabPaths } from '@/features/navigation/tabs';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { clock12 } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { secondLine } from '@/theme/colors';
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
  // A second tap while the page fades out would take back() past Today.
  const leave = () => router.dismissTo(tabPaths.today);
  return (
    <PanelPage title="Week" onBack={leave}>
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
            leave();
          }}
        />
      ))}
    </PanelPage>
  );
}

/** A day under its name, with a row for each class. The whole day is one button, which opens it in Today. */
function WeekRow({ day, isToday, isShown, onPress }: { day: WeekDay; isToday: boolean; isShown: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  const name = isToday ? `Today, ${dayLabel(day.day)}` : dayLabel(day.day);
  const classes = day.classes.map((o) => ({
    title: o.label,
    when: `${clock12(o.start.hour, o.start.minute)}–${clock12(o.end.hour, o.end.minute)}`,
    room: o.meeting.location || 'No room',
  }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`${name}.`, weekDayText(day), ...classes.map(({ title, when, room }) => `${title}, ${when}, ${room}.`)].join(' ')}
      accessibilityState={{ selected: isShown }}
      onPress={onPress}>
      {({ pressed }) => (
        <>
          <SectionLabel spoken={false}>{name}</SectionLabel>
          {classes.length === 0 ? (
            <View style={[styles.none, { backgroundColor: pressed ? c.fillPress : isShown ? c.accentTint : c.fill }, isShown && edge(c.accentLine)]}>
              <Text style={type.footnote} color={secondLine(pressed)}>{weekDayText(day)}</Text>
            </View>
          ) : null}
          {classes.map(({ title, when, room }, i) => (
            <ClassLine key={i} when={when} title={title} lines={[room]} pressed={pressed} selected={isShown} />
          ))}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  range: { flex: 1, textAlign: 'center' },
  none: { justifyContent: 'center', marginBottom: space.xxs, paddingHorizontal: 10, paddingVertical: space.xs, borderRadius: radii.card, minHeight: space.tapMin },
});
