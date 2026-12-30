import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Banner } from '@/components/banner';
import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassIconButton } from '@/components/controls';
import { Icon, type IconName } from '@/components/icon';
import { PopupMenuButton, useAlone } from '@/components/overlay';
import { PanelPage } from '@/components/panel';
import { usePickers } from '@/components/pickers';
import { Spinner } from '@/components/progress';
import { ListRow } from '@/components/rows';
import { useSnackbar } from '@/components/snackbar';
import { Card, ClassCard, nameInset, type ClassRole, type ClassRoom } from '@/components/surfaces';
import { SpokenHeading, Text } from '@/components/text';
import { walkTarget } from '@/features/directions/directions';
import { GoButtons, useOpenDirections } from '@/features/directions/go-buttons';
import { useChooseHome, useSelectTab } from '@/features/navigation/tabs';
import { useStoreChange } from '@/features/schedule/use-store-change';
import { isRoom, placeFor } from '@/features/search/place';
import { valueOf } from '@/lib/async-value';
import { clock12, durationText } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { secondLine, type Tone } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { dayLabel, daySummary, type Day, type DayPlan, type Occurrence } from './day-plan';
import { dayPlanOf } from './today-controller';
import { scheduleSpan } from './week';

export function TodayScreen() {
  const s = useServices();
  const schedule = useStore(s.schedule);
  const viewDay = useStore(s.viewedDay);
  const now = useStore(s.now);
  const plan = dayPlanOf(schedule, s.terms, viewDay, now);
  const meetings = valueOf(schedule) ?? [];
  return (
    <PanelPage title="Today" head={<DayHead viewDay={viewDay} />}>
      {plan.kind === 'loading' ? (
        <View style={styles.loading}>
          <Spinner />
        </View>
      ) : plan.kind === 'error' ? (
        <Message tone="danger" title="Couldn't load your day" body="Something went wrong reading your saved schedule.">
          <FilledButton label="Try again" onPress={() => void s.schedule.reload()} />
        </Message>
      ) : (
        <TodayBody plan={plan.value} hasSchedule={meetings.length > 0} />
      )}
    </PanelPage>
  );
}

function TodayBody({ plan, hasSchedule }: { plan: DayPlan; hasSchedule: boolean }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const now = useStore(s.now);
  if (!hasSchedule) {
    return (
      <Message
        icon="calendar"
        title="Add your classes"
        body={
          'Paste your schedule from MyUCSC, import a calendar file, or add classes by hand. They stay on this phone. ' +
          'Without a schedule you can still find any room on the map.'
        }>
        <FilledButton label="Go to Schedule" onPress={() => selectTab('schedule')} />
        <OutlinedButton label="Find a room" onPress={() => selectTab('map')} />
      </Message>
    );
  }
  const viewing = !plan.isToday;
  const here = pacificTime(now);
  const roleOf = (occurrence: Occurrence): ClassRole => {
    if (viewing) return 'later';
    if (plan.current === occurrence) return 'now';
    if (!occurrence.end.isAfter(here)) return 'past';
    return plan.next === occurrence ? 'next' : 'later';
  };
  const last = plan.classes[plan.classes.length - 1];
  return (
    <View>
      <Text style={[type.body, styles.summary]}>{daySummary(plan, now)}</Text>
      {plan.classes.length > 0 ? <SpokenHeading>{viewing ? `Classes on ${dayLabel(plan.day)}` : "Today's classes"}</SpokenHeading> : null}
      {plan.classes.map((occurrence, i) => (
        <View key={`${occurrence.label}|${occurrence.start.millisecondsSinceEpoch}|${i}`} style={styles.class}>
          <Break minutes={plan.breakBefore(i)} />
          <ClassTile occurrence={occurrence} role={roleOf(occurrence)} canSkip={occurrence.end.isAfter(here)} />
        </View>
      ))}
      {!viewing && last !== undefined ? <HeadHome last={last} /> : null}
    </View>
  );
}

/** The time between two classes, on a small line between their cards. */
function Break({ minutes }: { minutes: number | null }) {
  const window = useWindowDimensions();
  if (minutes === null) return null;
  return (
    <Text style={[type.caption, styles.break, { marginStart: nameInset(window) }]} color="labelSecondary">
      {minutes < 0 ? 'Overlaps the class before' : `${durationText(minutes)} break`}
    </Text>
  );
}

/** After the day's last class, the walk back to the saved dorm or apartment. */
function HeadHome({ last }: { last: Occurrence }) {
  const s = useServices();
  const chooseHome = useChooseHome();
  const homeId = useStore(s.home);
  const now = pacificTime(useStore(s.now));
  const home = s.housing().byId(homeId);
  if (now.isAfter(last.end.add(3_600_000))) return null;
  if (home === null) {
    return <ListRow icon="home" category="housing" title="Set your home" subtitle="See the walk back after your last class" onPress={chooseHome} />;
  }
  return (
    <Card style={styles.home}>
      <ListRow flush icon="home" category="housing" title={`Head home after ${last.label}`} subtitle={`${home.short ?? home.name} · ${home.area}`} />
      <GoButtons target={{ label: home.name, point: home.point }} home walkIcon="home" />
    </Card>
  );
}

const localDate = (d: Day) => new Date(d.year, d.month - 1, d.day);

/** The day on the page between the buttons for the day before and after it. A tap on the date opens a calendar. */
function DayHead({ viewDay }: { viewDay: Day | null }) {
  const s = useServices();
  const router = useRouter();
  const { colors: c } = useTheme();
  const { pickDate } = usePickers();
  const alone = useAlone();
  const meetings = valueOf(useStore(s.schedule)) ?? [];
  const nowPacific = pacificTime(useStore(s.now));
  const today = utcDay(nowPacific.year, nowPacific.month, nowPacific.day);
  const shown = viewDay ?? today;
  const { first, last } = scheduleSpan(meetings, today);
  const step = (days: number) => utcDay(shown.year, shown.month, shown.day + days);
  const pick = async () => {
    const picked = await pickDate({ initial: localDate(shown), first: localDate(first), last: localDate(last) });
    if (picked !== null) s.viewedDay.show({ year: picked.getFullYear(), month: picked.getMonth() + 1, day: picked.getDate() });
  };
  const opens = <Icon name="down" size={14} color={c.labelTertiary} />;
  return (
    <View style={styles.dayHead}>
      <IconButton icon="back" tooltip="Previous day" onPress={shown.isAfter(first) ? () => s.viewedDay.show(step(-1)) : null} />
      <View style={styles.day}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={viewDay === null ? `Today, ${dayLabel(today)}` : dayLabel(shown)}
          onPress={() => void alone(pick)}
          hitSlop={{ top: space.sm }}
          style={({ pressed }) => [styles.date, pressed && { backgroundColor: c.fillPress }]}>
          {({ pressed }) => (
            <>
              <View style={styles.dateLine}>
                <Text variant="displayMedium" style={styles.dayText}>{viewDay === null ? 'Today' : dayLabel(shown)}</Text>
                {viewDay === null ? null : opens}
              </View>
              {viewDay === null ? (
                <View style={styles.dateLine}>
                  <Text maxFontSizeMultiplier={2} style={[type.subhead, styles.dayText]} color={secondLine(pressed)}>{dayLabel(today)}</Text>
                  {opens}
                </View>
              ) : null}
            </>
          )}
        </Pressable>
        {viewDay === null ? null : (
          <Pressable accessibilityRole="button" onPress={() => s.viewedDay.backToToday()} hitSlop={{ bottom: space.sm, left: space.md, right: space.md }}>
            {({ pressed }) => (
              <Text maxFontSizeMultiplier={2} style={[type.subhead, styles.backToToday]} color={pressed ? 'labelSecondary' : 'labelPrimary'}>
                Back to today
              </Text>
            )}
          </Pressable>
        )}
      </View>
      <IconButton icon="chevron" tooltip="Next day" onPress={shown.isBefore(last) ? () => s.viewedDay.show(step(1)) : null} />
      <GlassIconButton icon="week" tooltip="Week" onPress={meetings.length === 0 ? null : () => router.navigate('/week')} />
    </View>
  );
}

function ClassTile({ occurrence, role, canSkip }: { occurrence: Occurrence; role: ClassRole; canSkip: boolean }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const skip = useSkipClassDay();
  const { walk, bus } = useOpenDirections();
  const campus = s.campus();
  const { start, end, label, meeting } = occurrence;
  const resolved = campus.resolve(meeting.location);
  const building = resolved.buildingId === null ? null : (campus.buildings.get(resolved.buildingId)?.name ?? null);
  const target = role === 'past' ? null : walkTarget(campus, meeting.location);
  const unknown = resolved.kind === 'unknown';
  const place = unknown ? null : placeFor(campus, meeting.location);
  const room: ClassRoom =
    place === null
      ? { text: meeting.location || 'No room' }
      : {
          text: place.label,
          icon: isRoom(place) ? 'door' : 'academic',
          label: `Show ${label} on the map`,
          spoken: [meeting.location, ...(building !== null && building !== meeting.location ? [building] : [])].join(' · '),
          onPress: () => {
            s.focusedPlace.focus(place);
            selectTab('map');
          },
        };
  // The next class has its own large buttons for the way.
  const way = role === 'next' ? null : target;
  const more = [
    ...(way === null ? [] : [{ label: 'Bus there', onPress: () => void bus(way) }]),
    ...(canSkip ? [{ label: 'Skip this day', onPress: () => void skip(occurrence) }] : []),
  ];
  return (
    <ClassCard
      role={role}
      start={clock12(start.hour, start.minute)}
      end={clock12(end.hour, end.minute)}
      title={label}
      room={room}
      flag={unknown ? "We can't find this room on the campus map." : undefined}
      trailing={
        way === null && more.length === 0 ? null : (
          <>
            {way === null ? null : <IconButton icon="route" tooltip={`Walk to ${label}`} onPress={() => void walk(way)} />}
            {more.length === 0 ? null : <PopupMenuButton tooltip={`More for ${label}`} items={more} />}
          </>
        )
      }
      action={
        unknown ? (
          <TextButton label="Search the map" icon="search" onPress={() => selectTab('map')} style={styles.start} />
        ) : role === 'next' && target !== null ? (
          <GoButtons target={target} />
        ) : null
      }
    />
  );
}

/** Takes one class off one day, with an Undo. */
export function useSkipClassDay(): (occurrence: Occurrence) => Promise<void> {
  const s = useServices();
  const snackbar = useSnackbar();
  const store = useStoreChange();
  return (occurrence) => store(async () => {
    const meeting = occurrence.meeting;
    const day = isoDate(occurrence.start);
    const undo = await s.schedule.skipDay(meeting, day, isoDate(pacificTime(s.clock())));
    if (undo === 'already') return;
    if (undo === null) return snackbar.show({ message: `${occurrence.label} is no longer in your schedule.` });
    if (undo === 'full') return snackbar.show({ message: `Can't skip another day for ${occurrence.label}: too many days are already skipped.` });
    const label = dayLabel(utcDay(occurrence.start.year, occurrence.start.month, occurrence.start.day));
    snackbar.show({
      message: `Skipped ${occurrence.label} on ${label}.`,
      action: { label: 'Undo', onPress: () => void store(undo) },
    });
  });
}

function Message({ tone, icon, title, body, children }: { tone?: Tone; icon?: IconName; title: string; body: string; children: ReactNode }) {
  return (
    <Banner tone={tone} icon={icon} title={title}>
      <Text style={type.subhead}>{body}</Text>
      <View style={styles.messageButtons}>{children}</View>
    </Banner>
  );
}

const styles = StyleSheet.create({
  loading: { padding: space.lg, alignItems: 'center' },
  summary: { marginBottom: space.xs },
  class: { marginBottom: 6 },
  break: { marginBottom: 6 },
  home: { paddingHorizontal: 10, paddingBottom: space.xs },
  dayHead: { flexDirection: 'row', alignItems: 'center' },
  day: { flex: 1, alignItems: 'center' },
  date: { minWidth: space.tapMin, maxWidth: '100%', alignItems: 'center', borderRadius: 8, paddingHorizontal: space.xs },
  dateLine: { flexDirection: 'row', alignItems: 'center', gap: space.xxs },
  dayText: { flexShrink: 1, textAlign: 'center' },
  backToToday: { textDecorationLine: 'underline', textAlign: 'center' },
  start: { alignSelf: 'flex-start' },
  messageButtons: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, marginTop: space.xs },
});
