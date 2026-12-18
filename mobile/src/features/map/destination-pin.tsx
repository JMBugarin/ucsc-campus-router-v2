import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { useTheme } from '@/theme/use-theme';

/** The gold destination pin: the one place gold appears (`DestinationPin`). */
export function DestinationPin({ label, size = 40 }: { label?: string; size?: number }) {
  const { colors: c } = useTheme();
  return (
    <View testID="destination-pin" accessible accessibilityLabel={label ?? 'Destination'} style={{ width: size, height: size }}>
      <View style={styles.layer} importantForAccessibility="no-hide-descendants">
        <Icon name="location_on" size={size} color={c.markerOutline} />
      </View>
      <View style={styles.layer} importantForAccessibility="no-hide-descendants">
        <Icon name="location_on" size={size - 6} color={c.markerDestination} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
});
