import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { Banner } from '@/components/banner';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { TwoUp } from '@/components/controls';
import { ActionChip, Dropdown, OutlinedField } from '@/components/fields';
import { Dialog, useAlone, useOverlay } from '@/components/overlay';
import { hhmm, isoOf, localDateOf, usePickers } from '@/components/pickers';
import { SwitchRow } from '@/components/rows';
import { Text } from '@/components/text';
import type { Place } from '@/features/search/place';
import { dayLabel, dayOf, shortDayLabel } from '@/features/today/day-plan';
import { holidaysOf } from '@/lib/campus/terms';
import { clockFromHhmm } from '@/lib/format';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { examsOf, finalOf, replacementOf, type ClassTime } from '../finals';
import { Meeting } from '../meeting';
import type { ClassDraft, FormField, Issue } from './class-draft';
import { DayPicker, FormPart, PartLabel, PickField } from './form-fields';
import { RoomFinder, RoomNote, useRoomCheck, useRooms, type CheckRoom } from './rooms';

export type Edit = { kind: 'remove' } | { kind: 'save'; draft: ClassDraft };

const types = ['Not shown', 'Lecture', 'Discussion', 'Laboratory', 'Seminar', 'Studio', 'Tutorial'];

/** `Oct 12, 2026`. */
export const dateLabel = (iso: string) => `${shortDayLabel(dayOf(iso))}, ${dayOf(iso).year}`;

function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** The form for one class: a new one, a saved one, or one read from a picture. */
export function ClassEditor({ title, initial, saveLabel, removeLabel, saved = false, onceAllowed = false, others = [], check, close }: {
  title: string;
  initial: ClassDraft;
  saveLabel: string;
  /** Missing where there is nothing to remove yet. */
  removeLabel?: string;
  /** A class in the schedule, which can skip days. */
  saved?: boolean;
  /** Offers a one-time event. */
  onceAllowed?: boolean;
  /** The other classes: a course has one final. */
  others?: readonly ClassTime[];
  /** Shares the answers of the page behind. */
  check?: CheckRoom;
  close: (edit?: Edit) => void;
}) {
  const { clock, terms, academic } = useServices();
  const { open } = useOverlay();
  const alone = useAlone();
  const { pickDate, pickTime } = usePickers();
  const { width, fontScale } = useWindowDimensions();
  const [draft, setDraft] = useState(initial);
  const event = initial.isEvent;
  // The answer to the switch must not move the exam to another class while the form is open.
  const self = draft.copyWith({ noFinal: initial.noFinal });
  const holidays = holidaysOf(terms, academic);
  const final = draft.once ? undefined : examsOf<ClassTime>([self, ...others], academic, holidays).get(self);
  const slot = final === null ? finalOf(self, academic, holidays) : final;
  const replacement = slot && replacementOf(self, slot, others, academic);
  const [issue, setIssue] = useState<Issue | null>(null);
  useAnnouncement(issue?.text ?? null);
  const ownCheck = useRoomCheck();
  const location = useSettled(draft.location.trim());
  const room = useRooms(check ?? ownCheck, [location]).get(location);

  const update = (changes: Parameters<ClassDraft['copyWith']>[0]) => {
    setIssue(null);
    setDraft((d) => d.copyWith({ ...changes, edited: true }));
  };
  const part = (field: FormField) => ({ field, issue });
  const wrong = (field: FormField) => issue?.field === field;

  const find = async () => {
    const place = await alone(() => open<Place>((done) => <RoomFinder initial={draft.location} close={done} />));
    if (place) update({ location: place.query });
  };
  const date = async (key: 'startDate' | 'endDate') => {
    const picked = await alone(() => pickDate({ initial: localDateOf(draft[key] ?? '') ?? new Date(), first: new Date(2020, 0, 1), last: new Date(2100, 0, 1) }));
    if (picked) update({ [key]: isoOf(picked) });
  };
  const time = async (key: 'start' | 'end') => {
    const [hour = 9, minute = 0] = (draft[key] ?? '09:00').split(':').map(Number);
    const picked = await alone(() => pickTime({ hour, minute }));
    if (picked) update({ [key]: hhmm(picked) });
  };
  const skip = async () => {
    // An iPhone gives the keyboard back after the picker, and the form then leaves the message.
    Keyboard.dismiss();
    const today = isoDate(pacificTime(clock()));
    const first = localDateOf(draft.startDate ?? '') ?? new Date(2020, 0, 1);
    const last = localDateOf(draft.endDate ?? '') ?? new Date(2100, 0, 1);
    const now = localDateOf(today)!;
    const picked = await alone(() => pickDate({ title: 'Day to skip', initial: now < first ? first : now > last ? last : now, first, last: last < first ? first : last }));
    if (!picked) return;
    const iso = isoOf(picked);
    if (!draft.days.includes(dayOf(iso).weekday - 1) || (!event && holidays.has(iso))) {
      setIssue({ field: 'skipDates', text: `${event ? 'This event isn\'t' : 'This class doesn\'t meet'} on ${dayLabel(dayOf(iso))}.` });
      return;
    }
    const skipDates = [...new Set([...draft.skipDates.filter((d) => d >= today), iso])].sort();
    if (skipDates.length > Meeting.maxSkipDates) setIssue({ field: 'skipDates', text: "Can't skip another day: too many days are already skipped." });
    else update({ skipDates });
  };
  const done = () => {
    const edited = draft.copyWith({ course: draft.course.trim(), location: draft.location.trim(), edited: true });
    const found = edited.issue;
    if (found === null) return close({ kind: 'save', draft: edited });
    Keyboard.dismiss();
    setIssue(found.field === 'days' && onceAllowed && !event ? { ...found, text: 'Pick the days it meets, or turn on "Meets only once".' } : found);
  };

  const course = (
    <FormPart {...part('course')}>
      <OutlinedField label={event ? 'Name' : 'Course'} placeholder={event ? 'Chess club' : 'CSE 130'} autoCapitalize={event ? 'sentences' : 'characters'} value={draft.course} invalid={wrong('course')}
        onChangeText={(text) => update({ course: text })} inputProps={{ maxLength: 40 }} />
    </FormPart>
  );
  const kind = (
    <FormPart {...part('component')}>
      <Dropdown label="Type" value={draft.component || 'Not shown'} onChange={(v) => update({ component: v === 'Not shown' ? '' : v })}
        options={[...new Set([...types, draft.component])].filter(Boolean).map((t) => ({ value: t, label: t }))} />
    </FormPart>
  );
  return (
    <Dialog
      title={title}
      onDismiss={() => close()}
      actions={
        <>
          {removeLabel !== undefined && <TextButton icon="trash" label={removeLabel} style={styles.remove} onPress={() => close({ kind: 'remove' })} />}
          <TextButton label="Cancel" onPress={() => close()} />
          <FilledButton label={saveLabel} onPress={done} />
        </>
      }>
      {draft.flagged && <Banner tone="warning"><Text style={type.subhead}>{`Check this one: ${draft.reasons.join(' ')}`}</Text></Banner>}
      {event ? course : width >= 360 * fontScale ? <TwoUp first={course} second={kind} /> : <>{course}{kind}</>}
      {!event && <FormPart {...part('title')}>
        <OutlinedField label="Title (optional)" placeholder="Principles of Computer System Design" autoCapitalize="words" value={draft.title} invalid={wrong('title')}
          onChangeText={(text) => update({ title: text })} inputProps={{ maxLength: 80 }} />
      </FormPart>}
      {event ? (
        <SwitchRow title="Repeats every week" value={!draft.once} onValueChange={(weekly) => update({ once: !weekly, days: weekly && draft.days.length === 0 && draft.startDate ? [dayOf(draft.startDate).weekday - 1] : draft.days })} />
      ) : onceAllowed ? (
        <SwitchRow title="Meets only once" value={draft.once} onValueChange={(once) => update({ once })} />
      ) : null}
      {!draft.once && (
        <FormPart {...part('days')}>
          <View style={styles.group}>
            <PartLabel>Days</PartLabel>
            <DayPicker days={draft.days} invalid={wrong('days')} onChange={(days) => update({ days })} />
          </View>
        </FormPart>
      )}
      <FormPart {...part('times')}>
        <TwoUp
          first={<PickField label="Starts" icon="clock" value={draft.start && clockFromHhmm(draft.start)} invalid={wrong('times')} onPress={() => void time('start')} />}
          second={<PickField label="Ends" icon="clock" value={draft.end && clockFromHhmm(draft.end)} invalid={wrong('times')} onPress={() => void time('end')} />} />
      </FormPart>
      <FormPart {...part('location')}>
        <OutlinedField label={event ? 'Place' : 'Room'} placeholder={event ? 'McHenry Library' : 'Thim Lecture 003'} value={draft.location} invalid={wrong('location')}
          onChangeText={(text) => update({ location: text })} inputProps={{ maxLength: 80 }} />
      </FormPart>
      <View style={styles.room}>
        <View style={styles.roomNote}>
          {location === '' ? <Text style={type.subhead} color="labelSecondary">{event ? 'No place yet.' : 'No room yet.'}</Text> : <RoomNote room={room ?? { state: 'checking' }} />}
        </View>
        <OutlinedButton icon="search" label={event ? 'Find a place' : 'Find the room'} onPress={() => void find()} />
      </View>
      <FormPart {...part('dates')}>
        <TwoUp
          first={<PickField label={draft.once ? 'Date' : 'First day'} icon="calendar" value={draft.startDate && dateLabel(draft.startDate)} invalid={wrong('dates')} onPress={() => void date('startDate')} />}
          second={draft.once ? undefined : <PickField label="Last day" icon="calendar" value={draft.endDate && dateLabel(draft.endDate)} invalid={wrong('dates')} onPress={() => void date('endDate')} />} />
      </FormPart>
      {replacement?.startDate ? (
        <Text style={type.subhead}>{`Final exam, ${dayLabel(dayOf(replacement.startDate))}, ${replacement.timeLabel}`}</Text>
      ) : final === null ? (
        <Text style={type.subhead} color="labelSecondary">This course has lectures at different times, so the app can’t tell when its final is. Check your syllabus and add it as an event.</Text>
      ) : final !== undefined && (
        <SwitchRow title="Final exam" value={!draft.noFinal} onValueChange={(on) => update({ noFinal: !on })}
          subtitle={`${dayLabel(dayOf(final.date))}, ${clockFromHhmm(final.start)}–${clockFromHhmm(final.end)}, usually in the same room. Check your syllabus. If it differs, turn this off and add an event.`} />
      )}
      {saved && (!draft.once || draft.skipped.length > 0) && (
        <FormPart {...part('skipDates')}>
          <View style={styles.group}>
            <PartLabel>Skipped days</PartLabel>
            <View style={styles.skips}>
              {draft.skipped.map((iso) => (
                <View key={iso}>
                  <ActionChip icon="close" label={dayLabel(dayOf(iso))} accessibilityLabel={`Meet on ${dayLabel(dayOf(iso))} after all`}
                    onPress={() => update({ skipDates: draft.skipDates.filter((d) => d !== iso) })} />
                </View>
              ))}
              {!draft.once && <OutlinedButton icon="plus" label="Skip a day" onPress={() => void skip()} />}
            </View>
          </View>
        </FormPart>
      )}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  group: { paddingTop: space.xs, gap: space.xxs },
  room: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.xs, paddingTop: space.xxs },
  roomNote: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 140 },
  skips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  remove: { marginEnd: 'auto' },
});
