/** Spacing on a 4 pt grid, and the smallest tap target (`Space` in `design/tokens.dart`). */
export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  tapMin: 44,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  glass: 28,
  pill: 999,
} as const;

/**
 * Flutter's `BoxShadow` as a CSS `box-shadow`. Flutter blurs with a Gaussian of sigma `0.57735 * blur + 0.5`;
 * CSS takes twice the sigma as its blur radius.
 */
export function boxShadow(alpha: number, dy: number, blur: number): string {
  const css = Math.round((2 * (0.57735 * blur + 0.5)) * 100) / 100;
  return `0px ${dy}px ${css}px rgba(0, 0, 0, ${Math.round((alpha / 255) * 1000) / 1000})`;
}

export const elevation = {
  raised: boxShadow(0x14, 1, 3),
  glassSmall: boxShadow(0x24, 4, 12),
  glassRegular: boxShadow(0x29, 8, 24),
  glassStrong: boxShadow(0x2e, 12, 32),
} as const;

/** How strongly a glass surface blurs what is behind it: the design's blur radius (twice Flutter's sigma). */
export const glassLevels = {
  small: { radius: 16, shadow: elevation.glassSmall },
  regular: { radius: 24, shadow: elevation.glassRegular },
  strong: { radius: 32, shadow: elevation.glassStrong },
} as const;

export type GlassLevel = keyof typeof glassLevels;
