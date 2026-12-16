import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, TextButton } from '@/components/buttons';
import { GlassIconButton } from '@/components/controls';
import { useFloatingBarInset } from '@/components/floating-bar';
import { Icon, type IconName } from '@/components/icon';
import { PopupMenuButton } from '@/components/overlay';
import { usePickers } from '@/components/pickers';
import { CircularProgress } from '@/components/progress';
import { useSnackbar } from '@/components/snackbar';
import { Card, ClassCard, type ClassRole } from '@/components/surfaces';
import { Text } from '@/components/text';
import { walkTarget } from '@/features/directions/directions';
import { GoButtons } from '@/features/directions/go-buttons';
import { useSelectTab } from '@/features/navigation/tabs';
import { placeFor } from '@/features/search/place';
import { valueOf } from '@/lib/async-value';
import { clock12, durationText } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { dayLabel, daySummary, type Day, type DayPlan, type Occurrence } from './day-plan';
import { dayPlanOf } from './today-controller';
import { scheduleSpan } from './week';

export function TodayScreen() {
  const s = useServices();
  const router = useRouter();
  const schedule = useStore(s.schedule);
  const viewDay = useStore(s.viewedDay);
  const now = useStore(s.now);
  const inset = useFloatingBarInset();
  const plan = dayPlanOf(schedule, s.terms, viewDay, now);
  const meetings = valueOf(schedule) ?? [];
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <Text accessibilityRole="header" variant="displayMedium" style={styles.grow}>
          Today
        </Text>
        <GlassIconButton
          icon="calendar_view_week_outlined"
          tooltip="Week"
          onPress={meetings.length === 0 ? null : () => router.push('/week')}
        />
      </View>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: space.md + inset }]}>
        {plan.kind === 'loading' ? (
          <View style={styles.loading}>
            <CircularProgress />
          </View>
        ) : plan.kind === 'error' ? (
          <MessageCard
            icon="error_outline"
            title="Couldn't load your day"
            body="Something went wrong reading your saved schedule."
            actionLabel="Try again"
            onAction={() => void s.schedule.reload()}
          />
        ) : (
          <TodayBody plan={plan.value} hasSchedule={meetings.length > 0} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TodayBody({ plan, hasSchedule }: { plan: DayPlan; hasSchedule: boolean }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const now = useStore(s.now);
  if (!hasSchedule) {
    return (
      <MessageCard
        icon="calendar_month_outlined"
        title="Add your classes"
        body={
          'Paste your MyUCSC schedule, import a calendar file, or add classes by hand. Then this ' +
          'screen shows what is on today, where each room is, and a button to walk there. ' +
          'No schedule yet? You can still find any room on the map.'
        }
        actionLabel="Go to Schedule"
        onAction={() => selectTab('schedule')}
        secondaryLabel="Find a room on the map"
        onSecondary={() => selectTab('map')}
      />
    );
  }
  const viewing = !plan.isToday;
  const here = pacificTime(now);
  const roleOf = (occurrence: Occurrence): ClassRole => {
    if (viewing) return 'later';
    if (plan.current === occurrence) return 'now';
    return plan.next !== null && plan.next === occurrence ? 'next' : 'later';
  };
  const last = plan.classes[plan.classes.length - 1];
  return (
    <View>
      <DayBar viewDay={viewing ? plan.day : null} />
      <Text variant="titleLarge">{daySummary(plan, now)}</Text>
      {plan.classes.length > 0 ? (
        <>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {viewing ? `Classes on ${dayLabel(plan.day)}` : "Today's classes"}
          </Text>
          {plan.classes.map((occurrence, i) => (
            <View key={`${occurrence.label}|${occurrence.start.millisecondsSinceEpoch}|${i}`} style={styles.tile}>
              <ClassTile
                occurrence={occurrence}
                role={roleOf(occurrence)}
                breakBefore={plan.breakBefore(i)}
                canSkip={occurrence.end.isAfter(here)}
              />
            </View>
          ))}
          {!viewing && last !== undefined ? <HeadHome last={last} /> : null}
        </>
      ) : null}
    </View>
  );
}

/** After the day's last class, the walk back to the saved dorm or apartment. */
function HeadHome({ last }: { last: Occurrence }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const homeId = useStore(s.home);
  const now = pacificTime(useStore(s.now));
  const home = s.housing().byId(homeId);
  if (home === null || now.isAfter(last.end.add(3_600_000))) return null;
  return (
    <Card>
      <View style={styles.cardBody}>
        <Text variant="titleMedium">Head home after {last.label}</Text>
        <Text style={[type.subhead, { color: c.labelSecondary }]}>
          {home.short ?? home.name} · {home.area}
        </Text>
        <View style={styles.gapSm} />
        <GoButtons target={{ label: home.name, point: home.point }} home walkIcon="home_outlined" />
      </View>
    </Card>
  );
}

const localDate = (d: Day) => new Date(d.year, d.month - 1, d.day);

/** Steps through the days of the schedule; a tap on the date opens a calendar. */
function DayBar({ viewDay }: { viewDay: Day | null }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const { pickDate } = usePickers();
  const meetings = valueOf(useStore(s.schedule)) ?? [];
  const nowPacific = pacificTime(s.clock());
  const today = utcDay(nowPacific.year, nowPacific.month, nowPacific.day);
  const shown = viewDay ?? today;
  const { first, last } = scheduleSpan(meetings, today);
  const step = (days: number) => utcDay(shown.year, shown.month, shown.day + days);
  const pick = async () => {
    const picked = await pickDate({ initial: localDate(shown), first: localDate(first), last: localDate(last) });
    if (picked !== null) s.viewedDay.show({ year: picked.getFullYear(), month: picked.getMonth() + 1, day: picked.getDate() });
  };
  return (
    <View style={styles.dayBar}>
      <IconButton
        icon="chevron_left"
        tooltip="Previous day"
        color={c.accentText}
        onPress={shown.isAfter(first) ? () => s.viewedDay.show(step(-1)) : null}
      />
      <View style={styles.grow}>
        <TextButton label={viewDay === null ? `Today, ${dayLabel(today)}` : dayLabel(shown)} onPress={() => void pick()} />
      </View>
      <IconButton
        icon="chevron_right"
        tooltip="Next day"
        color={c.accentText}
        onPress={shown.isBefore(last) ? () => s.viewedDay.show(step(1)) : null}
      />
      {viewDay !== null ? <TextButton label="Today" onPress={() => s.viewedDay.backToToday()} /> : null}
    </View>
  );
}

function ClassTile({
  occurrence,
  role,
  breakBefore,
  canSkip,
}: {
  occurrence: Occurrence;
  role: ClassRole;
  breakBefore: number | null;
  canSkip: boolean;
}) {
  const s = useServices();
  const { colors: c } = useTheme();
  const selectTab = useSelectTab();
  const skip = useSkipClassDay();
  const campus = s.campus();
  const meeting = occurrence.meeting;
  const resolved = campus.resolve(meeting.location);
  const building = resolved.buildingId === null ? null : (campus.buildings.get(resolved.buildingId)?.name ?? null);
  const target = walkTarget(campus, meeting.location);
  const unknown = resolved.kind === 'unknown';
  const room = [meeting.location, ...(building !== null && building !== meeting.location ? [building] : [])]
    .filter((part) => part !== '')
    .join(' · ');
  const place = unknown ? null : placeFor(campus, meeting.location);
  const { start, end } = occurrence;
  let trailing: ReactNode = null;
  if (unknown) trailing = <TextButton label="Search the map" onPress={() => selectTab('map')} />;
  else if (place !== null) {
    trailing = (
      <IconButton
        icon="map_outlined"
        tooltip={`Show ${occurrence.label} on the map`}
        onPress={() => {
          s.focusedPlace.focus(place);
          selectTab('map');
        }}
      />
    );
  }
  return (
    <ClassCard
      role={role}
      time={`${clock12(start.hour, start.minute)}–${clock12(end.hour, end.minute)}`}
      title={occurrence.label}
      room={room}
      header={
        breakBefore === null ? undefined : (
          <View style={styles.breakRow}>
            <Icon name="schedule" size={16} color={c.labelSecondary} />
            <Text style={[type.footnote, styles.grow, { color: c.labelSecondary }]}>
              {breakBefore < 0 ? 'Overlaps the class before' : `${durationText(breakBefore)} after your last class`}
            </Text>
          </View>
        )
      }
      flag={unknown ? "We can't find this room on the campus map." : undefined}
      trailing={
        <View style={styles.trailing}>
          {trailing}
          {canSkip ? (
            <PopupMenuButton
              tooltip={`More for ${occurrence.label}`}
              items={[{ label: 'Skip this day', onPress: () => void skip(occurrence) }]}
            />
          ) : null}
        </View>
      }
      action={target !== null && role !== 'later' ? <GoButtons target={target} /> : undefined}
    />
  );
}

/** Takes one class off one day, with an Undo. */
export function useSkipClassDay(): (occurrence: Occurrence) => Promise<void> {
  const s = useServices();
  const snackbar = useSnackbar();
  const inset = useFloatingBarInset();
  return async (occurrence) => {
    const meeting = occurrence.meeting;
    const day = isoDate(occurrence.start);
    const skipped = await s.schedule.skipDay(meeting, day, isoDate(pacificTime(s.clock())));
    const label = dayLabel(utcDay(occurrence.start.year, occurrence.start.month, occurrence.start.day));
    snackbar.show({
      inset,
      message: skipped
        ? `Skipped ${occurrence.label} on ${label}.`
        : `Can't skip another day for ${occurrence.label}: too many days are already skipped.`,
      action: skipped ? { label: 'Undo', onPress: () => void s.schedule.restoreDay(meeting, day) } : undefined,
    });
  };
}

function MessageCard({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon: IconName;
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const { colors: c } = useTheme();
  return (
    <Card>
      <View style={styles.message}>
        <Icon name={icon} size={32} color={c.accentText} />
        <Text variant="titleLarge" style={styles.messageTitle}>
          {title}
        </Text>
        <Text variant="bodyLarge" color="labelSecondary" style={styles.messageBody}>
          {body}
        </Text>
        <FilledButton label={actionLabel} onPress={onAction} />
        {secondaryLabel !== undefined && onSecondary !== undefined ? <TextButton label={secondaryLabel} onPress={onSecondary} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.xxs },
  grow: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingTop: space.xs },
  loading: { padding: space.lg, alignItems: 'center' },
  sectionTitle: { marginTop: space.md, marginBottom: space.xs },
  tile: { marginBottom: space.sm },
  cardBody: { padding: space.md },
  gapSm: { height: space.sm },
  dayBar: { flexDirection: 'row', alignItems: 'center', marginBottom: space.xs },
  breakRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  trailing: { flexDirection: 'row', alignItems: 'center' },
  message: { padding: space.lg, alignItems: 'flex-start' },
  messageTitle: { marginTop: space.sm },
  messageBody: { marginTop: space.xs, marginBottom: space.md },
});
