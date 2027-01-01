import { Pressable, StyleSheet, Text as NativeText, View, useWindowDimensions } from 'react-native';

import { Icon } from '@/components/icon';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { timeText } from '@/lib/time/pacific';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import type { Route } from '../../../../web/src/routing/itinerary';
import type { Mode } from './planner';
import { modeIcons } from './steps';

/** The green of GO. White on it is 3:1, enough for a label of this size. */
const goGreen = { face: '#1A9642', pressed: '#14773A' };

const ways: readonly { mode: Mode; label: string }[] = [
  { mode: 'drive', label: 'Drive' },
  { mode: 'walk', label: 'Walk' },
  { mode: 'bus', label: 'Bus' },
  { mode: 'bike', label: 'Bike' },
];

/** The ways to go, as icons in one bar. */
export function ModeBar({ mode, can, onChoose }: { mode: Mode; can: (mode: Mode) => boolean; onChoose: (mode: Mode) => void }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: c.fill }]}>
      {ways.map((way) => {
        const selected = way.mode === mode;
        const enabled = can(way.mode);
        return (
          <Pressable key={way.mode} accessibilityRole="button" accessibilityLabel={way.label} accessibilityState={{ selected, disabled: !enabled }}
            disabled={!enabled} onPress={() => onChoose(way.mode)}
            style={({ pressed }) => [styles.way, selected ? [{ backgroundColor: c.thumb }, edge(c.accentLine)] : pressed && { backgroundColor: c.fillPress }]}>
            <Icon name={modeIcons[way.mode]} size={24} color={enabled ? c.labelPrimary : c.labelTertiary} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function minutesText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}

/** When somebody who leaves [now] is there. A bus does not wait, so its times stay. */
export const timesAt = (route: Route, mode: Mode, now: number) => {
  const late = mode === 'bus' ? 0 : Math.max(0, now - route.leave);
  return { leave: route.leave + late, arrive: route.arrive + late };
};

/** One way to go: how long, when, [lines] about it, and GO. A tap beside GO shows it on the map. */
export function RouteCard({ route, mode, now, facts = [], lines, selected, onSelect, onGo, goLabel = 'Go' }: {
  route: Route;
  mode: Mode;
  now: number;
  /** After the arrival, such as the distance. */
  facts?: readonly string[];
  lines: readonly string[];
  /** Whether it is the chosen one of a few. */
  selected?: boolean;
  onSelect?: () => void;
  onGo?: () => void;
  goLabel?: string;
}) {
  const { colors: c } = useTheme();
  const large = useWindowDimensions().fontScale > 1.5;
  const { leave, arrive } = timesAt(route, mode, now);
  const when = [mode === 'bus' && `Leave ${timeText(leave)}`, `${timeText(arrive)} ETA`, ...facts].filter(Boolean).join(' · ');
  return (
    <Card style={[styles.card, selected && edge(c.accentLine, 1.5)]}>
      {/* On an iPhone a row keeps its widths in a new text size, so a new one takes its place. */}
      <View key={String(large)} style={large ? styles.column : styles.row}>
        <Pressable accessible accessibilityRole={onSelect ? 'button' : undefined} accessibilityState={{ selected }} accessibilityLiveRegion="polite" disabled={!onSelect} onPress={onSelect} style={!large && styles.grow}>
          <Text style={styles.minutes}>{minutesText(route.arrive - route.leave)}</Text>
          <Text variant="labelLarge">{when}</Text>
          {lines.map((line) => <Text key={line} variant="bodySmall">{line}</Text>)}
        </Pressable>
        {onGo && (
          <Pressable accessibilityRole="button" accessibilityLabel={goLabel} onPress={onGo}
            style={({ pressed }) => [styles.go, { backgroundColor: pressed ? goGreen.pressed : goGreen.face }]}>
            <NativeText maxFontSizeMultiplier={1.6} style={styles.goText}>GO</NativeText>
          </Pressable>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderRadius: radii.pill, padding: 3, marginBottom: space.xs },
  way: { flex: 1, minHeight: space.tapMin, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  card: { paddingHorizontal: space.sm, paddingVertical: space.xs, marginBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  column: { gap: space.xs },
  grow: { flex: 1 },
  minutes: { ...type.title2, fontSize: 26, lineHeight: 32 },
  go: { minWidth: 64, minHeight: 56, paddingHorizontal: space.sm, borderRadius: radii.card, alignItems: 'center', justifyContent: 'center' },
  goText: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: '#FFFFFF' },
});
