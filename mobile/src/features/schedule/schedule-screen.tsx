import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassIconButton } from '@/components/controls';
import { OutlinedField } from '@/components/fields';
import { useFloatingBarInset } from '@/components/floating-bar';
import { Dialog, dialogTextStyle, useOverlay } from '@/components/overlay';
import { CircularProgress, LinearProgress } from '@/components/progress';
import { useSnackbar } from '@/components/snackbar';
import { Card, edge, LargeTitleHeader } from '@/components/surfaces';
import { Text } from '@/components/text';
import { shortDayLabel } from '@/features/today/day-plan';
import { shown, valueOf } from '@/lib/async-value';
import { termFor } from '@/lib/campus/terms';
import { dartErrorText, FormatException } from '@/lib/dart/errors';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { roles } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { warningOrange } from '@/theme/colors';

import { AddClassDialog } from './add-class-dialog';
import type { ParsedSchedule } from './ocr/parsed-row';
import { PictureException } from './ocr/picture-reader';
import { parseSchedule } from './ocr/schedule-parser';
import { ImportReview } from './review/import-review';
import { ScheduleError } from './import/clean';
import type { LocationInfo, Meeting } from './meeting';
import type { ImportSummary } from './schedule-controller';

type Busy = { label: string; note?: string } | null;

export function ScheduleScreen() {
  const s = useServices();
  const { open } = useOverlay();
  const snackbar = useSnackbar();
  const inset = useFloatingBarInset();
  const schedule = useStore(s.schedule);
  const locations = valueOf(useStore(s.locations)) ?? [];
  const [busy, setBusy] = useState<Busy>(null);
  const say = (message: string) => snackbar.show({ message, inset, durationMs: 8000 });

  const run = async (working: string, action: () => Promise<ImportSummary>, note?: string) => {
    setBusy({ label: working, note });
    let message: string;
    try {
      message = (await action()).message;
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
      setBusy({ label: 'Reading your picture…' });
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
    await run('Reading your schedule…', () => s.schedule.importText(text));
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
    await run('Reading your schedule…', () => s.schedule.importCalendar(picked));
  };

  const add = async () => {
    const term = termFor(s.terms, isoDate(pacificTime(s.clock())));
    const meeting = await open<Meeting>((close) => (
      <AddClassDialog term={term === null ? null : { start: term.start, end: term.end }} close={close} />
    ));
    if (meeting === undefined) return;
    await run('Checking the class…', () => s.schedule.add(meeting));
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
    const index = await s.schedule.remove(meeting);
    if (index < 0) return;
    snackbar.show({
      message: `Removed ${meeting.label || 'the class'}.`,
      inset,
      action: { label: 'Undo', onPress: () => void s.schedule.putBack(meeting, index) },
    });
  };

  const view = shown(schedule);
  const meetings = valueOf(schedule) ?? [];
  const idle = busy === null;
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: space.md + inset }]}>
        <LargeTitleHeader
          title="My schedule"
          actions={
            meetings.length > 0 ? (
              <GlassIconButton icon="delete_sweep_outlined" tooltip="Remove all classes" onPress={() => void confirmClear()} />
            ) : undefined
          }
        />
        <View style={styles.actions}>
          <FilledButton label="Paste from MyUCSC" icon="content_paste" onPress={idle ? () => void paste() : null} />
          <OutlinedButton label="Calendar file" icon="event" onPress={idle ? () => void calendar() : null} />
          {s.pictures && <OutlinedButton label="Read a photo" icon="photo_camera_outlined" onPress={idle ? () => void photo() : null} />}
          <OutlinedButton label="Add a class" icon="add" onPress={idle ? () => void add() : null} />
        </View>
        {busy !== null ? <Working label={busy.label} note={busy.note} /> : null}
        <Text variant="bodySmall" style={styles.footnote}>
          Your classes are saved on this phone. Instructor names are never kept.
        </Text>
        {view.kind === 'loading' ? (
          <View style={styles.center}>
            <CircularProgress />
          </View>
        ) : view.kind === 'error' ? (
          <Text>Could not read your saved classes: {dartErrorText(view.error)}</Text>
        ) : view.value.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.centerText}>No classes yet. Paste your schedule, import a calendar, or add one.</Text>
          </View>
        ) : (
          view.value.map((meeting, i) => (
            <MeetingTile
              key={`${i}|${meeting.label}|${meeting.start}`}
              meeting={meeting}
              location={i < locations.length ? locations[i]! : null}
              onDelete={() => void remove(meeting)}
              onRestore={() => void s.schedule.restoreAllDays(meeting)}
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Working({ label, note }: { label: string; note?: string }) {
  return (
    <View style={styles.working}>
      <LinearProgress />
      <Text style={styles.workingLabel}>{label}</Text>
      {note !== undefined ? <Text>{note}</Text> : null}
    </View>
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

const skipLabel = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return shortDayLabel(utcDay(y!, m!, d!));
};

function MeetingTile({
  meeting,
  location,
  onDelete,
  onRestore,
}: {
  meeting: Meeting;
  location: LocationInfo | null;
  onDelete: () => void;
  onRestore: () => void;
}) {
  const { colors: c } = useTheme();
  const place = placeOf(location, meeting);
  const unknown = location?.kind === 'unknown';
  return (
    <Card style={unknown ? [styles.unknownCard, edge(warningOrange, 1.5)] : undefined}>
      <View style={styles.tile}>
        <View style={styles.grow}>
          <Text variant="bodyLarge">{meeting.label === '' ? '(untitled)' : meeting.label}</Text>
          <Text style={[roles.bodyMedium, { color: c.labelPrimary }]}>
            {`${meeting.whenLabel}  ${meeting.timeLabel}\n${meeting.location}${place === null ? '' : ` (${place})`}`}
          </Text>
          {meeting.skipDates.length > 0 ? (
            <View style={styles.skipRow}>
              <Text variant="bodySmall" style={styles.grow}>
                Not meeting {meeting.skipDates.map(skipLabel).join(', ')}
              </Text>
              <TextButton label="Restore" onPress={onRestore} />
            </View>
          ) : null}
        </View>
        <IconButton icon="close" tooltip={`Remove ${meeting.label}`} color={c.labelSecondary} onPress={onDelete} />
      </View>
    </Card>
  );
}

function DialogText({ children }: { children: string }) {
  const { colors: c } = useTheme();
  return <Text style={[dialogTextStyle, { color: c.labelPrimary }]}>{children}</Text>;
}

function PasteDialog({ close }: { close: (text?: string) => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog
      title="Paste your schedule"
      onDismiss={() => close()}
      actions={
        <>
          <TextButton label="Cancel" onPress={() => close()} />
          <FilledButton label="Import" onPress={() => close(text)} />
        </>
      }>
      <DialogText>In MyUCSC open Enrollment, then Class Schedule. Select the whole page, copy it, and paste it here.</DialogText>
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
  screen: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingTop: space.xs },
  actions: { marginTop: space.sm, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  working: { paddingTop: space.sm },
  workingLabel: { marginTop: space.xs },
  footnote: { marginTop: space.xs, marginBottom: space.sm },
  center: { alignItems: 'center' },
  empty: { paddingVertical: space.xxl, alignItems: 'center' },
  centerText: { textAlign: 'center' },
  tile: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 88, paddingVertical: space.xs, paddingStart: space.md, paddingEnd: space.xl, gap: space.md },
  grow: { flex: 1 },
  skipRow: { flexDirection: 'row', alignItems: 'center' },
  unknownCard: { borderRadius: 12 },
  pasteField: { marginTop: space.sm },
});
