import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { iconPaths } from '@/components/icon';
import { useTheme } from '@/theme/use-theme';

/** The pin on a class or on the place the student chose. */
export function DestinationPin({ label, size = 40 }: { label?: string; size?: number }) {
  const { colors: c } = useTheme();
  return (
    <View testID="destination-pin" accessible accessibilityLabel={label ?? 'Destination'} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" importantForAccessibility="no">
        <Path d={iconPaths.pin} fill={c.markerDestination} stroke={c.markerOutline} strokeWidth={1.8} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
