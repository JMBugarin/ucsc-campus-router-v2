import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform } from 'react-native';

import { FilledButton, TextButton } from '@/components/buttons';
import { Dialog, useOverlay } from '@/components/overlay';

export type TimeOfDay = { hour: number; minute: number };

/** The phone's own date and time pickers, in place of Flutter's Material ones. Each resolves null when cancelled. */
export function usePickers() {
  const { open } = useOverlay();

  const pickDate = async ({ initial, first, last }: { initial: Date; first: Date; last: Date }): Promise<Date | null> => {
    if (Platform.OS === 'android') {
      return new Promise((resolve) =>
        DateTimePickerAndroid.open({
          value: initial,
          mode: 'date',
          minimumDate: first,
          maximumDate: last,
          onChange: (event, date) => resolve(event.type === 'set' && date !== undefined ? date : null),
        }),
      );
    }
    const picked = await open<Date>((close) => (
      <PickerDialog title="Select date" mode="date" initial={initial} first={first} last={last} close={close} />
    ));
    return picked ?? null;
  };

  const pickTime = async (initial: TimeOfDay): Promise<TimeOfDay | null> => {
    const start = new Date(2000, 0, 1, initial.hour, initial.minute);
    const read = (d: Date): TimeOfDay => ({ hour: d.getHours(), minute: d.getMinutes() });
    if (Platform.OS === 'android') {
      return new Promise((resolve) =>
        DateTimePickerAndroid.open({
          value: start,
          mode: 'time',
          onChange: (event, date) => resolve(event.type === 'set' && date !== undefined ? read(date) : null),
        }),
      );
    }
    const picked = await open<Date>((close) => <PickerDialog title="Select time" mode="time" initial={start} close={close} />);
    return picked === undefined ? null : read(picked);
  };

  return { pickDate, pickTime };
}

function PickerDialog({
  title,
  mode,
  initial,
  first,
  last,
  close,
}: {
  title: string;
  mode: 'date' | 'time';
  initial: Date;
  first?: Date;
  last?: Date;
  close: (value?: Date) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Dialog
      title={title}
      onDismiss={() => close()}
      actions={
        <>
          <TextButton label="Cancel" onPress={() => close()} />
          <FilledButton label="OK" onPress={() => close(value)} />
        </>
      }>
      <DateTimePicker
        value={value}
        mode={mode}
        display={mode === 'date' ? 'inline' : 'spinner'}
        minimumDate={first}
        maximumDate={last}
        onChange={(_, date) => date !== undefined && setValue(date)}
      />
    </Dialog>
  );
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
export const hhmm = (t: TimeOfDay) => `${pad(t.hour)}:${pad(t.minute)}`;
export const isoOf = (d: Date) => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** `DateTime.tryParse` of a plain `yyyy-mm-dd`, as a local date, or null. */
export function localDateOf(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}
