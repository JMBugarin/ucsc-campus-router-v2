import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TextButton } from '@/components/buttons';
import { Dropdown } from '@/components/fields';
import type { IconName } from '@/components/icon';
import { Dialog } from '@/components/overlay';
import { ListRow } from '@/components/rows';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';

import { quarterAfter, type Quarter } from './quarter';

export type Way = 'picture' | 'paste' | 'calendar' | 'class' | 'event';
export type Addition = { way: Way; quarter: Quarter };

const ways: readonly { way: Way; icon: IconName; title: string; subtitle: string }[] = [
  { way: 'picture', icon: 'camera', title: 'Read a picture', subtitle: 'MyUCSC schedule screenshots work' },
  { way: 'paste', icon: 'paste', title: 'Paste from MyUCSC', subtitle: 'The text of your Class Schedule page' },
  { way: 'calendar', icon: 'calendar', title: 'Calendar file', subtitle: 'An .ics file' },
  { way: 'class', icon: 'academic', title: 'Add a class', subtitle: 'By hand' },
  { way: 'event', icon: 'plus', title: 'Add an event', subtitle: 'A club, work, or anything else' },
];

/** Asks what to add, and for which quarter unless [quarter] says it. */
export function AddSheet({ pictures, quarter, suggested, close }: {
  /** False where the phone can't read pictures. */
  pictures: boolean;
  quarter?: Quarter;
  suggested: Quarter;
  close: (choice?: Addition) => void;
}) {
  const [chosen, setChosen] = useState(quarter ?? suggested);
  const [options] = useState(() => {
    const all = [suggested];
    while (all.length < 4) all.push(quarterAfter(all.at(-1)!));
    return all;
  });
  return (
    <Dialog title={quarter === undefined ? 'Add schedule' : `Add to ${quarter.name}`} onDismiss={() => close()} actions={<TextButton label="Cancel" onPress={() => close()} />}>
      {quarter === undefined ? (
        <View style={styles.quarter}>
          <Dropdown label="Quarter" value={chosen.name} options={options.map(({ name }) => ({ value: name, label: name }))}
            onChange={(name) => setChosen(options.find((q) => q.name === name)!)} />
          <Text variant="bodySmall">If your classes have dates, those decide.</Text>
        </View>
      ) : null}
      {ways.filter(({ way }) => pictures || way !== 'picture').map(({ way, ...row }) => (
        <ListRow key={way} {...row} flush onPress={() => close({ way, quarter: chosen })} />
      ))}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  quarter: { gap: space.xxs, marginBottom: space.xs },
});
