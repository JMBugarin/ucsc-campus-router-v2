import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { TwoUp } from '@/components/controls';
import { Dropdown, FilterChip, ListTile, OutlinedField } from '@/components/fields';
import { Icon } from '@/components/icon';
import { BottomSheet, useOverlay } from '@/components/overlay';
import { hhmm, isoOf, localDateOf, usePickers } from '@/components/pickers';
import { LinearProgress } from '@/components/progress';
import { Text } from '@/components/text';
import { isRoom, type Place } from '@/features/search/place';
import { usePlaceSearch } from '@/features/search/use-place-search';
import { clockFromHhmm, dayCodes } from '@/lib/format';
import { useTheme } from '@/theme/use-theme';

import type { ClassDraft } from './class-draft';

type Close<T> = (value?: T) => void;
export type Edit = { kind: 'remove' } | { kind: 'save'; draft: ClassDraft };

export function RoomFinder({ initial, close }: { initial: string; close: Close<Place> }) {
  const { colors } = useTheme();
  const { text, setText, results, retry } = usePlaceSearch(initial);
  return (
    <BottomSheet onDismiss={() => close()} maxHeightRatio={0.7}>
      <View style={styles.content}>
        <Text accessibilityRole="header" variant="titleMedium">Find the room</Text>
        <OutlinedField label="Building and room" placeholder="Kresge 3201" value={text} onChangeText={setText} autoFocus />
        <ScrollView keyboardShouldPersistTaps="handled">
          {results.kind === 'empty' && <Text>Type a building and a room number.</Text>}
          {results.kind === 'loading' && <LinearProgress />}
          {results.kind === 'error' && <>
            <Text>The search failed. Try again.</Text>
            <TextButton label="Try again" onPress={retry} />
          </>}
          {results.kind === 'ready' && (results.places.length === 0
            ? <Text>No match. Try the building name and room, like &quot;Kresge 3201&quot;.</Text>
            : results.places.map((p) => (
              <ListTile key={p.query} title={p.label} onPress={() => close(p)}
                leading={<Icon name={isRoom(p) ? 'meeting_room_outlined' : 'apartment_outlined'} color={colors.labelSecondary} />}
                subtitle={p.roomKnown === false ? "Not on the building's room list" : undefined} />
            )))}
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

export function ClassEditor({ initial, close }: { initial: ClassDraft; close: Close<Edit> }) {
  const { open } = useOverlay();
  const { pickDate, pickTime } = usePickers();
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const update = (changes: Parameters<ClassDraft['copyWith']>[0]) => setDraft((d) => d.copyWith(changes));
  const types = [...new Set(['Not shown', 'Lecture', 'Discussion', 'Laboratory', 'Seminar', 'Studio', draft.component])].filter(Boolean);
  const find = async () => {
    const place = await open<Place>((done) => <RoomFinder initial={draft.location} close={done} />);
    if (place) update({ location: place.query });
  };
  const date = async (key: 'startDate' | 'endDate') => {
    const picked = await pickDate({ initial: localDateOf(draft[key] ?? '') ?? new Date(), first: new Date(2020, 0, 1), last: new Date(2100, 0, 1) });
    if (picked) update({ [key]: isoOf(picked) });
  };
  const time = async (key: 'start' | 'end') => {
    const [hour = 9, minute = 0] = (draft[key] ?? '09:00').split(':').map(Number);
    const picked = await pickTime({ hour, minute });
    if (picked) update({ [key]: hhmm(picked) });
  };
  const done = () => {
    const edited = draft.copyWith({ course: draft.course.trim(), location: draft.location.trim(), edited: true });
    if (edited.problem) setProblem(edited.problem);
    else close({ kind: 'save', draft: edited });
  };
  return (
    <BottomSheet onDismiss={() => close()} maxHeightRatio={0.94}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" variant="titleMedium">Edit class</Text>
        <OutlinedField label="Course" placeholder="CSE 130" autoCapitalize="characters" value={draft.course} onChangeText={(course) => update({ course })} />
        <Dropdown label="Type" value={draft.component || 'Not shown'} options={types} onChange={(v) => update({ component: v === 'Not shown' ? '' : v })} />
        <View style={styles.row}>
          <View style={styles.grow}><OutlinedField label="Room" placeholder="Thim Lecture 003" value={draft.location} onChangeText={(location) => update({ location })} /></View>
          <IconButton icon="search" tooltip="Find the room" onPress={() => void find()} />
        </View>
        <View style={styles.chips}>
          {dayCodes.map((label, day) => {
            const selected = draft.days.includes(day);
            return <FilterChip key={label} label={label} selected={selected} onPress={() =>
              update({ days: selected ? draft.days.filter((d) => d !== day) : [...draft.days, day].sort((a, b) => a - b) })} />;
          })}
        </View>
        <TwoUp first={<OutlinedButton label={draft.start ? clockFromHhmm(draft.start) : 'Starts'} onPress={() => void time('start')} />}
          second={<OutlinedButton label={draft.end ? clockFromHhmm(draft.end) : 'Ends'} onPress={() => void time('end')} />} />
        <TwoUp first={<OutlinedButton label={draft.startDate ?? 'From'} onPress={() => void date('startDate')} />}
          second={<OutlinedButton label={draft.endDate ?? 'Until'} onPress={() => void date('endDate')} />} />
        {problem && <Text color="statusLateFill" accessibilityLiveRegion="polite">{problem}</Text>}
        <TwoUp first={<TextButton icon="delete_outline" label="Remove class" onPress={() => close({ kind: 'remove' })} />}
          second={<FilledButton label="Done" onPress={done} />} />
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 16, gap: 8, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
});
