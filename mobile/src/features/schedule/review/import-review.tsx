import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { Banner, Problem } from '@/components/banner';
import { FilledButton, IconButton, LabelLimit, OutlinedButton, TextButton, touchInset } from '@/components/buttons';
import { GlassSurface } from '@/components/glass';
import { sheetCorner, sheetGap } from '@/components/grabber';
import { Modal } from '@/components/modal';
import { Dialog, OverlayHost, useAlone, useOverlay } from '@/components/overlay';
import { isoOf, localDateOf, usePickers } from '@/components/pickers';
import { SnackbarHost, useSnackbar, useSnackbarFloor } from '@/components/snackbar';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import type { Place } from '@/features/search/place';
import { wholeTimes } from '@/lib/format';
import { secondLine, withAlpha } from '@/theme/colors';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import type { Dates } from '@/lib/campus/terms';
import type { ParsedSchedule } from '../ocr/parsed-row';
import type { ImportSummary } from '../schedule-controller';
import { ClassDraft, roomNeedsLook } from './class-draft';
import { ClassEditor, dateLabel, type Edit } from './class-editor';
import { Note, RoomFinder, RoomNote, useRoomCheck, useRooms, type RoomCheck } from './rooms';

type Props = {
  parsed: ParsedSchedule;
  /** The dates of the quarter, for classes that the picture has none for. */
  term: Dates | null;
  close: (summary?: ImportSummary) => void;
};

/** Shows the classes read from a picture, over the page, until the student saves them or gives up. */
export function ImportReview(props: Props) {
  const cancel = useRef<() => void>(() => {});
  return (
    <Modal transparent visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => void cancel.current()}>
      <SnackbarHost>
        <OverlayHost>
          <Review {...props} backRef={cancel} />
        </OverlayHost>
      </SnackbarHost>
    </Modal>
  );
}

function Review({ parsed, term, close, backRef }: Props & { backRef: React.RefObject<() => void> }) {
  const { schedule } = useServices();
  const { colors } = useTheme();
  const { open } = useOverlay();
  const alone = useAlone();
  const snackbar = useSnackbar();
  const { pickDate } = usePickers();
  const [dates, setDates] = useState<Dates | null>(term);
  const [undated, setUndated] = useState(() => new Set(parsed.rows.flatMap((r, i) => r.startDate && r.endDate ? [] : [i])));
  const [listed, setListed] = useState(() => parsed.rows.map((row, id) => ClassDraft.fromRow(id, row)));
  const drafts = listed.map((d) => (dates && undated.has(d.id) ? d.copyWith({ startDate: dates.start, endDate: dates.end }) : d));
  const [saving, setSaving] = useState(false);
  const [saveBar, setSaveBar] = useState(82);
  const safe = useSafeAreaInsets();
  const below = sheetGap + Math.max(0, safe.bottom - sheetGap);
  useSnackbarFloor(below + saveBar);
  const check = useRoomCheck();
  const checks = useRooms(check, drafts.map((d) => d.location.trim()));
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
    setDates({ start: isoOf(from), end: isoOf(to) });
  };
  const replace = (draft: ClassDraft) => setListed((all) => all.map((d) => d.id === draft.id ? draft : d));
  const remove = (draft: ClassDraft) => {
    const index = drafts.findIndex((d) => d.id === draft.id);
    if (index < 0) return;
    setListed((all) => all.filter((d) => d.id !== draft.id));
    snackbar.show({
      message: 'Removed ' + (draft.label || 'the class') + '.',
      action: { label: 'Undo', onPress: () => setListed((all) => [...all.slice(0, index), draft, ...all.slice(index)]) },
    });
  };
  const edit = async (draft: ClassDraft) => {
    const result = await alone(() => open<Edit>((done) => <ClassEditor title="Edit class" initial={draft} saveLabel="Done" removeLabel="Remove" others={drafts.filter((d) => d.id !== draft.id)} check={check} close={done} />));
    if (!result) return;
    if (result.kind === 'remove') return remove(draft);
    if (result.draft.startDate !== dates?.start || result.draft.endDate !== dates?.end) setUndated((ids) => { const next = new Set(ids); next.delete(draft.id); return next; });
    replace(result.draft);
  };
  const find = async (draft: ClassDraft) => {
    const place = await alone(() => open<Place>((done) => <RoomFinder initial={draft.location} close={done} />));
    if (place) replace(draft.copyWith({ location: place.query }));
  };
  const cancel = async () => {
    if (saving) return;
    if (!count || await alone(() => open<boolean>((done) => (
      <Dialog title="Discard this import?" onDismiss={() => done()} actions={<>
        <TextButton label="Keep checking" onPress={() => done(false)} />
        <FilledButton label="Discard" onPress={() => done(true)} />
      </>}>
        <Text>Nothing has been saved.</Text>
      </Dialog>
    )))) close();
  };
  useEffect(() => { backRef.current = cancel; });
  const save = async () => {
    snackbar.hide();
    setSaving(true);
    try {
      close(await schedule.addChecked(drafts.map((d) => d.toMeeting()), parsed.notes));
    } catch {
      setSaving(false);
      snackbar.show({ message: "Couldn't save your classes. Try again." });
    }
  };

  return (
    <View style={[styles.window, { backgroundColor: colors.scrim, paddingTop: safe.top + space.xs, paddingLeft: Math.max(sheetGap, safe.left), paddingRight: Math.max(sheetGap, safe.right) }]}>
      <GlassSurface strong radius={{ top: radii.panel, bottom: sheetCorner(0, safe.bottom) }} style={styles.sheet} contentStyle={[styles.inside, { paddingBottom: below - sheetGap }]}>
        <View accessibilityViewIsModal onAccessibilityEscape={() => void cancel()} style={styles.fill}>
          <View style={styles.bar}>
            <View style={styles.close}>
              <IconButton icon="close" tooltip="Cancel import" onPress={saving ? null : () => void cancel()} />
            </View>
            <Text maxFontSizeMultiplier={2} variant="titleLarge" accessibilityRole="header">Check your classes</Text>
          </View>
          <ScrollView style={styles.fill} contentContainerStyle={styles.list}>
            {/* It stays mounted, because TalkBack reads only what changes in a live region. */}
            <View accessibilityLiveRegion="polite">
              {looks > 0 ? (
                <Banner tone="warning" title={found}>
                  <Text style={type.subhead}>Tap a class to fix its room, time or days.</Text>
                </Banner>
              ) : (
                <Text variant="titleMedium">{found}</Text>
              )}
            </View>
            <Text variant="bodySmall">Read on this phone: the picture was never sent anywhere. Nothing is saved until you tap Save.</Text>
            {invalid && <Problem text="Fix or remove the classes marked in red to save." />}
            {parsed.notes.map((note, i) => <Text key={i} style={type.subhead} color="labelSecondary">{note}</Text>)}
            {[...checks.values()].some((c) => c.state === 'unchecked') && (
              <Banner tone="warning" icon="offline">
                <Text style={type.subhead}>Couldn&apos;t check the rooms, so they will be saved as read.</Text>
              </Banner>
            )}
            {drafts.some((d) => undated.has(d.id)) && (
              <Card style={styles.dates}>
                <Text style={type.subhead}>{dates ? 'The picture shows no dates for some classes, so they run ' + dateLabel(dates.start) + ' to ' + dateLabel(dates.end) + '.'
                  : 'The picture shows no dates for some classes. Choose when they run.'}</Text>
                <OutlinedButton icon="calendar" style={styles.start} label={dates ? 'Change dates' : 'Choose dates'} onPress={saving ? null : () => void alone(chooseDates)} />
              </Card>
            )}
            {drafts.map((d) => (
              <DraftCard key={d.id} draft={d} saving={saving} room={d.location.trim() === '' ? { state: 'none' } : (checked(d) ?? { state: 'checking' })}
                onEdit={() => void edit(d)} onFind={() => void find(d)} onRemove={() => remove(d)}
                onUse={(place) => replace(d.copyWith({ location: place.query }))} />
            ))}
          </ScrollView>
          <View style={[styles.save, { borderTopColor: colors.separator }]} onLayout={(e) => setSaveBar(e.nativeEvent.layout.height)}>
            <LabelLimit.Provider value={2}>
              <TextButton label="Cancel" onPress={saving ? null : () => void cancel()} />
              <FilledButton icon="check" label={'Save ' + amount} onPress={saving || invalid || !count ? null : () => void alone(save)} />
            </LabelLimit.Provider>
          </View>
        </View>
      </GlassSurface>
    </View>
  );
}

function DraftCard({ draft: d, saving, room, onEdit, onFind, onRemove, onUse }: {
  draft: ClassDraft;
  saving: boolean;
  room: RoomCheck;
  onEdit: () => void;
  onFind: () => void;
  onRemove: () => void;
  onUse: (place: Place) => void;
}) {
  const { colors: c } = useTheme();
  const beside = useWindowDimensions().fontScale <= 1.5;
  const { suggestion } = room;
  const lost = roomNeedsLook(room.state);
  const when = [d.daysLabel, d.timeLabel].filter(Boolean).join(' · ');
  const editButton = <TextButton label="Edit" onPress={saving ? null : onEdit} />;
  return (
    <Card style={(d.problem || d.flagged || lost) && edge(d.problem ? c.danger : withAlpha(c.warning, 0.5), 1.5)}>
      <View style={styles.row}>
        <View style={styles.fill}>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving} onPress={saving ? undefined : onEdit} style={({ pressed }) => [styles.class, saving && { backgroundColor: c.fillOff }, pressed && { backgroundColor: c.fillHover }]}>
            {({ pressed }) => (
              <>
                <Text style={type.headline} color={saving ? 'labelSecondary' : 'labelPrimary'}>{d.label || '(no course)'}</Text>
                {when !== '' && <Text style={type.subhead} color={secondLine(pressed)}>{wholeTimes(when)}</Text>}
                <Text style={type.subhead} color={secondLine(pressed)}>{d.location || 'No room'}</Text>
              </>
            )}
          </Pressable>
          <View style={styles.notes}>
            {d.problem ? <Note icon="warn" color="danger" text={d.problem} /> :
              d.flagged && d.reasons.map((reason) => <Note key={reason} icon="warn" color="warning" text={reason} />)}
            <RoomNote room={room} />
          </View>
        </View>
        <View style={styles.end}>
          <IconButton icon="close" color={c.labelSecondary} tooltip={'Remove ' + (d.label || 'this class')} onPress={saving ? null : onRemove} />
          {beside && editButton}
        </View>
      </View>
      {(lost || !beside) && (
        <View style={styles.actions}>
          {suggestion && <OutlinedButton icon="check" label={'Use ' + suggestion.label} onPress={saving ? null : () => onUse(suggestion)} />}
          {lost && <OutlinedButton icon="search" label="Find the room" onPress={saving ? null : onFind} />}
          {!beside && editButton}
        </View>
      )}
    </Card>
  );
}

const closeWidth = space.tapMin + 2 * touchInset;

const styles = StyleSheet.create({
  window: { flex: 1 },
  fill: { flex: 1 },
  sheet: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', marginBottom: sheetGap },
  inside: { flex: 1, overflow: 'hidden' },
  bar: { paddingTop: space.lg, paddingBottom: space.sm, paddingStart: space.sm, paddingEnd: space.sm + closeWidth },
  // Out of the row, so that the title stands where it would without it, in every text size.
  close: { position: 'absolute', top: space.xs, end: space.sm },
  list: { paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.xs },
  dates: { padding: space.sm, gap: space.xxs },
  start: { alignSelf: 'flex-start' },
  class: { paddingStart: space.sm, paddingTop: 10, paddingBottom: space.xxs, gap: 2 },
  row: { flexDirection: 'row' },
  end: { alignItems: 'flex-end', justifyContent: 'space-between' },
  notes: { paddingStart: space.sm, paddingBottom: 10, gap: space.xxs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.sm, paddingBottom: space.sm },
  save: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth },
});
