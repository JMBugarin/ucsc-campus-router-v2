import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, TextButton } from '@/components/buttons';
import { Icon } from '@/components/icon';
import { PopupMenuButton, useAlone } from '@/components/overlay';
import { usePickers } from '@/components/pickers';
import { ListRow } from '@/components/rows';
import { useSnackbar } from '@/components/snackbar';
import { Card, ClassCard, nameInset, type ClassRole, type ClassRoom } from '@/components/surfaces';
import { SpokenHeading, Text } from '@/components/text';
import { homeTarget, walkTarget } from '@/features/directions/directions';
import { useDirectionsTo } from '@/features/directions/go-buttons';
import { useChooseHome, useSelectTab } from '@/features/navigation/tabs';
import { AcademicDates } from '@/features/schedule/academic-dates';
import { finalType } from '@/features/schedule/finals';
import type { Meeting } from '@/features/schedule/meeting';
import { useStoreChange } from '@/features/schedule/use-store-change';
import { isRoom, placeFor } from '@/features/search/place';
import { periodOf } from '@/lib/campus/academic-calendar';
import { holidaysOf } from '@/lib/campus/terms';
import { clock12, durationText } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { secondLine } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { dayLabel, daySummary, planDay, type Day, type Occurrence } from './day-plan';
import { scheduleSpan } from './week';

/** One day of a schedule, with the way to each class. It opens on today. */
export function DayView({ meetings }: { meetings: readonly Meeting[] }) {
  const s = useServices();
  const viewDay = useStore(s.viewedDay);
  const now = useStore(s.now);
  const plan = planDay({ meetings, now, holidays: holidaysOf(s.terms, s.academic), viewDay });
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
    <View style={styles.page}>
      <DayHead viewDay={viewDay} meetings={meetings} />
      <Text style={[type.body, styles.summary]}>{daySummary(plan, now, periodOf(s.academic, isoDate(plan.day))?.name)}</Text>
      <AcademicDates from={isoDate(plan.day)} to={isoDate(plan.day)} />
      {plan.classes.length > 0 ? <SpokenHeading>{viewing ? dayLabel(plan.day) : 'Today'}</SpokenHeading> : null}
      {plan.classes.map((occurrence, i) => (
        <View key={`${occurrence.label}|${occurrence.start.millisecondsSinceEpoch}|${i}`} style={styles.class}>
          <Break minutes={plan.breakBefore(i)} />
          <ClassTile occurrence={occurrence} role={roleOf(occurrence)} canSkip={occurrence.meeting.component !== finalType && occurrence.end.isAfter(here)} />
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
  const directionsTo = useDirectionsTo();
  const homeId = useStore(s.home);
  const now = pacificTime(useStore(s.now));
  const home = s.housing().byId(homeId);
  if (now.isAfter(last.end.add(3_600_000))) return null;
  if (home === null) {
    return <ListRow icon="home" category="housing" title="Set your home" subtitle="See the way back after your last class" onPress={chooseHome} />;
  }
  return (
    <Card style={styles.home}>
      <ListRow flush icon="home" category="housing" title={`Head home after ${last.label}`} subtitle={`${home.short ?? home.name} · ${home.area}`} />
      <FilledButton label="Directions home" icon="home" onPress={() => directionsTo(homeTarget(home.name, home.point, home.area))} />
    </Card>
  );
}

const localDate = (d: Day) => new Date(d.year, d.month - 1, d.day);

/** The day on the page between the buttons for the day before and after it. A tap on the date opens a calendar. */
function DayHead({ viewDay, meetings }: { viewDay: Day | null; meetings: readonly Meeting[] }) {
  const s = useServices();
  const { colors: c } = useTheme();
  const { pickDate } = usePickers();
  const alone = useAlone();
  const nowPacific = pacificTime(useStore(s.now));
  const today = utcDay(nowPacific.year, nowPacific.month, nowPacific.day);
  const shown = viewDay ?? today;
  const { first, last } = scheduleSpan(meetings, today, s.academic);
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
    </View>
  );
}

function ClassTile({ occurrence, role, canSkip }: { occurrence: Occurrence; role: ClassRole; canSkip: boolean }) {
  const s = useServices();
  const selectTab = useSelectTab();
  const skip = useSkipClassDay();
  const directionsTo = useDirectionsTo();
  const campus = s.campus();
  const { start, end, label, meeting } = occurrence;
  const resolved = campus.resolve(meeting.location);
  const building = resolved.buildingId === null ? null : (campus.buildings.get(resolved.buildingId)?.name ?? null);
  const target = role === 'past' ? null : walkTarget(campus, meeting.location);
  const unplaced = resolved.kind === 'unknown';
  const unknown = unplaced && !meeting.isEvent;
  const place = unplaced ? null : placeFor(campus, meeting.location);
  const room: ClassRoom =
    place === null
      ? { text: meeting.location || (meeting.isEvent ? '' : 'No room') }
      : {
          text: place.label,
          icon: isRoom(place) ? 'door' : 'academic',
          label: `Show ${label} on the map`,
          spoken: [meeting.location, ...(building !== null && building !== meeting.location ? [building] : [])].join(' · '),
          onPress: () => {
            s.directions.close();
            s.focusedPlace.focus({ ...place, until: end.millisecondsSinceEpoch });
            selectTab('map');
          },
        };
  // The next class has its own large buttons for the way.
  const way = role === 'next' ? null : target;
  const more = canSkip ? [{ label: 'Skip this day', onPress: () => void skip(occurrence) }] : [];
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
            {way === null ? null : <IconButton icon="route" tooltip={`Directions to ${label}`} onPress={() => directionsTo({ ...way, until: end.millisecondsSinceEpoch })} />}
            {more.length === 0 ? null : <PopupMenuButton tooltip={`More for ${label}`} items={more} />}
          </>
        )
      }
      action={
        unknown ? (
          <TextButton label="Search the map" icon="search" onPress={() => {
            s.directions.close();
            selectTab('map');
          }} style={styles.start} />
        ) : role === 'next' && target !== null ? (
          <FilledButton label="Directions" icon="route" onPress={() => directionsTo({ ...target, until: end.millisecondsSinceEpoch })} />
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

const styles = StyleSheet.create({
  page: { marginTop: space.xs },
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
});
