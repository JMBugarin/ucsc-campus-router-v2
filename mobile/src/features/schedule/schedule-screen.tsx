import { useNavigation } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Banner } from '@/components/banner';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { OutlinedField } from '@/components/fields';
import { Dialog, dialogTextStyle, useAlone, useOverlay } from '@/components/overlay';
import { PanelPage } from '@/components/panel';
import { LinearProgress, Spinner } from '@/components/progress';
import { useSnackbar } from '@/components/snackbar';
import { Card, ClassLine, SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { dayLabel, occursOn, shortDayLabel } from '@/features/today/day-plan';
import { shown, valueOf } from '@/lib/async-value';
import { termFor } from '@/lib/campus/terms';
import { dartErrorText, FormatException } from '@/lib/dart/errors';
import { compareStr, dartSort } from '@/lib/dart/sort';
import { dayNames } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import type { ParsedSchedule } from './ocr/parsed-row';
import { PictureException } from './ocr/picture-reader';
import { parseSchedule } from './ocr/schedule-parser';
import { ClassDraft } from './review/class-draft';
import { ClassEditor, type Edit } from './review/class-editor';
import { ImportReview } from './review/import-review';
import { ScheduleError } from './import/clean';
import type { LocationInfo, Meeting } from './meeting';
import type { ImportSummary } from './schedule-controller';
import { useStoreChange } from './use-store-change';

export function fitsImportMessage(message: string, { width, height, fontScale }: { width: number; height: number; fontScale: number }) {
  const columns = Math.max(1, Math.floor((width - 56) / (8 * fontScale)));
  const lines = Math.ceil(message.length / columns);
  return message.length <= 160 && lines * 20 * fontScale <= height / 2;
}

export function ScheduleScreen() {
  const size = useWindowDimensions();
  const s = useServices();
  const { open } = useOverlay();
  const navigation = useNavigation();
  const alone = useAlone();
  const store = useStoreChange();
  const snackbar = useSnackbar();
  const schedule = useStore(s.schedule);
  const locations = valueOf(useStore(s.locations)) ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const say = (message: string) => snackbar.show({ message, durationMs: 8000 });

  const result = async ({ title, message, notes }: Pick<ImportSummary, 'title' | 'message' | 'notes'>, explanation?: string) => {
    if (!notes.length || fitsImportMessage(message, size)) return say(message);
    snackbar.hide();
    await open<void>((close) => (
      <Dialog title={title} onDismiss={() => close()} actions={<TextButton label="Close" onPress={() => close()} />}>
        {explanation && <DialogText>{explanation}</DialogText>}
        {notes.map((note, i) => <DialogText key={i}>{note}</DialogText>)}
      </Dialog>
    ));
  };

  const run = (working: string, action: () => Promise<string | ImportSummary>) => store(async () => {
    setBusy(working);
    let message: string | ImportSummary;
    try {
      message = await action();
    } catch (error) {
      if (!(error instanceof ScheduleError)) throw error;
      message = `${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`;
    } finally {
      setBusy(null);
    }
    if (typeof message === 'string') say(message);
    else await result(message);
  });

  const photo = async () => {
    const reader = s.pictures;
    if (!reader) return;
    let parsed: ParsedSchedule;
    try {
      const path = await alone(() => reader.pick());
      if (path == null) return;
      setReading(true);
      try {
        parsed = parseSchedule(await reader.recognize(path));
      } finally {
        setReading(false);
        try {
          await reader.release(path);
        } catch {
          // The system can clear the cached copy. Keep the reading or its original error.
        }
      }
    } catch (error) {
      say(error instanceof PictureException ? error.message : 'Something went wrong reading that picture. Try a different one.');
      return;
    }
    if (parsed.problem) {
      const why = parsed.problem === 'noText'
        ? "I couldn't find any text in that picture. Try a clearer screenshot of your schedule."
        : "I couldn't find any classes in that picture. Try a screenshot of your class list, like MyUCSC's Class Schedule page, or paste the text instead.";
      await result({ title: 'No classes found', message: [why, ...parsed.notes].join(' '), notes: parsed.notes }, why);
      return;
    }
    const summary = await open<ImportSummary>((close) => <ImportReview parsed={parsed} close={close} />);
    if (summary) await result(summary);
  };

  const paste = async () => {
    const text = await open<string>((close) => <PasteDialog close={close} />);
    if (text === undefined || text.trim() === '') return;
    await run('Reading your schedule…', () => s.schedule.importText(text));
  };

  const calendar = async () => {
    let text: string | null;
    try {
      text = await s.pickCalendarText();
    } catch (error) {
      say(error instanceof FormatException ? error.message : "Couldn't open that file. Try again.");
      return;
    }
    if (text === null) return;
    const picked = text;
    await run('Reading your schedule…', () => s.schedule.importCalendar(picked));
  };

  const add = async () => {
    const term = termFor(s.terms, isoDate(pacificTime(s.clock())));
    const draft = new ClassDraft({ id: 0, component: 'Lecture', startDate: term?.start, endDate: term?.end });
    const result = await open<Edit>((close) => <ClassEditor title="Add a class" initial={draft} saveLabel="Add" onceAllowed close={close} />);
    if (result?.kind !== 'save') return;
    await run('Checking the class…', () => s.schedule.add(result.draft.toMeeting()));
  };

  const change = async (row: Meeting) => {
    // An Undo or a Try again can still be on its way to the phone.
    const meeting = await s.schedule.asSaved(row);
    if (meeting === null || !navigation.isFocused()) return;
    const result = await open<Edit>((close) => (
      <ClassEditor title="Edit class" initial={ClassDraft.fromMeeting(meeting)} saveLabel="Save" removeLabel="Delete class" saved onceAllowed close={close} />
    ));
    if (result === undefined) return;
    // An Undo from before looks for the class as it was.
    snackbar.hide();
    if (result.kind === 'remove') return remove(meeting);
    const edited = result.draft.toMeeting();
    await run('Checking the class…', async () =>
      (await s.schedule.edit(meeting, edited)) ? `Saved ${edited.label}.` : `${edited.label} is no longer in your schedule.`,
    );
  };

  const confirmClear = async () => {
    const ok = await open<boolean>((close) => (
      <Dialog
        title="Remove all classes?"
        onDismiss={() => close()}
        actions={
          <>
            <TextButton label="Cancel" onPress={() => close(false)} />
            <FilledButton label="Remove all" onPress={() => close(true)} />
          </>
        }>
        <DialogText>This clears the schedule saved on this phone.</DialogText>
      </Dialog>
    ));
    if (ok !== true) return;
    snackbar.hide();
    await store(() => s.schedule.clear());
  };

  const remove = (meeting: Meeting) => store(async () => {
    const undo = await s.schedule.remove(meeting);
    if (undo === null) return;
    snackbar.show({
      message: `Removed ${meeting.label || 'the class'}.`,
      action: { label: 'Undo', onPress: () => void store(undo) },
    });
  });

  const view = shown(schedule);
  const idle = busy === null && !reading;
  const today = isoDate(pacificTime(s.clock()));
  const PasteButton = s.pictures ? OutlinedButton : FilledButton;
  return (
    <PanelPage title="Schedule">
      {s.pictures && <FilledButton label="Read a picture" icon="camera" onPress={idle ? () => void photo() : null} />}
      <View style={styles.actions}>
        <PasteButton label="Paste from MyUCSC" icon="paste" style={styles.action} onPress={idle ? () => void alone(paste) : null} />
        <OutlinedButton label="Calendar file" icon="calendar" style={styles.action} onPress={idle ? () => void alone(calendar) : null} />
        <OutlinedButton label="Add a class" icon="plus" style={styles.action} onPress={idle ? () => void alone(add) : null} />
      </View>
      {reading ? (
        <Working label="Reading your picture…" note="The picture stays on this phone." />
      ) : busy !== null ? (
        <Working label={busy} />
      ) : null}
      {view.kind === 'loading' ? (
        <View style={styles.center}>
          <Spinner />
        </View>
      ) : view.kind === 'error' ? (
        <Banner tone="danger" title="Could not read your saved classes" style={styles.gap}>
          <Text style={type.subhead}>{dartErrorText(view.error)}</Text>
          <FilledButton label="Try again" style={styles.start} onPress={() => void s.schedule.reload()} />
        </Banner>
      ) : view.value.length === 0 ? (
        <Banner icon="calendar" title="No classes yet" style={styles.gap}>
          <Text style={type.subhead}>
            {s.pictures
              ? 'Take a screenshot of your Class Schedule page in MyUCSC, paste the page, import a calendar file, or add each class by hand.'
              : 'Paste your Class Schedule page from MyUCSC, import a calendar file, or add each class by hand.'}
          </Text>
        </Banner>
      ) : (
        <>
          {weekOf(view.value).map(({ name, classes }) => (
            <View key={name}>
              <SectionLabel>{name}</SectionLabel>
              {classes.map(({ meeting, index }) => (
                <ClassRow key={index} day={name} meeting={meeting} location={locations[index] ?? null} today={today} onPress={() => void alone(() => change(meeting))} />
              ))}
            </View>
          ))}
          <SectionLabel flush>Your data</SectionLabel>
        </>
      )}
      <Text variant="bodySmall" style={styles.footnote}>
        Your classes are saved on this phone. Instructor names are never kept.
      </Text>
      {(valueOf(schedule) ?? []).length > 0 && (
        <OutlinedButton label="Remove all classes" icon="clearAll" style={styles.start} onPress={() => void alone(confirmClear)} />
      )}
    </PanelPage>
  );
}

type Listed = { meeting: Meeting; index: number };

/** The classes under each weekday they meet on, by time; then those that meet once, by date. */
function weekOf(meetings: readonly Meeting[]): { name: string; classes: Listed[] }[] {
  const all = meetings.map((meeting, index) => ({ meeting, index }));
  const by = (key: (m: Meeting) => string) => (a: Listed, b: Listed) => compareStr(key(a.meeting), key(b.meeting));
  const time = (m: Meeting) => `${m.start} ${m.end}`;
  return [
    ...dayNames.map((name, day) => ({ name, classes: dartSort(all.filter(({ meeting }) => meeting.days.includes(day)), by(time)) })),
    { name: 'One-off', classes: dartSort(all.filter(({ meeting }) => meeting.days.length === 0), by((m) => `${m.startDate} ${time(m)}`)) },
  ].filter(({ classes }) => classes.length > 0);
}

function Working({ label, note }: { label: string; note?: string }) {
  return (
    <Card style={styles.working}>
      <LinearProgress />
      <Text style={styles.workingLabel}>{label}</Text>
      {note !== undefined ? <Text variant="bodySmall">{note}</Text> : null}
    </Card>
  );
}

const dayOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return utcDay(y!, m!, d!);
};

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
      return unplaced;
    default:
      return null;
  }
};

/** The days from [today] on that the class skips. A change can leave some on which it doesn't meet any more. */
function skippedDays(meeting: Meeting, today: string): string[] {
  const unskipped = meeting.copyWith({ skipDates: [] });
  return meeting.skipDates.filter((d) => d >= today && occursOn(unskipped, dayOf(d), new Set())).map((d) => shortDayLabel(dayOf(d)));
}

/** A class in the list of a [day] with its time, or its date if it meets once. A tap opens the form. */
function ClassRow({ day, meeting, location, today, onPress }: {
  day: string;
  meeting: Meeting;
  location: LocationInfo | null;
  today: string;
  onPress: () => void;
}) {
  const once = meeting.days.length === 0;
  const place = placeOf(location, meeting);
  const unknown = location?.kind === 'unknown';
  const title = meeting.label === '' ? '(untitled)' : meeting.label;
  const when = once ? dayLabel(dayOf(meeting.startDate)) : meeting.timeLabel;
  const room = meeting.location || (place ?? 'No room');
  const skipped = skippedDays(meeting, today);
  const lines = (...where: string[]) => [...(once ? [meeting.timeLabel] : []), ...where, ...(skipped.length > 0 ? [`Skipping ${skipped.join(', ')}`] : [])];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, once ? when : `${day}, ${when}`, ...lines(meeting.location === '' || place === null ? room : `${room} (${place})`)].join(', ')}
      accessibilityHint="Opens the class to change it"
      onPress={onPress}>
      {({ pressed }) => <ClassLine when={when} title={title} lines={unknown ? lines(room, unplaced) : lines(room)} pressed={pressed} flagged={unknown} />}
    </Pressable>
  );
}

function DialogText({ children }: { children: string }) {
  const { colors: c } = useTheme();
  return <Text style={[dialogTextStyle, { color: c.labelPrimary }]}>{children}</Text>;
}

const pasteSteps = [
  'In MyUCSC open Enrollment, then Class Schedule.',
  'Select the whole page and copy it.',
  'Paste it here. It is read on this phone and sent nowhere.',
];

function PasteDialog({ close }: { close: (text?: string) => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog
      title="Paste from MyUCSC"
      onDismiss={() => close()}
      actions={
        <>
          <TextButton label="Cancel" onPress={() => close()} />
          <FilledButton label="Import" onPress={text.trim() === '' ? null : () => close(text)} />
        </>
      }>
      {pasteSteps.map((step, i) => (
        <View key={step} style={styles.step}>
          <Text style={[type.subhead, styles.number]} color="labelSecondary">{`${i + 1}.`}</Text>
          <Text style={[type.subhead, styles.grow]}>{step}</Text>
        </View>
      ))}
      <OutlinedField
        label="Schedule text"
        placeholder="Paste here"
        value={text}
        onChangeText={setText}
        multiline
        minLines={5}
        maxLines={8}
      />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, rowGap: space.xxs, paddingTop: space.xxs },
  action: { flexGrow: 1 },
  working: { padding: space.sm, marginTop: space.xs },
  workingLabel: { marginTop: space.xs },
  gap: { marginTop: space.sm },
  footnote: { marginVertical: space.xs },
  center: { alignItems: 'center', padding: space.lg },
  start: { alignSelf: 'flex-start' },
  number: { fontVariant: ['tabular-nums'] },
  step: { flexDirection: 'row', gap: 6, marginBottom: space.xxs },
  grow: { flex: 1 },
});
