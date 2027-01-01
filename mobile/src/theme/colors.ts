/** The color tokens of the web app (`web/src/design/tokens.css`), in one set for each theme. */
export type AppColors = {
  /** Where the map is, before it draws. */
  readonly land: string;
  /** A page that has no map behind it. */
  readonly bgCanvas: string;
  readonly labelPrimary: string;
  readonly labelSecondary: string;
  /** Too weak for text: chevrons, the grabber and other shapes. */
  readonly labelTertiary: string;
  readonly fill: string;
  readonly fillHover: string;
  readonly fillPress: string;
  /** The face of a button that is off, under a label in the secondary color. */
  readonly fillOff: string;
  readonly separator: string;
  /** Accent and status colors are for icons, dots, edges and fills. Text on them or beside them is a label color. */
  readonly accentFill: string;
  readonly accentFillEnd: string;
  readonly accentOnFill: string;
  readonly accentTint: string;
  /** The edge of what is chosen or in use. In light it is stronger than the web's, for 3:1. */
  readonly accentLine: string;
  /** The accent of the iPhone's own calendar: today is written in it on a tint of it, or in white on it while it is the chosen day. */
  readonly accentPicker: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
  readonly glassTop: string;
  readonly glassBottom: string;
  readonly solidTop: string;
  readonly solidBottom: string;
  readonly sheen: string;
  readonly rimTop: string;
  readonly rimMid: string;
  readonly rimBottom: string;
  readonly edge: string;
  readonly shadow: string;
  readonly scrim: string;
  readonly thumb: string;
};

export type ColorToken = keyof AppColors;

/** The color of a second line in a row. On the fill of a pressed row the secondary color is too weak. */
export const secondLine = (pressed: boolean): ColorToken => (pressed ? 'labelPrimary' : 'labelSecondary');

const rgb = (r: number, g: number, b: number, alpha = 1): string =>
  `#${[r, g, b, ...(alpha < 1 ? [Math.round(alpha * 255)] : [])].map((n) => n.toString(16).padStart(2, '0').toUpperCase()).join('')}`;

export const lightColors: AppColors = {
  land: rgb(238, 240, 232),
  bgCanvas: rgb(238, 242, 250),
  labelPrimary: rgb(18, 22, 32, 0.94),
  labelSecondary: rgb(28, 36, 56, 0.68),
  labelTertiary: rgb(28, 36, 56, 0.5),
  fill: rgb(20, 30, 60, 0.05),
  fillHover: rgb(20, 30, 60, 0.09),
  fillPress: rgb(20, 30, 60, 0.14),
  fillOff: rgb(20, 30, 60, 0.04),
  separator: rgb(20, 30, 60, 0.1),
  accentFill: rgb(0, 113, 227),
  accentFillEnd: rgb(0, 113, 227),
  accentOnFill: rgb(255, 255, 255),
  accentTint: rgb(0, 113, 227, 0.14),
  accentLine: rgb(0, 113, 227),
  accentPicker: rgb(0, 82, 163),
  success: rgb(26, 150, 66),
  warning: rgb(176, 108, 0),
  danger: rgb(210, 30, 40),
  glassTop: rgb(255, 255, 255, 0.8),
  glassBottom: rgb(244, 247, 255, 0.85),
  solidTop: rgb(252, 253, 255),
  solidBottom: rgb(238, 242, 250),
  sheen: rgb(255, 255, 255, 0.34),
  rimTop: rgb(255, 255, 255, 0.95),
  rimMid: rgb(255, 255, 255, 0.3),
  rimBottom: rgb(255, 255, 255, 0.7),
  edge: rgb(20, 30, 60, 0.16),
  shadow: rgb(20, 30, 60),
  scrim: rgb(5, 10, 20, 0.42),
  thumb: rgb(255, 255, 255, 0.96),
};

export const darkColors: AppColors = {
  land: rgb(23, 32, 42),
  bgCanvas: rgb(22, 28, 44),
  labelPrimary: rgb(255, 255, 255, 0.96),
  labelSecondary: rgb(235, 240, 255, 0.7),
  labelTertiary: rgb(235, 240, 255, 0.48),
  fill: rgb(255, 255, 255, 0.07),
  fillHover: rgb(255, 255, 255, 0.13),
  fillPress: rgb(255, 255, 255, 0.19),
  // Dark, because the secondary color is too weak on a second light fill in a card.
  fillOff: rgb(0, 0, 0, 0.25),
  separator: rgb(255, 255, 255, 0.1),
  accentFill: rgb(90, 200, 250),
  accentFillEnd: rgb(90, 200, 250, 0.82),
  accentOnFill: rgb(4, 22, 34),
  accentTint: rgb(90, 200, 250, 0.14),
  accentLine: rgb(90, 200, 250, 0.7),
  accentPicker: rgb(0, 144, 255),
  success: rgb(48, 209, 88),
  warning: rgb(255, 214, 10),
  danger: rgb(255, 105, 97),
  glassTop: rgb(26, 34, 50, 0.82),
  glassBottom: rgb(22, 28, 44, 0.72),
  solidTop: rgb(44, 52, 72),
  solidBottom: rgb(22, 28, 44),
  sheen: rgb(255, 255, 255, 0.07),
  rimTop: rgb(255, 255, 255, 0.7),
  rimMid: rgb(255, 255, 255, 0.07),
  rimBottom: rgb(255, 255, 255, 0.34),
  edge: rgb(0, 0, 0, 0.34),
  shadow: rgb(2, 6, 18),
  scrim: rgb(5, 10, 20, 0.42),
  thumb: rgb(255, 255, 255, 0.18),
};

/** What a color says: the accent for plain information, the others for a status. */
export type Tone = 'accent' | 'success' | 'warning' | 'danger';

export const toneColor = (c: AppColors, tone: Tone): string => (tone === 'accent' ? c.accentFill : c[tone]);

/** The wash and the line of a banner or a pill in the color of [tone]. */
export const toneWash = (c: AppColors, tone: Tone) => ({
  wash: withAlpha(toneColor(c, tone), 0.14),
  line: withAlpha(toneColor(c, tone), 0.34),
});

/** The colors of the place categories: the markers on the map (`scripts/make_map_markers.mjs`) and the tile behind a row's icon. */
export const categoryColors = {
  academic: '#3A78C8',
  college: '#2E8F6B',
  library: '#8A5BC4',
  dining: '#D1782A',
  landmark: '#B08030', // darker than the web's, for the white star
  transit: '#2A8FA8',
  parking: '#6F7D92',
  room: '#1F5FAE',
  housing: '#C2577A',
  bike: '#55751A',
  ebike: '#D1341C',
} as const;

export type Category = keyof typeof categoryColors;

/** The kinds that only the phone has. */
export const bikeCategories: readonly Category[] = ['bike', 'ebike'];

/** The color of a category for an icon on its tile: with black in the light theme and white in the dark one, for contrast. */
export const categoryInk = (category: Category, dark: boolean): string => {
  const color = categoryColors[category];
  const mix = (i: number) => Math.round(parseInt(color.slice(i, i + 2), 16) * (dark ? 0.6 : 0.76) + (dark ? 102 : 0));
  return rgb(mix(1), mix(3), mix(5));
};

/** A `#RRGGBB` color at [alpha], as `#RRGGBBAA`. */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `${color.slice(0, 7)}${a}`;
}
