import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { IconButton, TextButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { dayLabel, nextOccurrence, occurrences, shortDayLabel, type Day } from '@/features/today/day-plan';
import { scheduleSpan } from '@/features/today/week';
import { holidaysOf } from '@/lib/campus/terms';
import { clock12, clockFromHhmm } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { categoryColors, withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { AcademicDates } from './academic-dates';
import { finalType } from './finals';
import type { Meeting } from './meeting';

const { academic, dining, library, college, housing, transit, landmark, parking } = categoryColors;
const colors = [academic, dining, library, college, housing, transit, landmark, parking];

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};

/** Shorter blocks, in minutes, could not be read or tapped. */
const shortest = 20;

export type Block = { readonly meeting: Meeting; readonly start: number; readonly end: number; readonly lane: number; readonly lanes: number };

/** Where the [meetings] of one day go, sorted by start. Those that overlap share the width. Times are minutes of the day. */
export function blocksOf(meetings: readonly Meeting[]): Block[] {
  const blocks: Block[] = [];
  let group: Omit<Block, 'lanes'>[] = [];
  let ends: number[] = [];
  const finish = () => {
    blocks.push(...group.map((b) => ({ ...b, lanes: ends.length })));
    group = [];
    ends = [];
  };
  for (const meeting of meetings) {
    const start = minutesOf(meeting.start);
    const until = Math.max(minutesOf(meeting.end), start + shortest);
    if (ends.every((e) => e <= start)) finish();
    const free = ends.findIndex((e) => e <= start);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = until;
    group.push({ meeting, start, end: minutesOf(meeting.end), lane });
  }
  finish();
  return blocks;
}

const later = (day: Day, days: number) => utcDay(day.year, day.month, day.day + days);

/** One week of a schedule as a calendar, on the week of the day that the page shows. A tap opens the form of a class, or a day. */
export function WeekCalendar({ meetings, onPress }: { meetings: readonly Meeting[]; onPress: (meeting: Meeting) => void }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const viewDay = useStore(s.viewedDay);
  const now = pacificTime(useStore(s.now));
  const today = utcDay(now.year, now.month, now.day);
  const shown = viewDay ?? today;
  const sundayOf = (day: Day) => later(day, -(day.weekday % 7));
  const sunday = sundayOf(shown);
  const thisWeek = isoDate(sunday) === isoDate(sundayOf(today));
  const { first, last } = scheduleSpan(meetings, today, s.academic);
  const go = (days: number) => {
    const day = later(shown, days);
    s.viewedDay.show(day.isBefore(first) ? first : day.isAfter(last) ? last : day);
  };

  const holidays = holidaysOf(s.terms, s.academic);
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = later(sunday, i);
    return { day, blocks: blocksOf(occurrences(meetings, day, holidays).map((o) => o.meeting)) };
  });
  const all = week.flatMap(({ blocks }) => blocks);
  const next = all.length === 0 ? nextOccurrence(meetings, sunday, holidays) : null;

  const scale = Math.min(fontScale, largest);
  const hour = 78 * scale;
  const line = type.caption.lineHeight! * scale;
  const head = 4 * line;
  const from = Math.floor(Math.min(...all.map((b) => b.start)) / 60);
  const to = Math.ceil(Math.max(...all.map((b) => b.end)) / 60);
  const y = (minutes: number) => (minutes / 60 - from) * hour;
  const gridHeight = Math.max(y(to * 60), ...all.map((b) => y(b.start + shortest)));
  const hours = all.length === 0 ? [] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const courses = [...new Set(meetings.map((m) => m.course))];
  const minute = now.hour * 60 + now.minute;

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <IconButton icon="back" tooltip="Previous week" onPress={sunday.isAfter(first) ? () => go(-7) : null} />
        <View style={styles.title}>
          <Text variant="titleMedium" accessibilityRole="header" style={styles.centered}>{`${shortDayLabel(sunday)} – ${shortDayLabel(later(sunday, 6))}`}</Text>
          {thisWeek ? (
            <Text variant="bodySmall">This week</Text>
          ) : (
            <Pressable accessibilityRole="button" hitSlop={space.sm} onPress={() => s.viewedDay.backToToday()}>
              <Text style={[type.footnote, styles.back]}>Back to this week</Text>
            </Pressable>
          )}
        </View>
        <IconButton icon="chevron" tooltip="Next week" onPress={later(sunday, 6).isBefore(last) ? () => go(7) : null} />
      </View>
      <AcademicDates from={isoDate(sunday)} to={isoDate(later(sunday, 6))} />
      {all.length === 0 ? (
        <View style={styles.empty}>
          <Text style={type.subhead}>No classes this week.</Text>
          {next === null ? null : <TextButton label={`Go to ${dayLabel(next.start)}`} onPress={() => s.viewedDay.show(next.start)} />}
        </View>
      ) : (
        <View style={styles.row}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 36 * scale, height: head + (to - from) * hour + line / 2 }}>
            {hours.map((h) => (
              <Text key={h} numberOfLines={1} maxFontSizeMultiplier={largest} color="labelSecondary" style={[type.caption, styles.hour, { top: head + (h - from) * hour - line / 2 }]}>
                {clock12(h % 24, 0).replace(':00', '')}
              </Text>
            ))}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.grow} contentContainerStyle={styles.days}>
            {week.map(({ day, blocks }) => {
              const isToday = isoDate(day) === isoDate(today);
              // An empty weekend leaves its room to the other days.
              const slim = day.weekday > 5 && blocks.length === 0;
              const holiday = holidays.has(isoDate(day));
              return (
                <View key={day.weekday} style={slim ? { width: 26 * scale } : [styles.grow, { minWidth: 58 * scale }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={[...(isToday ? ['Today'] : []), dayLabel(day), ...(holiday ? ['Holiday'] : [])].join(', ')}
                    accessibilityHint="Shows this day"
                    onPress={() => {
                      s.viewedDay.show(day);
                      s.schedulePage.show('day');
                    }}
                    style={({ pressed }) => [styles.day, { height: head - space.xs }, pressed ? { backgroundColor: c.fillPress } : isToday ? { backgroundColor: c.accentTint } : null]}>
                    <Text maxFontSizeMultiplier={largest} style={type.caption}>{dayLabel(day).slice(0, 3)}</Text>
                    <Text maxFontSizeMultiplier={largest} style={[type.footnote, styles.bold]}>{String(day.day)}</Text>
                    {holiday && !slim ? <Text numberOfLines={1} maxFontSizeMultiplier={largest} style={type.caption}>Holiday</Text> : null}
                  </Pressable>
                  <View style={[styles.column, { marginTop: space.xs, height: gridHeight, borderColor: c.separator }]}>
                    {hours.map((h) => <View key={h} style={[styles.rule, { top: (h - from) * hour, backgroundColor: c.separator }]} />)}
                    {blocks.map(({ meeting, start, end, lane, lanes }, i) => {
                      const color = colors[courses.indexOf(meeting.course) % colors.length]!;
                      const height = y(from * 60 + Math.max(end - start, shortest)) - 2;
                      const top = y(start) + 1;
                      const time = clockFromHhmm(meeting.start).replace(/ [AP]M$/, '');
                      return (
                        <Pressable
                          key={i}
                          accessibilityRole="button"
                          accessibilityLabel={[meeting.label || '(untitled)', dayLabel(day), meeting.timeLabel, meeting.location].filter((part) => part !== '').join(', ')}
                          accessibilityHint={meeting.isEvent ? 'Opens the event to change it' : 'Opens the class to change it'}
                          onPress={() => onPress(meeting)}
                          style={({ pressed }) => [
                            styles.block,
                            { top, height, left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%`, borderColor: color, backgroundColor: withAlpha(color, pressed ? 0.4 : 0.22) },
                          ]}>
                          <Text maxFontSizeMultiplier={largest} numberOfLines={Math.max(1, Math.floor((height - 2) / line))} style={type.caption}>
                            <Text style={[type.caption, styles.bold]}>{meeting.course || '(untitled)'}</Text>
                            {[...(meeting.component === finalType ? ['Final'] : []), time, meeting.location].filter((part) => part !== '').map((part) => `\n${part}`).join('')}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {isToday && minute >= from * 60 && minute <= to * 60 ? (
                      <View testID="now-line" pointerEvents="none" style={[styles.now, { top: y(minute) - 1, backgroundColor: c.danger }]} />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

/** Larger text would leave no room for a word in a day. */
const largest = 1.6;

const styles = StyleSheet.create({
  page: { marginTop: space.xs, gap: space.xs },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, alignItems: 'center' },
  centered: { textAlign: 'center' },
  back: { textDecorationLine: 'underline' },
  empty: { alignItems: 'center', paddingVertical: space.md },
  row: { flexDirection: 'row' },
  hour: { position: 'absolute', right: space.xxs },
  grow: { flex: 1 },
  days: { flexGrow: 1 },
  day: { alignItems: 'center', justifyContent: 'center', borderRadius: radii.tile, marginHorizontal: 1 },
  bold: { fontWeight: '600' },
  column: { borderStartWidth: StyleSheet.hairlineWidth },
  rule: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  block: { position: 'absolute', overflow: 'hidden', borderRadius: 5, borderStartWidth: 2, paddingHorizontal: 2, paddingTop: 1 },
  now: { position: 'absolute', left: 0, right: 0, height: 2 },
});
