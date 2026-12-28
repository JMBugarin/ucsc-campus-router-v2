import { Easing } from 'react-native';

import { withAlpha, type AppColors } from '@/theme/colors';

/** Spacing on a 4 pt grid, and the smallest tap target. */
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

/** The radius of a child is that of its parent less the gap between them. */
export const radii = {
  tile: 8,
  control: 10,
  card: 12,
  sheet: 18,
  panel: 20,
  pill: 999,
} as const;

export const motion = {
  fast: 120,
  base: 180,
  slow: 280,
  ease: Easing.bezier(0.22, 0.61, 0.36, 1),
} as const;

export type Elevation = 'floating' | 'raised' | 'flat';

const drops: Record<Elevation, readonly (readonly [dy: number, blur: number, alpha: number])[]> = {
  floating: [[12, 26, 0.34], [2, 5, 0.28]],
  raised: [[3, 10, 0.18], [1, 2.5, 0.22]],
  flat: [],
};

/** The hairline around a glass surface and the shadows under it. */
export const elevation = (c: AppColors, level: Elevation): string =>
  [`0px 0px 0px 1px ${c.edge}`, ...drops[level].map(([dy, blur, alpha]) => `0px ${dy}px ${blur}px ${withAlpha(c.shadow, alpha)}`)].join(', ');

/** A line just inside an edge. It takes no room, as the inset shadows of the web app. */
export const edge = (color: string, width = 1) =>
  ({ outlineStyle: 'solid', outlineColor: color, outlineWidth: width, outlineOffset: -width }) as const;
