import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { OutlinedButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { placeHours } from '../../../../web/src/data/placeHours';

export function usePlaceHours() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  return (id: string) => placeHours(id, now);
}

export function HoursCard({ id }: { id: string }) {
  const [expanded, setExpanded] = useState(false);
  const h = usePlaceHours()(id);
  if (!h) return null;
  return (
    <View>
      <Text style={type.headline} color={h.state === 'open' ? 'success' : h.state === 'soon' ? 'warning' : 'labelPrimary'}>{h.text}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
          style={{ flexGrow: 1, maxWidth: '100%', minHeight: space.tapMin, justifyContent: 'center' }}>
          <Text>Today · {h.today}</Text>
          <Text variant="bodySmall">{expanded ? 'Hide week' : 'Show week'}</Text>
        </Pressable>
        {h.menu ? <OutlinedButton label="Menu" onPress={() => void Linking.openURL(h.menu!)} /> : null}
      </View>
      {expanded ? h.week.map(row => <Text key={row.day}>{row.day} · {row.hours}</Text>) : null}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(h.source)} style={{ minHeight: space.tapMin, justifyContent: 'center' }}>
        <Text variant="bodySmall" style={{ textDecorationLine: 'underline' }}>{h.credit}</Text>
      </Pressable>
    </View>
  );
}
