import { BlurView } from 'expo-blur';
import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useGlassOn } from '@/theme/accessibility';
import { withAlpha } from '@/theme/colors';
import { edge, elevation, radii, type Elevation } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

/** Whether a glass surface is around. A window over the page starts anew. */
export const InsideGlass = createContext(false);

/** The 26 pt blur of the web app. The thinnest material of iOS blurs 30 pt at 100. */
const blur = 87;
const rim = 1.5;

export type Corners = number | { top: number; bottom: number };

/**
 * The glass of the web app: a blur of what is behind it, a tint with a sheen at the top, a bright rim, a hairline and
 * two shadows. Without glass (Android, older iOS, Reduce Transparency, Increase Contrast) it is a solid surface with the
 * same shape. Inside another glass surface it is a fill with a line, and does not blur again. [style] places and sizes
 * it; [contentStyle] is its padding and layout inside.
 */
export function GlassSurface({
  children,
  elevation: level = 'floating',
  strong = false,
  radius = radii.panel,
  style,
  contentStyle,
}: {
  children: ReactNode;
  elevation?: Elevation;
  /** Nearly opaque, for a dialog, a menu or a sheet above other text. */
  strong?: boolean;
  radius?: Corners;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { colors: c } = useTheme();
  const glass = useGlassOn();
  const inside = useContext(InsideGlass);
  const corners = typeof radius === 'number' ? { top: radius, bottom: radius } : radius;
  const shape: ViewStyle = {
    borderTopLeftRadius: corners.top,
    borderTopRightRadius: corners.top,
    borderBottomLeftRadius: corners.bottom,
    borderBottomRightRadius: corners.bottom,
  };
  if (inside) return <View style={[shape, { backgroundColor: c.fill }, edge(c.separator), style, contentStyle]}>{children}</View>;
  const body = !glass
    ? `linear-gradient(to bottom, ${c.solidTop}, ${c.solidBottom})`
    : strong
      ? `linear-gradient(to bottom, ${withAlpha(c.solidTop, 0.9)}, ${withAlpha(c.solidBottom, 0.94)})`
      : `linear-gradient(to bottom, ${c.sheen} 0%, ${withAlpha(c.sheen, 0)} 42%), linear-gradient(to bottom, ${c.glassTop}, ${c.glassBottom})`;
  return (
    <View style={[shape, { boxShadow: elevation(c, level) }, style]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, shape, styles.clip]}>
        {glass ? <BlurView intensity={blur} tint="systemUltraThinMaterial" style={StyleSheet.absoluteFill} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundImage: body }]} />
      </View>
      <InsideGlass.Provider value>
        <View style={[styles.grow, contentStyle]}>{children}</View>
      </InsideGlass.Provider>
      <Rim {...corners} />
    </View>
  );
}

/** The bright line on the edge, from the top left corner to the bottom right one. */
function Rim({ top, bottom }: { top: number; bottom: number }) {
  const { colors: c } = useTheme();
  if (top === radii.pill) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: top, borderWidth: rim, borderColor: c.rimBottom }]} />;
  const fade = (to: 'right' | 'bottom', from: string, stop: string, until: string) => ({ backgroundImage: `linear-gradient(to ${to}, ${from} 0%, ${stop} ${until})` });
  const late = (to: 'right' | 'bottom') => ({ backgroundImage: `linear-gradient(to ${to}, ${c.rimMid} 25%, ${c.rimBottom} 100%)` });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.corner, { top: 0, left: 0, width: top, height: top, borderTopWidth: rim, borderLeftWidth: rim, borderTopLeftRadius: top, borderColor: c.rimTop }]} />
      <View style={[styles.corner, { top: 0, right: 0, width: top, height: top, borderTopWidth: rim, borderRightWidth: rim, borderTopRightRadius: top, borderColor: c.rimMid }]} />
      <View style={[styles.corner, { bottom: 0, left: 0, width: bottom, height: bottom, borderBottomWidth: rim, borderLeftWidth: rim, borderBottomLeftRadius: bottom, borderColor: c.rimMid }]} />
      <View style={[styles.corner, { bottom: 0, right: 0, width: bottom, height: bottom, borderBottomWidth: rim, borderRightWidth: rim, borderBottomRightRadius: bottom, borderColor: c.rimBottom }]} />
      <View style={[styles.side, { top: 0, left: top, right: top, height: rim }, fade('right', c.rimTop, c.rimMid, '75%')]} />
      <View style={[styles.side, { left: 0, top, bottom, width: rim }, fade('bottom', c.rimTop, c.rimMid, '75%')]} />
      <View style={[styles.side, { bottom: 0, left: bottom, right: bottom, height: rim }, late('right')]} />
      <View style={[styles.side, { right: 0, top, bottom, width: rim }, late('bottom')]} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  grow: { flexGrow: 1, flexShrink: 1 },
  corner: { position: 'absolute' },
  side: { position: 'absolute' },
});
