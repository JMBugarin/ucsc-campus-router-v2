import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { FilledButton, TextButton } from '@/components/buttons';
import { ActionChip, OutlinedField } from '@/components/fields';
import { tabBarPlacement, useFloatingBarInset } from '@/components/floating-bar';
import { Dialog, useOverlay } from '@/components/overlay';
import { useSnackbar } from '@/components/snackbar';
import { Text } from '@/components/text';
import type { FeedbackResult } from '@/lib/transit/transit-client';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const longestNote = 280;

const failureText: Record<Exclude<FeedbackResult, 'ok'>, string> = {
  rejected: "That couldn't be sent. Check the note and try again.",
  busy: 'Lots of feedback right now. Try again in a minute.',
  failed: "Couldn't reach the server. Try again when you're online.",
};

type NoteKind = 'unclear' | 'tip' | 'missing';

const notes: Record<NoteKind, { title: string; label: string; placeholder: string; optional: boolean; thanks: string }> = {
  unclear: {
    title: 'Pin or route was off',
    label: 'What was off? (optional)',
    placeholder: 'The door on the map is locked',
    optional: true,
    thanks: 'Thanks. This room goes on the list to walk.',
  },
  tip: {
    title: 'Add a tip',
    label: 'How to find the room',
    placeholder: 'The door is behind the vending machines',
    optional: false,
    thanks: 'Thanks. Your tip will be checked before it shows up.',
  },
  missing: {
    title: 'Which room is missing?',
    label: 'The room, or the class and building',
    placeholder: 'Crown 207',
    optional: false,
    thanks: "Thanks. We'll look for that room.",
  },
};

/** Opens the note, sends it and says thanks. The note stays open with its text until it was sent or cancelled. */
function useNote(): (place: string, kind: NoteKind, initial?: string) => Promise<void> {
  const overlay = useOverlay();
  const snackbar = useSnackbar();
  // The keyboard is gone by the time the note was sent, so the thanks goes where the bar rests without it.
  const { inset } = tabBarPlacement(useSafeAreaInsets().bottom);
  return async (place, kind, initial = '') => {
    Keyboard.dismiss();
    const sent = await overlay.open<true>((close) => <NoteDialog place={place} kind={kind} initial={initial} close={close} />);
    if (sent) snackbar.show({ message: notes[kind].thanks, inset });
  };
}

function NoteDialog({ place, kind, initial, close }: { place: string; kind: NoteKind; initial: string; close: (sent?: true) => void }) {
  const { transit } = useServices();
  const { colors: c } = useTheme();
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useAnnouncement(problem);
  const note = notes[kind];
  const message = text.trim();

  const send = async () => {
    if (transit === null) return;
    setSending(true);
    setProblem(null);
    const result = await transit.sendFeedback(message === '' ? { place, kind } : { place, kind, message });
    if (result === 'ok') {
      close(true);
      return;
    }
    setSending(false);
    setProblem(failureText[result]);
  };
  const cancel = () => {
    if (!sending) close();
  };
  return (
    <Dialog
      title={note.title}
      onDismiss={cancel}
      actions={
        <>
          <TextButton label="Cancel" onPress={sending ? null : cancel} />
          <FilledButton label={sending ? 'Sending' : 'Send'} onPress={sending || (message === '' && !note.optional) ? null : () => void send()} />
        </>
      }>
      <OutlinedField
        label={note.label}
        placeholder={note.placeholder}
        value={text}
        // An Android keyboard can still write into a field that is not editable.
        onChangeText={(next) => {
          if (!sending) setText(next);
        }}
        autoCapitalize="sentences"
        multiline
        minLines={2}
        maxLines={5}
        autoFocus
        inputProps={{ maxLength: longestNote, editable: !sending }}
      />
      <Text style={[type.footnote, styles.gap]} color="labelSecondary">
        Anonymous: only the room and your note are sent. Leave out names and contact details. Tips are checked on foot before they show
        up.
      </Text>
      {problem !== null ? (
        <Text accessibilityLiveRegion="polite" style={[styles.gap, { color: c.statusLateFill }]}>
          {problem}
        </Text>
      ) : null}
    </Dialog>
  );
}

/** Asks whether the pin and the directions worked, as the web map does. [room] is the web map's id for it. */
export function RoomFeedback({ room }: { room: string }) {
  const { transit, easyRooms } = useServices();
  const snackbar = useSnackbar();
  const inset = useFloatingBarInset();
  const openNote = useNote();
  const votes = useStore(easyRooms);
  const easy = votes.marked.includes(room);
  const sending = votes.sending.includes(room);
  if (transit === null) return null;

  const markEasy = async () => {
    const result = await easyRooms.vote(room, () => transit.sendFeedback({ place: room, kind: 'easy' }));
    if (result !== null) snackbar.show({ message: result === 'ok' ? 'Thanks. Marked easy to find.' : failureText[result], inset });
  };
  return (
    <View style={styles.feedback}>
      <Text style={[type.subhead, styles.strong]}>Did this get you there?</Text>
      <View style={styles.chips}>
        {easy || sending ? null : <ActionChip icon="check" label="Easy to find" onPress={() => void markEasy()} />}
        <ActionChip icon="warning_amber_rounded" label="Pin or route was off" onPress={() => void openNote(room, 'unclear')} />
        <ActionChip icon="add" label="Add a tip" onPress={() => void openNote(room, 'tip')} />
      </View>
      <Text style={type.footnote} color="labelSecondary">
        {easy ? 'You marked this room easy to find.' : sending ? 'Sending…' : 'Sent without your name, schedule or location.'}
      </Text>
    </View>
  );
}

/** Under search results without the room: asks which one is missing, starting from what was typed. */
export function MissingRoom({ query }: { query: string }) {
  const { transit } = useServices();
  const openNote = useNote();
  if (transit === null) return null;
  return <TextButton label="Can't find your room? Tell us which one" onPress={() => void openNote('campus', 'missing', query)} style={styles.missing} />;
}

const styles = StyleSheet.create({
  feedback: { marginTop: space.md, gap: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  strong: { fontWeight: '600' },
  gap: { marginTop: space.sm },
  missing: { alignSelf: 'flex-start', marginHorizontal: space.xs, paddingVertical: space.xs },
});
