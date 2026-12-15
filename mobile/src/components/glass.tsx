import { BlurView } from 'expo-blur';
import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useGlassOn } from '@/theme/accessibility';
import { elevation, glassLevels, radii, type GlassLevel } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

const InsideGlass = createContext(false);

/** UIKit's thinnest material blurs about 30 pt at full strength; the level's radius is a share of that. */
const blurIntensity = (level: GlassLevel) => Math.min(100, Math.round((glassLevels[level].radius / 30) * 100));

/**
 * A glass surface for a control that floats above content (`GlassSurface`): a blur of what is behind it, a tint, an
 * edge stroke and a soft shadow outside the shape. Inside another glass surface it draws the tint without blurring
 * again. When glass is off (older iOS, Android, Reduce Transparency, Increase Contrast) it is an opaque surface with the
 * same shape and size. [style] places and sizes it; [contentStyle] is its padding and layout inside.
 */
export function GlassSurface({
  children,
  level = 'regular',
  strong = false,
  prominent = false,
  radius = radii.glass,
  style,
  contentStyle,
}: {
  children: ReactNode;
  level?: GlassLevel;
  /** More opaque tint, for a surface that carries a paragraph or a time to act on. */
  strong?: boolean;
  /** Accent-tinted, for the most important control. Its content uses `accentOnFill`. */
  prominent?: boolean;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { colors: c } = useTheme();
  const glass = useGlassOn();
  const inside = useContext(InsideGlass);
  if (!glass) {
    return (
      <View
        style={[
          {
            borderRadius: radius,
            backgroundColor: prominent ? c.accentFill : c.surfaceGlassFallback,
            borderWidth: prominent ? 0 : 1,
            borderColor: c.separator,
            boxShadow: elevation.raised,
          },
          style,
          contentStyle,
        ]}>
        {children}
      </View>
    );
  }
  const tint = prominent ? c.glassProminentTint : strong ? c.glassTintStrong : c.glassTint;
  const face = { borderRadius: radius, backgroundColor: tint, borderWidth: 1, borderColor: c.glassStroke };
  if (inside) return <View style={[face, style, contentStyle]}>{children}</View>;
  return (
    <View style={[{ borderRadius: radius, boxShadow: glassLevels[level].shadow }, style]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        <BlurView intensity={blurIntensity(level)} tint="systemUltraThinMaterial" style={StyleSheet.absoluteFill} />
      </View>
      <InsideGlass.Provider value>
        <View style={[face, styles.grow, contentStyle]}>{children}</View>
      </InsideGlass.Provider>
    </View>
  );
}

const styles = StyleSheet.create({ grow: { flexGrow: 1 } });
