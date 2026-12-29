import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices } from '@/app-services';
import { TextButton } from '@/components/buttons';
import { OutlinedField } from '@/components/fields';
import { Icon, type IconName } from '@/components/icon';
import { FieldRoom, isShort, isTight, useKeyboardHeight } from '@/components/keyboard';
import { BottomSheet, lowHandle, SheetScrollView } from '@/components/overlay';
import { LinearProgress } from '@/components/progress';
import { ListRow } from '@/components/rows';
import { Text } from '@/components/text';
import { isRoom, placeFor, type Place } from '@/features/search/place';
import { usePlaceSearch } from '@/features/search/use-place-search';
import type { ColorToken } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import type { RoomState } from './class-draft';

export type RoomCheck = {
  state: RoomState;
  /** What the map calls a room it found. */
  label?: string;
  /** The search's best match for a room the map doesn't know. */
  suggestion?: Place;
};
export type CheckRoom = (location: string) => Promise<RoomCheck>;

/** Looks each room up once. */
export function useRoomCheck(): CheckRoom {
  const { search, campus } = useServices();
  const asked = useRef(new Map<string, Promise<RoomCheck>>());
  return useCallback(
    (location) => {
      const check = async (): Promise<RoomCheck> => {
        let state: RoomState;
        try {
          const { kind, roomKnown } = await search.resolve(location);
          if (kind === 'online' || kind === 'tba') return { state: 'none' };
          if (kind === 'building' && roomKnown !== false) return { state: 'found', label: placeFor(campus(), location)?.label };
          state = kind === 'building' ? 'unlisted' : 'notFound';
        } catch {
          return { state: 'unchecked' };
        }
        try {
          return { state, suggestion: (await search.search(location)).find((p) => isRoom(p) && p.roomKnown !== false) };
        } catch {
          return { state };
        }
      };
      const answer = asked.current.get(location) ?? check();
      asked.current.set(location, answer);
      return answer;
    },
    [campus, search],
  );
}

/** What is known of each of [locations]. A room that is still being looked up is missing. */
export function useRooms(check: CheckRoom, locations: readonly string[]): ReadonlyMap<string, RoomCheck> {
  const [rooms, setRooms] = useState(new Map<string, RoomCheck>());
  const wanted = [...new Set(locations)].filter((l) => l !== '' && !rooms.has(l)).join('\n');
  useEffect(() => {
    let active = true;
    for (const location of wanted === '' ? [] : wanted.split('\n'))
      void check(location).then((room) => active && setRooms((all) => new Map(all).set(location, room)));
    return () => {
      active = false;
    };
  }, [check, wanted]);
  return rooms;
}

const roomNotes: Partial<Record<RoomState, { icon: IconName; color: ColorToken; text: string }>> = {
  checking: { icon: 'wait', color: 'labelSecondary', text: 'Checking the room…' },
  unlisted: { icon: 'pinOff', color: 'warning', text: "This building doesn't list that room. Check the number." },
  notFound: { icon: 'pinOff', color: 'warning', text: "Not a campus room the map knows." },
};

/** A line with an icon under a class. */
export function Note({ icon, color, text }: { icon: IconName; color: ColorToken; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.note}>
      <Icon name={icon} size={18} color={colors[color]} />
      <Text style={[type.subhead, styles.grow]} color={color === 'labelSecondary' || color === 'success' ? 'labelSecondary' : 'labelPrimary'}>{text}</Text>
    </View>
  );
}

/** What the map makes of a room, or nothing when there is nothing to say. */
export function RoomNote({ room }: { room: RoomCheck }) {
  if (room.state === 'found') return room.label === undefined ? null : <Note icon="check" color="success" text={`On the map: ${room.label}`} />;
  const note = roomNotes[room.state];
  return note === undefined ? null : <Note {...note} />;
}

export function RoomFinder({ initial, close }: { initial: string; close: (place?: Place) => void }) {
  const { height } = useWindowDimensions();
  // A keyboard in landscape leaves room for the results only without the title.
  const [top, keyboard] = [useSafeAreaInsets().top, useKeyboardHeight()];
  const tight = isTight(height - top, keyboard);
  const { text, setText, results, retry } = usePlaceSearch(initial);
  return (
    <BottomSheet onDismiss={() => close()}>
      <View style={[styles.finder, !isShort(height) && { maxHeight: 0.7 * height + space.md }, tight && styles.tight]}>
        {tight ? null : <Text accessibilityRole="header" variant="titleLarge">Find the room</Text>}
        <FieldRoom.Provider value={tight ? height - top - keyboard - lowHandle : Infinity}>
          <OutlinedField label={tight ? undefined : 'Building and room'} placeholder="Kresge 3201" value={text} onChangeText={setText} autoFocus
            inputProps={{ accessibilityLabel: 'Building and room' }} />
        </FieldRoom.Provider>
        <SheetScrollView>
          {results.kind === 'empty' && <Text style={styles.message}>Type a building and a room number.</Text>}
          {results.kind === 'loading' && <View style={styles.message}><LinearProgress /></View>}
          {results.kind === 'error' && <View style={styles.message}>
            <Text>The search failed. Try again.</Text>
            <TextButton label="Try again" style={styles.start} onPress={retry} />
          </View>}
          {results.kind === 'ready' && (results.places.length === 0
            ? <Text style={styles.message}>No match. Try the building name and room, like &quot;Kresge 3201&quot;.</Text>
            : results.places.map((p) => (
              <ListRow key={p.query} title={p.label} onPress={() => close(p)}
                icon={isRoom(p) ? 'door' : 'academic'} category={isRoom(p) ? 'room' : 'academic'} flagged={p.roomKnown === false}
                subtitle={p.roomKnown === false ? "Not on the building's room list" : undefined} />
            )))}
        </SheetScrollView>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  finder: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.xs, flexShrink: 1 },
  tight: { paddingBottom: 0, gap: 0 },
  message: { padding: space.xs },
  start: { alignSelf: 'flex-start' },
});
