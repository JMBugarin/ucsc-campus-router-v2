import { useNavigation } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Banner } from '@/components/banner';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { SegmentedControl } from '@/components/controls';
import { OutlinedField } from '@/components/fields';
import { Icon } from '@/components/icon';
import { Dialog, dialogTextStyle, useAlone, useOverlay } from '@/components/overlay';
import { PanelPage, usePanel } from '@/components/panel';
import { LinearProgress, Spinner } from '@/components/progress';
import { useSnackbar } from '@/components/snackbar';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { dayOf } from '@/features/today/day-plan';
import { DayView } from '@/features/today/day-view';
import { shown, valueOf } from '@/lib/async-value';
import { holidaysOf, type Dates } from '@/lib/campus/terms';
import { dartErrorText, FormatException } from '@/lib/dart/errors';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { AddSheet, type Addition } from './add-sheet';
import type { ParsedSchedule } from './ocr/parsed-row';
import { PictureException } from './ocr/picture-reader';
import { parseSchedule } from './ocr/schedule-parser';
import { ClassDraft } from './review/class-draft';
import { ClassEditor, type Edit } from './review/class-editor';
import { ImportReview } from './review/import-review';
import { ScheduleError } from './import/clean';
import { eventType, type Meeting } from './meeting';
import { currentSchedule, onlyIn, quarterToAdd, schedulesOf, termOf, type Quarter, type Schedule } from './quarter';
import type { ImportSummary } from './schedule-controller';
import { useStoreChange } from './use-store-change';
import { AcademicDates } from './academic-dates';
import { finalsOf } from './finals';
import { WeekCalendar } from './week-calendar';
import { WeekList } from './week-list';

/** What an import added, or undefined if the student left it. */
type Added = readonly Meeting[] | undefined;

const clampDay = (iso: string, { start, end }: Dates) => (iso < start ? start : iso > end ? end : iso);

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
  const page = useStore(s.schedulePage);
  const panel = usePanel();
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

  const run = (working: string, action: () => Promise<string | ImportSummary>) => store(async (): Promise<Added> => {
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
    if (typeof message === 'string') {
      say(message);
      return;
    }
    await result(message);
    return message.meetings;
  });

  const photo = async (term: Dates | null): Promise<Added> => {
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
    const summary = await open<ImportSummary>((close) => <ImportReview parsed={parsed} term={term} close={close} />);
    if (summary) await result(summary);
    return summary?.meetings;
  };

  const paste = async (term: Dates): Promise<Added> => {
    const text = await alone(() => open<string>((close) => <PasteDialog close={close} />));
    if (text === undefined || text.trim() === '') return;
    if (/BEGIN:VCALENDAR/i.test(text)) return reviewCalendar(text, term);
    return run('Reading your schedule…', () => s.schedule.importText(text, term));
  };

  const calendar = async (term: Dates): Promise<Added> => {
    let text: string | null;
    try {
      text = (await alone(() => s.pickCalendarText())) ?? null;
    } catch (error) {
      say(error instanceof FormatException ? error.message : "Couldn't open that file. Try again.");
      return;
    }
    if (text === null) return;
    return reviewCalendar(text, term);
  };

  const reviewCalendar = async (text: string, term: Dates): Promise<Added> => {
    setBusy('Reading your schedule…');
    try {
      const { meetings, notes } = await s.repository.importCalendar(text, term);
      setBusy(null);
      const checked = meetings.length === 0 ? meetings : await open<readonly Meeting[]>((close) => (
        <CalendarReview meetings={meetings} close={close} />
      ));
      if (checked) return run('Saving your schedule…', () => s.schedule.addChecked(checked, notes));
    } catch (error) {
      setBusy(null);
      say(error instanceof ScheduleError ? `${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.` : "Couldn't read that calendar. Try again.");
    }
  };

  const byHand = async (way: 'class' | 'event', chosen: Quarter, suggested: boolean): Promise<Added> => {
    const now = isoDate(pacificTime(s.clock()));
    // The suggestion is for classes. An event is more likely soon.
    const soon = way === 'event' && suggested;
    const quarter = soon ? quarterToAdd([], s.terms, now) : chosen;
    const term = termOf(quarter, s.terms);
    const event = way === 'event';
    const draft = event
      ? new ClassDraft({ id: 0, component: eventType, once: true, startDate: soon ? now : clampDay(now, term ?? quarter), endDate: (term ?? quarter).end })
      : new ClassDraft({ id: 0, component: 'Lecture', startDate: term?.start, endDate: term?.end });
    const result = await alone(() => open<Edit>((close) => <ClassEditor title={event ? 'Add an event' : 'Add a class'} initial={draft} saveLabel="Add" onceAllowed others={meetings} close={close} />));
    if (result?.kind !== 'save') return;
    return run(event ? 'Checking the event…' : 'Checking the class…', () => s.schedule.add(result.draft.toMeeting()));
  };

  const change = async (row: Meeting) => {
    // An Undo or a Try again can still be on its way to the phone.
    const meeting = await s.schedule.asSaved(row);
    if (meeting === null || !navigation.isFocused()) return;
    const result = await open<Edit>((close) => (
      <ClassEditor title={meeting.isEvent ? 'Edit event' : 'Edit class'} initial={ClassDraft.fromMeeting(meeting)} saveLabel="Save" removeLabel={meeting.isEvent ? 'Delete event' : 'Delete class'} saved onceAllowed others={meetings.filter((m) => m !== row && m !== meeting)} close={close} />
    ));
    if (result === undefined) return;
    // An Undo from before looks for the class as it was.
    snackbar.hide();
    if (result.kind === 'remove') return remove(meeting);
    const edited = result.draft.toMeeting();
    await run(meeting.isEvent ? 'Checking the event…' : 'Checking the class…', async () =>
      (await s.schedule.edit(meeting, edited)) ? `Saved ${edited.label}.` : `${edited.label} is no longer in your schedule.`,
    );
  };

  const confirmRemove = async (quarter: Schedule) => {
    const here = onlyIn(quarter, schedules);
    const stay = here.length < quarter.meetings.length;
    const ok = await open<boolean>((close) => (
      <Dialog
        title={`Remove ${quarter.name}?`}
        onDismiss={() => close()}
        actions={
          <>
            <TextButton label="Cancel" onPress={() => close(false)} />
            <FilledButton label="Remove" onPress={here.length > 0 ? () => close(true) : null} />
          </>
        }>
        <DialogText>
          {`This deletes its classes and events from this phone.${stay ? ' Entries that go on in another quarter stay. Delete those one by one.' : ''}`}
        </DialogText>
      </Dialog>
    ));
    if (ok !== true) return;
    snackbar.hide();
    await store(async () => {
      await s.schedule.removeAll(here);
      if (!stay) s.schedulePage.close();
    });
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
  const today = isoDate(pacificTime(useStore(s.now)));
  const meetings = view.kind === 'data' ? view.value : [];
  const finals = finalsOf(meetings, s.academic, holidaysOf(s.terms, s.academic));
  const classOf = (m: Meeting) => finals.get(m) ?? m;
  const schedules = schedulesOf([...meetings, ...finals.keys()], today);
  const current = currentSchedule(schedules, today);
  const places = new Map((valueOf(schedule) ?? []).map((m, i) => [m, locations[i] ?? null]));

  const openCard = (quarter: Schedule) => {
    const day = quarter === current ? null : quarter.meetings.map((m) => m.startDate).filter((d) => d >= quarter.start).sort()[0] ?? quarter.start;
    if (day === null) s.viewedDay.backToToday();
    else s.viewedDay.show(dayOf(day));
    s.schedulePage.open(quarter.name);
    if (navigation.isFocused()) panel.show('full');
  };

  const add = async (to?: Quarter) => {
    const suggested = quarterToAdd(schedules, s.terms, today);
    const choice = await alone(() => open<Addition>((close) => <AddSheet pictures={s.pictures !== null} quarter={to} suggested={suggested} close={close} />));
    if (choice === undefined) return;
    const term = termOf(choice.quarter, s.terms);
    let added: Added;
    switch (choice.way) {
      case 'picture':
        added = await photo(term);
        break;
      case 'paste':
        added = await paste(term ?? choice.quarter);
        break;
      case 'calendar':
        added = await calendar(term ?? choice.quarter);
        break;
      default:
        added = await byHand(choice.way, choice.quarter, to === undefined && choice.quarter.name === suggested.name);
    }
    if (added === undefined || added.length === 0) return;
    const has = (q: Schedule) => q.meetings.some((m) => added.includes(m));
    const now = schedulesOf(valueOf(s.schedule.state) ?? [], today);
    const card = now.find((q) => q.name === choice.quarter.name && has(q)) ?? now.find((q) => q.meetings.includes(added[0]!));
    if (card !== undefined) openCard(card);
  };

  const canAdd = idle && view.kind === 'data';
  return (
    <PanelPage title="Schedule">
      <FilledButton label="Add schedule" icon="plus" onPress={canAdd ? () => void add() : null} />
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
      ) : schedules.length === 0 ? (
        <Banner icon="calendar" title="No schedules yet" style={styles.gap}>
          <Text style={type.subhead}>
            Add your classes from MyUCSC, or your own events. They stay on this phone.
          </Text>
        </Banner>
      ) : (
        schedules.map((quarter) => {
          const opened = page.open === quarter.name;
          return (
            <View key={quarter.name} style={styles.gap}>
              <ScheduleCard schedule={quarter} now={quarter === current} opened={opened} onPress={() => (opened ? s.schedulePage.close() : openCard(quarter))} />
              {opened ? (
                <>
                  <View style={styles.view}>
                    <SegmentedControl options={views} selected={page.view} onSelected={(v) => s.schedulePage.show(v)} />
                    {page.view === 'week' ? <SegmentedControl options={weekViews} selected={page.week} onSelected={(v) => void s.schedulePage.showWeek(v)} /> : null}
                  </View>
                  {page.view === 'day' ? (
                    <DayView meetings={quarter.meetings} />
                  ) : page.week === 'calendar' ? (
                    <WeekCalendar meetings={quarter.meetings} onPress={(m) => void alone(() => change(classOf(m)))} />
                  ) : (
                    <>
                      <WeekList meetings={quarter.meetings} locationOf={(m) => places.get(classOf(m)) ?? null} today={today} onPress={(m) => void alone(() => change(classOf(m)))} />
                      <AcademicDates title="UCSC dates" from={quarter.start > today ? quarter.start : today} to={quarter.end} />
                    </>
                  )}
                  <View style={styles.actions}>
                    <OutlinedButton label={`Add to ${quarter.name}`} icon="plus" style={styles.action} onPress={canAdd ? () => void add(quarter) : null} />
                    <TextButton label="Remove" accessibilityLabel={`Remove ${quarter.name}`} icon="trash" onPress={canAdd ? () => void alone(() => confirmRemove(quarter)) : null} />
                  </View>
                </>
              ) : null}
            </View>
          );
        })
      )}
    </PanelPage>
  );
}

const views = [
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
] as const;

const weekViews = [
  { value: 'list', label: 'List' },
  { value: 'calendar', label: 'Calendar' },
] as const;

/** A quarter in the list: its name, and its classes on a small line. */
function ScheduleCard({ schedule, now, opened, onPress }: { schedule: Schedule; now: boolean; opened: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  const names = [...new Set(schedule.meetings.map((m) => m.course))].join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${schedule.name}, ${names}`}
      accessibilityState={{ expanded: opened }}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? c.fillPress : c.fill }, now ? edge(c.accentLine) : null]}>
      <View style={styles.grow}>
        <Text style={type.title2}>{schedule.name}</Text>
        <Text style={type.footnote} color="labelSecondary" numberOfLines={opened ? undefined : 2}>{names}</Text>
      </View>
      <View style={opened ? styles.turned : null}>
        <Icon name="down" size={18} color={c.labelTertiary} />
      </View>
    </Pressable>
  );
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

function DialogText({ children }: { children: string }) {
  const { colors: c } = useTheme();
  return <Text style={[dialogTextStyle, { color: c.labelPrimary }]}>{children}</Text>;
}

function CalendarReview({ meetings, close }: { meetings: readonly Meeting[]; close: (checked?: readonly Meeting[]) => void }) {
  const [checked, setChecked] = useState(meetings);
  return (
    <Dialog title="Check your calendar" onDismiss={() => close()} actions={<>
      <TextButton label="Cancel" onPress={() => close()} />
      <FilledButton label="Save" onPress={() => close(checked)} />
    </>}>
      {meetings.map((m, i) => (
        <View key={i}>
          <DialogText>{`${m.label} · ${m.whenLabel} · ${m.timeLabel}`}</DialogText>
          <SegmentedControl
            options={[{ label: 'Class', value: false }, { label: 'Event', value: true }]}
            selected={checked[i]!.isEvent}
            onSelected={(event) => setChecked((all) => all.map((entry, index) => {
              if (index !== i) return entry;
              if (event === m.isEvent) return m;
              return m.copyWith({ course: m.label.slice(0, 40), component: event ? eventType : '' });
            }))}
          />
        </View>
      ))}
    </Dialog>
  );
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, rowGap: space.xxs, paddingTop: space.sm },
  action: { flexGrow: 1 },
  working: { padding: space.sm, marginTop: space.xs },
  workingLabel: { marginTop: space.xs },
  gap: { marginTop: space.sm },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radii.card, paddingHorizontal: space.sm, paddingVertical: space.xs },
  turned: { transform: [{ rotate: '180deg' }] },
  view: { marginTop: space.xs, gap: space.xs },
  center: { alignItems: 'center', padding: space.lg },
  start: { alignSelf: 'flex-start' },
  number: { fontVariant: ['tabular-nums'] },
  step: { flexDirection: 'row', gap: 6, marginBottom: space.xxs },
  grow: { flex: 1 },
});
