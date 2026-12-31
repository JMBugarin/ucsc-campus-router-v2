import { Pressable, View } from 'react-native';

import { ClassLine, SectionLabel } from '@/components/surfaces';
import { dayLabel, dayOf, occursOn, shortDayLabel } from '@/features/today/day-plan';
import { compareStr, dartSort } from '@/lib/dart/sort';
import { dayNames, weekOrder } from '@/lib/format';

import { finalType } from './finals';
import type { LocationInfo, Meeting } from './meeting';

/** A week of a schedule: the classes under each weekday they meet on, then those that meet once. A tap opens the form of a class. */
export function WeekList({ meetings, locationOf, today, onPress }: {
  meetings: readonly Meeting[];
  locationOf: (meeting: Meeting) => LocationInfo | null;
  today: string;
  onPress: (meeting: Meeting) => void;
}) {
  return weekOf(meetings).map(({ name, classes }) => (
    <View key={name}>
      <SectionLabel>{name}</SectionLabel>
      {classes.map((meeting, i) => (
        <ClassRow key={i} day={name} meeting={meeting} location={locationOf(meeting)} today={today} onPress={() => onPress(meeting)} />
      ))}
    </View>
  ));
}

function weekOf(meetings: readonly Meeting[]): { name: string; classes: Meeting[] }[] {
  const by = (key: (m: Meeting) => string) => (a: Meeting, b: Meeting) => compareStr(key(a), key(b));
  const time = (m: Meeting) => `${m.start} ${m.end}`;
  const once = (all: Meeting[]) => dartSort(all.filter((m) => m.days.length === 0), by((m) => `${m.startDate} ${time(m)}`));
  return [
    ...weekOrder.map((day) => ({ name: dayNames[day], classes: dartSort(meetings.filter((m) => m.days.includes(day)), by(time)) })),
    { name: 'One time', classes: once(meetings.filter((m) => m.component !== finalType)) },
    { name: 'Final exams', classes: once(meetings.filter((m) => m.component === finalType)) },
  ].filter(({ classes }) => classes.length > 0);
}

const unplaced = "Not recognised, so it can't be shown on the map";

/** What the campus data makes of a room. */
const placeOf = (info: LocationInfo | null, meeting: Meeting): string | null => {
  switch (info?.kind) {
    case 'building':
      return info.buildingName ?? meeting.location;
    case 'online':
      return 'Online';
    case 'tba':
      return 'No room yet';
    case 'unknown':
      return meeting.isEvent ? null : unplaced;
    default:
      return null;
  }
};

/** The days from [today] on that the class skips. A change can leave some on which it doesn't meet any more. */
function skippedDays(meeting: Meeting, today: string): string[] {
  const unskipped = meeting.copyWith({ skipDates: [] });
  return meeting.skipDates.filter((d) => d >= today && occursOn(unskipped, dayOf(d), new Set())).map((d) => shortDayLabel(dayOf(d)));
}

/** A class in the list of a [day] with its time, or its date if it meets once. */
function ClassRow({ day, meeting, location, today, onPress }: {
  day: string;
  meeting: Meeting;
  location: LocationInfo | null;
  today: string;
  onPress: () => void;
}) {
  const once = meeting.days.length === 0;
  const place = placeOf(location, meeting);
  const unknown = location?.kind === 'unknown' && !meeting.isEvent;
  const title = meeting.label === '' ? '(untitled)' : meeting.label;
  const when = once ? dayLabel(dayOf(meeting.startDate)) : meeting.timeLabel;
  const room = meeting.location || (meeting.isEvent ? '' : place ?? 'No room');
  const skipped = skippedDays(meeting, today);
  const lines = (...where: string[]) =>
    [...(once ? [meeting.timeLabel] : []), ...where, ...(skipped.length > 0 ? [`Skipping ${skipped.join(', ')}`] : [])].filter((line) => line !== '');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, once ? when : `${day}, ${when}`, ...lines(meeting.location === '' || place === null ? room : `${room} (${place})`)].join(', ')}
      accessibilityHint={meeting.isEvent ? 'Opens the event to change it' : 'Opens the class to change it'}
      onPress={onPress}>
      {({ pressed }) => <ClassLine when={when} title={title} lines={unknown ? lines(room, unplaced) : lines(room)} pressed={pressed} flagged={unknown} />}
    </Pressable>
  );
}
