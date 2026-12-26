import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAnnouncement } from '@/components/announcement';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { TwoUp } from '@/components/controls';
import { Dropdown, FilterChip, OutlinedField, SwitchListTile } from '@/components/fields';
import { Dialog } from '@/components/overlay';
import { hhmm, isoOf, localDateOf, usePickers, type TimeOfDay } from '@/components/pickers';
import { Text } from '@/components/text';
import { clock12, dayCodes } from '@/lib/format';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { Meeting } from './meeting';

const components = ['Lecture', 'Discussion', 'Lab', 'Seminar', 'Event'] as const;
type Component = (typeof components)[number];

/** What is wrong with the form, in the order the Flutter dialog checks, or null. */
export function addClassProblem(f: {
  course: string;
  oneTime: boolean;
  days: ReadonlySet<number>;
  start: TimeOfDay | null;
  end: TimeOfDay | null;
  from: string;
  to: string;
}): string | null {
  if (f.course.trim() === '') return 'Enter the course, like CSE 130.';
  if (!f.oneTime && f.days.size === 0) return 'Pick the days it meets, or turn on "One-time event".';
  if (f.start === null || f.end === null) return 'Pick a start and end time.';
  if (hhmm(f.end) <= hhmm(f.start)) return 'The end time must be after the start time.';
  if (f.from === '' || (!f.oneTime && f.to === '')) return f.oneTime ? 'Pick the date.' : 'Pick the first and last dates.';
  if (!f.oneTime && f.to < f.from) return 'The last date is before the first.';
  return null;
}

/** A form for a class typed in by hand. Closes with the [Meeting], or nothing if cancelled. It is checked again when saved. */
export function AddClassDialog({ term, close }: { term: { start: string; end: string } | null; close: (meeting?: Meeting) => void }) {
  const { colors: c } = useTheme();
  const { pickDate, pickTime } = usePickers();
  const [course, setCourse] = useState('');
  const [location, setLocation] = useState('');
  const [component, setComponent] = useState<Component>('Lecture');
  const [days, setDays] = useState<ReadonlySet<number>>(new Set());
  const [oneTime, setOneTime] = useState(false);
  const [start, setStart] = useState<TimeOfDay | null>(null);
  const [end, setEnd] = useState<TimeOfDay | null>(null);
  const [from, setFrom] = useState(term?.start ?? '');
  const [to, setTo] = useState(term?.end ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  useAnnouncement(problem);

  const chooseTime = async (isStart: boolean) => {
    const picked = await pickTime((isStart ? start : end) ?? { hour: 9, minute: 0 });
    if (picked !== null) (isStart ? setStart : setEnd)(picked);
  };
  const chooseDate = async (isFrom: boolean) => {
    const initial = localDateOf(isFrom ? from : to) ?? new Date();
    const picked = await pickDate({ initial, first: new Date(2020, 0, 1), last: new Date(2100, 0, 1) });
    if (picked !== null) (isFrom ? setFrom : setTo)(isoOf(picked));
  };
  const toggleDay = (d: number) =>
    setDays((all) => {
      const next = new Set(all);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  const submit = () => {
    const found = addClassProblem({ course, oneTime, days, start, end, from, to });
    if (found !== null || start === null || end === null) {
      setProblem(found);
      return;
    }
    close(
      new Meeting({
        course: course.trim(),
        component,
        days: oneTime ? [] : [...days].sort((a, b) => a - b),
        start: hhmm(start),
        end: hhmm(end),
        location: location.trim(),
        startDate: from,
        endDate: oneTime ? from : to,
      }),
    );
  };

  return (
    <Dialog
      title="Add a class"
      onDismiss={() => close()}
      actions={
        <>
          <TextButton label="Cancel" onPress={() => close()} />
          <FilledButton label="Add" onPress={submit} />
        </>
      }>
      <OutlinedField label="Course" placeholder="CSE 130" value={course} onChangeText={setCourse} autoCapitalize="characters" />
      <Dropdown label="Type" value={component} options={components} onChange={setComponent} />
      <OutlinedField label="Room" placeholder="Thim Lecture 003" value={location} onChangeText={setLocation} />
      <SwitchListTile title="One-time event" value={oneTime} onValueChange={setOneTime} contentPadding={0} />
      {!oneTime ? (
        <View style={styles.days}>
          {dayCodes.map((code, d) => (
            <FilterChip key={code} label={code} selected={days.has(d)} onPress={() => toggleDay(d)} />
          ))}
        </View>
      ) : null}
      <TwoUp
        style={styles.gap}
        first={<OutlinedButton style={styles.pick} label={start === null ? 'Starts' : clock12(start.hour, start.minute)} onPress={() => void chooseTime(true)} />}
        second={<OutlinedButton style={styles.pick} label={end === null ? 'Ends' : clock12(end.hour, end.minute)} onPress={() => void chooseTime(false)} />}
      />
      <TwoUp
        style={styles.gap}
        first={<OutlinedButton style={styles.pick} label={from === '' ? (oneTime ? 'Date' : 'From') : from} onPress={() => void chooseDate(true)} />}
        second={oneTime ? undefined : <OutlinedButton style={styles.pick} label={to === '' ? 'Until' : to} onPress={() => void chooseDate(false)} />}
      />
      {problem !== null ? (
        <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: c.statusLateFill }]}>
          {problem}
        </Text>
      ) : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  gap: { marginTop: space.xs },
  // The usual side padding breaks a date like 2027-01-04 onto a second line.
  pick: { paddingHorizontal: space.xs },
  problem: { marginTop: space.sm },
});
