import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { placeHours } from '../../../../web/src/data/placeHours';

import { campusHours } from './refresh-hours';

export function usePlaceHours() {
  const now = new Date(useStore(useServices().now));
  useStore(campusHours);
  return (id: string) => placeHours(id, now);
}

export function HoursCard({ id }: { id: string }) {
  const { openUrl } = useServices();
  const [expanded, setExpanded] = useState(false);
  const h = usePlaceHours()(id);
  if (!h) return null;
  const openSource = () => void openUrl(h.source).catch(() => false);
  return (
    <View>
      {h.state === 'check' ? (
        <Pressable accessibilityRole="link" accessibilityHint="Opens the page with the hours" onPress={openSource} style={{ minHeight: space.tapMin, justifyContent: 'center' }}>
          <Text style={[type.headline, { textDecorationLine: 'underline' }]}>{h.text}</Text>
        </Pressable>
      ) : (
        <Text style={type.headline} color={h.state === 'open' ? 'success' : h.state === 'soon' ? 'warning' : 'labelPrimary'}>{h.text}</Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
          style={{ flexGrow: 1, maxWidth: '100%', minHeight: space.tapMin, justifyContent: 'center' }}>
          <Text>Today · {h.today}</Text>
          <Text variant="bodySmall">{expanded ? 'Hide week' : 'Show week'}</Text>
        </Pressable>
        {h.menu ? <OutlinedButton label="Menu" onPress={() => void openUrl(h.menu!).catch(() => false)} /> : null}
      </View>
      {expanded ? h.week.map(row => <Text key={row.day}>{row.day} · {row.hours}</Text>) : null}
      <Pressable accessibilityRole="link" onPress={openSource} style={{ minHeight: space.tapMin, justifyContent: 'center' }}>
        <Text variant="bodySmall" style={{ textDecorationLine: 'underline' }}>{h.credit}</Text>
      </Pressable>
    </View>
  );
}
