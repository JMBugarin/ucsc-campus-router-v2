import { StyleSheet, View } from 'react-native';

import { useServices } from '@/app-services';
import { Text } from '@/components/text';
import { withAlpha } from '@/theme/colors';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { mapCredits } from './map-style';

/** The credit the map data requires. It is always readable, so it needs no attribution button (`MapAttribution`). */
export function MapCredit() {
  const { openUrl } = useServices();
  const { colors: c } = useTheme();
  return (
    <View style={[styles.credit, { backgroundColor: withAlpha(c.bgCanvas, 0.85) }]}>
      {mapCredits.map(({ label, url }) => (
        <Text key={url} style={type.caption} maxFontSizeMultiplier={1.5} accessibilityRole="link" onPress={() => void openUrl(url).catch(() => {})}>
          {label}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  credit: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'flex-start',
    columnGap: space.xs,
    marginHorizontal: space.md,
    marginBottom: space.xs,
    paddingHorizontal: space.xs,
    borderRadius: radii.sm,
  },
});
