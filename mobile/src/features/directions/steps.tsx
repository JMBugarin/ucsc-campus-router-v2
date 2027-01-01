import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TextButton } from '@/components/buttons';
import { Icon, type IconName } from '@/components/icon';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { timeText } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

import type { Route, Step } from '../../../../web/src/routing/itinerary';
import type { Mode } from './planner';

export const modeIcons: Record<Mode, IconName> = { drive: 'car', walk: 'walk', bus: 'transit', bike: 'bike' };

export const stepIcon = (step: Step, mode: Mode): IconName => (step.color && !step.text.startsWith('Walk your bike') ? modeIcons[mode] : 'walk');

/** What to do, and under it how far or when. */
export function stepText(step: Step): { title: string; more: string } {
  const [title = '', ...more] = step.text.split(' · ');
  return { title, more: [step.departs && timeText(step.departs), ...more].filter(Boolean).join(' · ') };
}

/** Every part of a trip, behind a button. [now] is the one that the student is at. */
export function AllSteps({ route, mode, now }: { route: Route; mode: Mode; now?: number }) {
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(false);
  return <>
    <TextButton label={open ? 'Hide steps' : 'All steps'} icon={open ? 'down' : 'chevron'} onPress={() => setOpen(!open)} style={styles.toggle} />
    {open && (
      <Card style={styles.steps}>
        {route.steps.map((step, i) => {
          const { title, more } = stepText(step);
          return (
            <View key={i} accessible style={[styles.step, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.separator }]}>
              <Icon name={stepIcon(step, mode)} size={18} color={i === now ? c.accentLine : c.labelSecondary} />
              <View style={styles.grow}>
                <Text variant={i === now ? 'labelLarge' : undefined}>{title}</Text>
                {more !== '' && <Text variant="labelMedium" color="labelSecondary">{more}</Text>}
              </View>
            </View>
          );
        })}
      </Card>
    )}
  </>;
}

const styles = StyleSheet.create({
  toggle: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  steps: { paddingVertical: 0, paddingHorizontal: space.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  grow: { flex: 1 },
});
