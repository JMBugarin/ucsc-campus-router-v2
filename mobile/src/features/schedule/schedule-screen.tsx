import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Problem } from '@/components/banner';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { OutlinedField } from '@/components/fields';
import { Dialog, dialogTextStyle, useOverlay } from '@/components/overlay';
import { PanelPage, useBarInset } from '@/components/panel';
import { LinearProgress, Spinner } from '@/components/progress';
import { useSnackbar } from '@/components/snackbar';
import { Card, SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { dayLabel, shortDayLabel } from '@/features/today/day-plan';
import { shown, valueOf } from '@/lib/async-value';
import { termFor } from '@/lib/campus/terms';
import { dartErrorText, FormatException } from '@/lib/dart/errors';
import { compareStr, dartSort } from '@/lib/dart/sort';
import { dayNames, wholeTimes } from '@/lib/format';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { withAlpha } from '@/theme/colors';

import type { ParsedSchedule } from './ocr/parsed-row';
import { PictureException } from './ocr/picture-reader';
import { parseSchedule } from './ocr/schedule-parser';
import { ClassDraft } from './review/class-draft';
import { ClassEditor, type Edit } from './review/class-editor';
import { ImportReview } from './review/import-review';
import { ScheduleError } from './import/clean';
import type { LocationInfo, Meeting } from './meeting';
import type { ImportSummary } from './schedule-controller';

type Busy = { label: string; note?: string } | null;

export function ScheduleScreen() {
  const s = useServices();
  const { open } = useOverlay();
  const snackbar = useSnackbar();
  const inset = useBarInset();
  const schedule = useStore(s.schedule);
  const locations = valueOf(useStore(s.locations)) ?? [];
  const [busy, setBusy] = useState<Busy>(null);
  const say = (message: string) => snackbar.show({ message, inset, durationMs: 8000 });

  const run = async (working: string, action: () => Promise<string>) => {
    setBusy({ label: working });
    let message: string;
    try {
      message = await action();
    } catch (error) {
      if (!(error instanceof ScheduleError)) throw error;
      message = `${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`;
    } finally {
      setBusy(null);
    }
    say(message);
  };

  const photo = async () => {
    const reader = s.pictures;
    if (!reader) return;
    let parsed: ParsedSchedule;
    try {
      const path = await reader.pick();
      if (path === null) return;
      setBusy({ label: 'Reading your picture…', note: 'The picture stays on this phone.' });
      try {
        parsed = parseSchedule(await reader.recognize(path));
      } finally {
        setBusy(null);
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
      say([why, ...parsed.notes].join(' '));
      return;
    }
    const summary = await open<ImportSummary>((close) => <ImportReview parsed={parsed} close={close} />);
    if (summary) say(summary.message);
  };

  const paste = async () => {
    const text = await open<string>((close) => <PasteDialog close={close} />);
    if (text === undefined || text.trim() === '') return;
    await run('Reading your schedule…', async () => (await s.schedule.importText(text)).message);
  };

  const calendar = async () => {
    let text: string | null;
    try {
      text = await s.pickCalendarText();
    } catch (error) {
      if (!(error instanceof FormatException)) throw error;
      say(error.message);
      return;
    }
    if (text === null) return;
    const picked = text;
    await run('Reading your schedule…', async () => (await s.schedule.importCalendar(picked)).message);
  };

  const add = async () => {
    const term = termFor(s.terms, isoDate(pacificTime(s.clock())));
    const draft = new ClassDraft({ id: 0, component: 'Lecture', startDate: term?.start, endDate: term?.end });
    const result = await open<Edit>((close) => <ClassEditor title="Add a class" initial={draft} saveLabel="Add" onceAllowed close={close} />);
    if (result?.kind !== 'save') return;
    await run('Checking the class…', async () => (await s.schedule.add(result.draft.toMeeting())).message);
  };

  const change = async (meeting: Meeting) => {
    const result = await open<Edit>((close) => (
      <ClassEditor title="Edit class" initial={ClassDraft.fromMeeting(meeting)} saveLabel="Save" removeLabel="Delete class" saved onceAllowed close={close} />
    ));
    if (result === undefined) return;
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
    if (ok === true) await s.schedule.clear();
  };

  const remove = async (meeting: Meeting) => {
    const undo = await s.schedule.remove(meeting);
    if (undo === null) return;
    snackbar.show({
      message: `Removed ${meeting.label || 'the class'}.`,
      inset,
      action: { label: 'Undo', onPress: () => void undo() },
    });
  };

  const view = shown(schedule);
  const idle = busy === null;
  const today = isoDate(pacificTime(s.clock()));
  const PasteButton = s.pictures ? OutlinedButton : FilledButton;
  return (
    <PanelPage title="My schedule">
      {s.pictures && <FilledButton label="Read a photo" icon="camera" onPress={idle ? () => void photo() : null} />}
      <View style={styles.actions}>
        <PasteButton label="Paste from MyUCSC" icon="paste" onPress={idle ? () => void paste() : null} />
        <OutlinedButton label="Calendar file" icon="calendar" onPress={idle ? () => void calendar() : null} />
        <OutlinedButton label="Add a class" icon="plus" onPress={idle ? () => void add() : null} />
      </View>
      {busy !== null ? <Working label={busy.label} note={busy.note} /> : null}
      {view.kind === 'loading' ? (
        <View style={styles.center}>
          <Spinner />
        </View>
      ) : view.kind === 'error' ? (
        <Problem style={styles.gap} text={`Could not read your saved classes: ${dartErrorText(view.error)}`} />
      ) : view.value.length === 0 ? (
        <Text style={styles.gap}>No classes yet. Paste your schedule, import a calendar, or add one.</Text>
      ) : (
        <>
          {weekOf(view.value).map(({ name, classes }) => (
            <View key={name}>
              <SectionLabel>{name}</SectionLabel>
              <View style={styles.rows}>
                {classes.map(({ meeting, index }) => (
                  <ClassRow key={index} meeting={meeting} location={locations[index] ?? null} today={today} onPress={() => void change(meeting)} />
                ))}
              </View>
            </View>
          ))}
          <SectionLabel>Your data</SectionLabel>
        </>
      )}
      <Text variant="bodySmall" style={styles.footnote}>
        Your classes are saved on this phone. Instructor names are never kept.
      </Text>
      {(valueOf(schedule) ?? []).length > 0 && (
        <OutlinedButton label="Remove all classes" icon="clearAll" style={styles.start} onPress={() => void confirmClear()} />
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

const placeOf = (info: LocationInfo | null, meeting: Meeting): string | null => {
  switch (info?.kind) {
    case 'building':
      return info.buildingName ?? meeting.location;
    case 'online':
      return 'Online';
    case 'tba':
      return 'No room yet';
    case 'unknown':
      return "Not recognised, so it can't be shown on the map";
    default:
      return null;
  }
};

const dayOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return utcDay(y!, m!, d!);
};

/** A class in the list: its time, or its date if it meets once, beside its name and room. A tap opens the form. */
function ClassRow({ meeting, location, today, onPress }: { meeting: Meeting; location: LocationInfo | null; today: string; onPress: () => void }) {
  const { colors: c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const beside = fontScale <= 1.5;
  const timeWidth = width < 360 * fontScale ? timeOnTwoLines : timeOnOneLine;
  const once = meeting.days.length === 0;
  const place = placeOf(location, meeting);
  const unknown = location?.kind === 'unknown';
  const title = meeting.label === '' ? '(untitled)' : meeting.label;
  const when = once ? dayLabel(dayOf(meeting.startDate)) : meeting.timeLabel;
  const room = meeting.location === '' ? (place ?? 'No room') : `${meeting.location}${place === null ? '' : ` (${place})`}`;
  const skipped = meeting.skipDates.filter((d) => d >= today).map((d) => shortDayLabel(dayOf(d)));
  const lines = [...(once ? [meeting.timeLabel] : []), room, ...(skipped.length > 0 ? [`Not meeting ${skipped.join(', ')}`] : [])];
  return (
    <Pressable
      // As in `TwoUp`: a row that was a column keeps the widths of the column unless it is new.
      key={String(beside)}
      accessibilityRole="button"
      accessibilityLabel={[title, when, ...lines].join(', ')}
      accessibilityHint="Opens the class to change it"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        beside && styles.beside,
        { backgroundColor: pressed ? c.fillPress : c.fill },
        unknown ? edge(withAlpha(c.warning, 0.5), 1.5) : edge(c.separator),
      ]}>
      <Text style={[type.footnote, styles.time, beside && [styles.timeColumn, { width: timeWidth * fontScale }]]} color="labelSecondary">
        {wholeTimes(when)}
      </Text>
      <View style={[styles.rowMain, beside && styles.grow]}>
        <Text style={type.headline}>{title}</Text>
        {lines.map((line) => (
          <Text key={line} style={type.footnote} color="labelSecondary">{line}</Text>
        ))}
      </View>
    </Pressable>
  );
}

/** Room for `10:40 AM–11:45 AM` in the footnote size, and for `10:40 AM–`. */
const timeOnOneLine = 124;
const timeOnTwoLines = 72;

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
      title="Paste your schedule"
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
        placeholder="Paste here"
        value={text}
        onChangeText={setText}
        multiline
        minLines={5}
        maxLines={8}
        style={styles.pasteField}
        inputProps={{ accessibilityLabel: 'Paste here' }}
      />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, rowGap: space.xxs, paddingTop: space.xxs },
  working: { padding: space.sm, marginTop: space.xs },
  workingLabel: { marginTop: space.xs },
  gap: { marginTop: space.sm },
  footnote: { marginVertical: space.xs },
  center: { alignItems: 'center', padding: space.md },
  start: { alignSelf: 'flex-start' },
  rows: { gap: space.xxs },
  row: { minHeight: 56, gap: 2, paddingHorizontal: 10, paddingVertical: space.xs, borderRadius: radii.card },
  beside: { flexDirection: 'row', gap: 10 },
  time: { fontVariant: ['tabular-nums'] },
  timeColumn: { maxWidth: '40%', paddingTop: 3 },
  rowMain: { gap: 1 },
  number: { fontVariant: ['tabular-nums'] },
  step: { flexDirection: 'row', gap: 6, marginBottom: space.xxs },
  grow: { flex: 1 },
  pasteField: { marginTop: space.xs },
});
