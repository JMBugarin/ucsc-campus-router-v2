import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import { driveDistance } from '../../../../web/src/routing/distances';
import type { TurnKind } from '../../../../web/src/routing/drive-types';
import type { DrivingState } from './driving';

const icons: Record<TurnKind, IconName> = {
  start: 'straight',
  left: 'left',
  right: 'right',
  'slight-left': 'slightLeft',
  'slight-right': 'slightRight',
  'sharp-left': 'left',
  'sharp-right': 'right',
  'u-turn': 'uTurn',
  'keep-left': 'slightLeft',
  'keep-right': 'slightRight',
  exit: 'slightRight',
  ramp: 'slightRight',
  roundabout: 'roundabout',
  arrive: 'parking',
};

/** Whether the next turn is on the map. A full or side panel and large text have it in the panel. */
export function useFloatingBanner() {
  const { detent, layout } = usePanel();
  return useWindowDimensions().fontScale <= 1.5 && detent !== 'full' && !layout.side;
}

/** The next turn, large enough to read at a glance. */
export function TurnBanner({ drive: { next, toNext, busy, lost } }: { drive: DrivingState }) {
  const { colors: c } = useTheme();
  const status = lost ? 'Looking for your location…' : busy ? 'Finding a new route…' : null;
  return (
    <View accessible accessibilityLabel={status ?? `In ${driveDistance(toNext)}, ${next.text}`} style={styles.row}>
      <Icon name={status ? 'locate' : icons[next.turn]} size={44} color={c.labelPrimary} />
      <View style={styles.grow}>
        {status === null && <Text style={styles.distance}>{driveDistance(toNext)}</Text>}
        <Text variant="titleLarge">{status ?? next.text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
  distance: { fontSize: 32, lineHeight: 38, fontWeight: '700' },
});
