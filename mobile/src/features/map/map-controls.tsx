import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/buttons';
import { GlassSurface } from '@/components/glass';
import { radii, space } from '@/theme/scale';

/** The glass toolbar of the map. [onNorth] is null while north is up. [children] are more buttons at its end. */
export function MapControls({ top, right, onZoom, onNorth, children }: {
  top: number;
  right: number;
  onZoom: (by: 1 | -1) => void;
  onNorth: (() => void) | null;
  children?: ReactNode;
}) {
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Map controls" style={[styles.place, { top, right }]}>
      <GlassSurface elevation="raised" radius={radii.sheet} contentStyle={styles.buttons}>
        <IconButton icon="plus" tooltip="Zoom in" onPress={() => onZoom(1)} />
        <IconButton icon="minus" tooltip="Zoom out" onPress={() => onZoom(-1)} />
        {onNorth === null ? null : <IconButton icon="compass" tooltip="Reset north" onPress={onNorth} />}
        {children}
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute' },
  buttons: { padding: space.xxs / 2 },
});
