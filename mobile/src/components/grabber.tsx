import { StyleSheet, View } from 'react-native';

import { radii } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

/** The space between a sheet and the edges of the screen. */
export const sheetGap = 8;

/** The lower corners of a sheet. A phone with a home indicator has round corners of its own, and these stay parallel to them. */
export const sheetCorner = (keyboard: number, safeBottom: number): number => (keyboard === 0 && safeBottom >= 20 ? 40 : radii.panel);

/** The bar at the top of a sheet that says it can be pulled. */
export function Grabber() {
  const { colors: c } = useTheme();
  return <View style={[styles.grabber, { backgroundColor: c.labelTertiary }]} />;
}

const styles = StyleSheet.create({ grabber: { width: 36, height: 5, borderRadius: 3 } });
