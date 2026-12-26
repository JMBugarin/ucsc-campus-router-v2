import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { FilledButton, IconButton, TextButton } from '@/components/buttons';
import { Icon, type IconName } from '@/components/icon';
import { Modal } from '@/components/modal';
import { Dialog, OverlayHost, useOverlay } from '@/components/overlay';
import { isoOf, localDateOf, usePickers } from '@/components/pickers';
import { SnackbarHost, useSnackbar } from '@/components/snackbar';
import { Card, edge } from '@/components/surfaces';
import { Text } from '@/components/text';
import { isRoom, type Place } from '@/features/search/place';
import type { SearchRepository } from '@/features/search/search-repository';
import { termFor } from '@/lib/campus/terms';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import { warningOrange } from '@/theme/colors';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import type { ParsedSchedule } from '../ocr/parsed-row';
import type { ImportSummary } from '../schedule-controller';
import { ClassDraft, roomNeedsLook, type RoomState } from './class-draft';
import { ClassEditor, RoomFinder, type Edit } from './class-editor';

type Check = { state: RoomState; suggestion?: Place };
type Props = { parsed: ParsedSchedule; close: (summary?: ImportSummary) => void };

async function checkRoom(search: SearchRepository, location: string): Promise<Check> {
  let state: RoomState;
  try {
    const { kind, roomKnown } = await search.resolve(location);
    if (kind === 'online' || kind === 'tba') return { state: 'none' };
    if (kind === 'building' && roomKnown !== false) return { state: 'found' };
    state = kind === 'building' ? 'unlisted' : 'notFound';
  } catch {
    return { state: 'unchecked' };
  }
  try {
    const suggestion = (await search.search(location)).find((p) => isRoom(p) && p.roomKnown !== false);
    return { state, suggestion };
  } catch {
    return { state };
  }
}

function useRooms(drafts: ClassDraft[]) {
  const { search } = useServices();
  const [checks, setChecks] = useState(new Map<string, Check>());
  const started = useRef(new Set<string>());
  useEffect(() => {
    for (const draft of drafts) {
      const location = draft.location.trim();
      if (!location || started.current.has(location)) continue;
      started.current.add(location);
      void checkRoom(search, location).then((check) => setChecks((all) => new Map(all).set(location, check)));
    }
  }, [drafts, search]);
  return checks;
}

export function ImportReview(props: Props) {
  const cancel = useRef<() => void>(() => {});
  return (
    <Modal visible animationType="slide" onRequestClose={() => void cancel.current()}>
      <SnackbarHost>
        <OverlayHost>
          <Review {...props} backRef={cancel} />
        </OverlayHost>
      </SnackbarHost>
    </Modal>
  );
}

function Review({ parsed, close, backRef }: Props & { backRef: React.RefObject<() => void> }) {
  const { schedule, clock, terms } = useServices();
  const { colors } = useTheme();
  const { open } = useOverlay();
  const snackbar = useSnackbar();
  const { pickDate } = usePickers();
  const [dates, setDates] = useState<{ start: string; end: string } | null>(() => termFor(terms, isoDate(pacificTime(clock()))));
  const [undated, setUndated] = useState(() => new Set(parsed.rows.flatMap((r, i) => r.startDate && r.endDate ? [] : [i])));
  const [drafts, setDrafts] = useState(() => parsed.rows.map((row, id) => {
    const d = ClassDraft.fromRow(id, row);
    return dates && undated.has(id) ? d.copyWith({ startDate: dates.start, endDate: dates.end }) : d;
  }));
  const [saving, setSaving] = useState(false);
  const [saveBar, setSaveBar] = useState(82);
  const inset = useSafeAreaInsets().bottom + saveBar;
  const checks = useRooms(drafts);
  const checked = (d: ClassDraft) => checks.get(d.location.trim());
  const invalid = drafts.some((d) => d.problem);
  const count = drafts.length;
  const looks = drafts.filter((d) => d.problem || d.flagged || roomNeedsLook(checked(d)?.state ?? 'none')).length;
  const amount = count + (count === 1 ? ' class' : ' classes');
  const found = !count ? 'No classes left.' : 'Found ' + amount + (!looks ? '.' : ', ' + looks + (looks === 1 ? ' needs' : ' need') + ' a look.');
  useAnnouncement(found);

  const chooseDates = async () => {
    const last = new Date(2100, 0, 1);
    const from = await pickDate({ title: 'Start date', first: new Date(2020, 0, 1), last, initial: localDateOf(dates?.start ?? '') ?? new Date() });
    if (!from) return;
    const end = localDateOf(dates?.end ?? '');
    const to = await pickDate({ title: 'End date', first: from, last, initial: end && end > from ? end : from });
    if (!to) return;
    const range = { start: isoOf(from), end: isoOf(to) };
    setDates(range);
    setDrafts((all) => all.map((d) => undated.has(d.id) ? d.copyWith({ startDate: range.start, endDate: range.end }) : d));
  };
  const replace = (draft: ClassDraft) => setDrafts((all) => all.map((d) => d.id === draft.id ? draft : d));
  const remove = (draft: ClassDraft) => {
    const index = drafts.findIndex((d) => d.id === draft.id);
    if (index < 0) return;
    setDrafts((all) => all.filter((d) => d.id !== draft.id));
    snackbar.show({
      message: 'Removed ' + (draft.label || 'the class') + '.', inset,
      action: { label: 'Undo', onPress: () => setDrafts((all) => [...all.slice(0, index), draft, ...all.slice(index)]) },
    });
  };
  const edit = async (draft: ClassDraft) => {
    const result = await open<Edit>((done) => <ClassEditor initial={draft} close={done} />);
    if (!result) return;
    if (result.kind === 'remove') return remove(draft);
    if (result.draft.startDate !== dates?.start || result.draft.endDate !== dates?.end) setUndated((ids) => { const next = new Set(ids); next.delete(draft.id); return next; });
    replace(result.draft);
  };
  const find = async (draft: ClassDraft) => {
    const place = await open<Place>((done) => <RoomFinder initial={draft.location} close={done} />);
    if (place) replace(draft.copyWith({ location: place.query }));
  };
  const cancel = async () => {
    if (saving) return;
    if (!count || await open<boolean>((done) => (
      <Dialog title="Discard this import?" onDismiss={() => done()} actions={<>
        <TextButton label="Keep checking" onPress={() => done(false)} />
        <FilledButton label="Discard" onPress={() => done(true)} />
      </>}>
        <Text>Nothing has been saved.</Text>
      </Dialog>
    ))) close();
  };
  useEffect(() => { backRef.current = cancel; });
  const save = async () => {
    setSaving(true);
    try {
      close(await schedule.addChecked(drafts.map((d) => d.toMeeting()), parsed.notes));
    } catch {
      setSaving(false);
      snackbar.show({ message: "Couldn't save your classes. Try again.", inset });
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <View style={styles.bar}>
        <View style={styles.barEnd}>
          <IconButton tooltip="Cancel import" icon="close" onPress={saving ? null : () => void cancel()} />
        </View>
        <Text style={styles.barTitle} variant="titleMedium" maxFontSizeMultiplier={1.34} accessibilityRole="header">Check your classes</Text>
        {Platform.OS === 'ios' && <View style={styles.barEnd} />}
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        <Text accessibilityLiveRegion="polite" variant="titleMedium">{found}</Text>
        <Text variant="bodySmall" style={styles.below}>Read on this phone: the picture was never sent anywhere. Nothing is saved until you tap Save.</Text>
        {invalid && <Text color="statusLateFill" style={styles.invalid}>Fix or remove the classes marked in red to save.</Text>}
        {parsed.notes.map((note, i) => <Text key={i} style={styles.below}>{note}</Text>)}
        {[...checks.values()].some((c) => c.state === 'unchecked') && (
          <Card style={[styles.card, styles.banner]}>
            <Icon name="cloud_off_outlined" color={colors.labelPrimary} />
            <Text style={styles.root}>Couldn&apos;t check the rooms, so they will be saved as read.</Text>
          </Card>
        )}
        {drafts.some((d) => undated.has(d.id)) && (
          <Card style={[styles.card, styles.dates]}>
            <Text>{dates ? 'The picture shows no dates for some classes, so they run ' + dates.start + ' to ' + dates.end + '.'
              : 'The picture shows no dates for some classes. Choose when they run.'}</Text>
            <TextButton style={styles.start} label={dates ? 'Change dates' : 'Choose dates'} onPress={() => void chooseDates()} />
          </Card>
        )}
        {drafts.map((d) => {
          const { state, suggestion } = checked(d) ?? { state: d.location.trim() ? 'checking' : 'none' };
          const warning = d.flagged || roomNeedsLook(state);
          const when = [d.daysLabel, d.timeLabel].filter(Boolean).join('  ');
          return (
            <Card key={d.id} style={[styles.card, styles.found, (d.problem || warning) ? [styles.look, edge(d.problem ? colors.statusLateFill : warningOrange, 1.5)] : null]}>
              <Pressable accessibilityRole="button" onPress={() => void edit(d)}>
                <View style={styles.label}><Text variant="titleMedium">{d.label || '(no course)'}</Text></View>
                {when !== '' && <Text>{when}</Text>}
                <Text>{d.location || 'No room'}</Text>
              </Pressable>
              <View style={styles.remove}>
                <IconButton icon="close" tooltip={'Remove ' + (d.label || 'this class')} onPress={() => remove(d)} />
              </View>
              {d.problem ? <Text color="statusLateFill" style={styles.note}>{d.problem}</Text> :
                d.flagged && d.reasons.map((reason) => <Note key={reason} icon="warning_amber_rounded" color={warningOrange} text={reason} />)}
              {state === 'checking' && <Note icon="hourglass_empty" color={colors.labelPrimary} text="Checking the room…" />}
              {roomNeedsLook(state) && <Note icon="location_off_outlined" color={warningOrange}
                text={state === 'notFound' ? "I don't recognise this room." : "That room number isn't one I know in this building."} />}
              <View style={styles.actions}>
                {suggestion && <TextButton icon="check" label={'Use ' + suggestion.label} onPress={() => replace(d.copyWith({ location: suggestion.query }))} />}
                {roomNeedsLook(state) && <TextButton icon="search" label="Find the room" onPress={() => void find(d)} />}
                <TextButton label="Edit" onPress={() => void edit(d)} />
              </View>
            </Card>
          );
        })}
        <TextButton style={styles.start} label="Cancel" onPress={saving ? null : () => void cancel()} />
      </ScrollView>
      <View style={styles.save} onLayout={(e) => setSaveBar(e.nativeEvent.layout.height)}>
        <FilledButton label={'Save ' + amount} onPress={saving || invalid || !count ? null : () => void save()} />
      </View>
    </SafeAreaView>
  );
}

function Note({ icon, color, text }: { icon: IconName; color: string; text: string }) {
  return (
    <View style={[styles.note, styles.noteRow]}>
      <Icon name={icon} size={18} color={color} />
      <Text style={styles.root}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { minHeight: 56, flexDirection: 'row', alignItems: 'center' },
  barEnd: { width: 56, alignItems: 'center' },
  barTitle: { flex: 1, ...Platform.select({ ios: { textAlign: 'center' }, default: { paddingHorizontal: space.md } }) },
  list: { padding: space.md },
  below: { marginTop: space.xxs },
  invalid: { marginTop: space.xs },
  card: { marginTop: space.sm, marginBottom: 0 },
  banner: { padding: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dates: { padding: space.sm },
  start: { alignSelf: 'flex-start' },
  found: { paddingStart: space.md, paddingEnd: space.xxs, paddingVertical: space.xs },
  look: { borderRadius: 12 },
  label: { minHeight: 48, justifyContent: 'center', paddingEnd: 48 },
  remove: { position: 'absolute', top: space.xs, right: space.xxs },
  note: { marginTop: space.xxs, marginEnd: space.sm },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
  save: { padding: space.md },
});
