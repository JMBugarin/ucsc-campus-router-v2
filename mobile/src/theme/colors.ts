/** Color tokens, named as the design's variables (`label/primary` is `labelPrimary`). Ported from `design/tokens.dart`. */
export type AppColors = {
  readonly bgCanvas: string;
  readonly surfaceContent: string;
  readonly surfaceRaised: string;
  readonly surfaceGlassFallback: string;
  readonly labelPrimary: string;
  readonly labelSecondary: string;
  readonly labelTertiary: string;
  readonly separator: string;
  readonly accentFill: string;
  readonly accentOnFill: string;
  readonly accentText: string;
  readonly accentTint: string;
  readonly markerDestination: string;
  readonly markerOutline: string;
  readonly userDot: string;
  readonly statusOkFill: string;
  readonly statusOkOn: string;
  readonly statusTightFill: string;
  readonly statusTightOn: string;
  readonly statusLateFill: string;
  readonly statusLateOn: string;
  readonly bannerFill: string;
  readonly glassTint: string;
  readonly glassTintStrong: string;
  readonly glassProminentTint: string;
  readonly glassStroke: string;
  /** The snackbar's fill and text (Material's inverse surface). */
  readonly inverseSurface: string;
  readonly onInverseSurface: string;
  /** The snackbar's action: the other theme's accent text. */
  readonly inverseAccentText: string;
};

export type ColorToken = keyof AppColors;

/** Flutter's `Color(0xAARRGGBB)` as `#RRGGBBAA` (or `#RRGGBB` when opaque). */
export function argb(value: number): string {
  const hex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  const a = Math.floor(value / 0x1000000) & 0xff;
  const rgb = `#${hex((value >> 16) & 0xff)}${hex((value >> 8) & 0xff)}${hex(value & 0xff)}`;
  return a === 0xff ? rgb : `${rgb}${hex(a)}`;
}

export const lightColors: AppColors = {
  bgCanvas: argb(0xfff2f2f7),
  surfaceContent: argb(0xffffffff),
  surfaceRaised: argb(0xffffffff),
  surfaceGlassFallback: argb(0xfff6f6f9),
  labelPrimary: argb(0xff000000),
  labelSecondary: argb(0xff515156),
  labelTertiary: argb(0xff8a8a90),
  separator: argb(0xffc6c6c8),
  accentFill: argb(0xff003c6c),
  accentOnFill: argb(0xffffffff),
  accentText: argb(0xff003c6c),
  accentTint: argb(0x24003c6c),
  markerDestination: argb(0xfffdc700),
  markerOutline: argb(0xff3a2e00),
  userDot: argb(0xff007aff),
  statusOkFill: argb(0xff1f7a36),
  statusOkOn: argb(0xffffffff),
  statusTightFill: argb(0xff9a4a00),
  statusTightOn: argb(0xffffffff),
  statusLateFill: argb(0xffc4001a),
  statusLateOn: argb(0xffffffff),
  bannerFill: argb(0xffe4edf7),
  glassTint: argb(0xb8ffffff),
  glassTintStrong: argb(0xdbffffff),
  glassProminentTint: argb(0xe6003c6c),
  glassStroke: argb(0xb3ffffff),
  inverseSurface: argb(0xff1c1c1e),
  onInverseSurface: argb(0xffffffff),
  inverseAccentText: argb(0xff7db9f4),
};

export const darkColors: AppColors = {
  bgCanvas: argb(0xff000000),
  surfaceContent: argb(0xff1c1c1e),
  surfaceRaised: argb(0xff2c2c2e),
  surfaceGlassFallback: argb(0xff2c2c2e),
  labelPrimary: argb(0xffffffff),
  labelSecondary: argb(0xffb4b4b9),
  labelTertiary: argb(0xff8e8e93),
  separator: argb(0xff38383a),
  accentFill: argb(0xff78b7f2),
  accentOnFill: argb(0xff00213b),
  accentText: argb(0xff7db9f4),
  accentTint: argb(0x3878b7f2),
  markerDestination: argb(0xfffdc700),
  markerOutline: argb(0xff000000),
  userDot: argb(0xff0a84ff),
  statusOkFill: argb(0xff30d158),
  statusOkOn: argb(0xff002a10),
  statusTightFill: argb(0xffff9f0a),
  statusTightOn: argb(0xff2b1700),
  statusLateFill: argb(0xffff6961),
  statusLateOn: argb(0xff3a0006),
  bannerFill: argb(0xff14283d),
  glassTint: argb(0xc71c1c1e),
  glassTintStrong: argb(0xe01c1c1e),
  glassProminentTint: argb(0xeb78b7f2),
  glassStroke: argb(0x38ffffff),
  inverseSurface: argb(0xfff2f2f7),
  onInverseSurface: argb(0xff000000),
  inverseAccentText: argb(0xff003c6c),
};

export function statusFill(c: AppColors, status: string): string {
  switch (status) {
    case 'ok':
      return c.statusOkFill;
    case 'tight':
      return c.statusTightFill;
    case 'late':
      return c.statusLateFill;
    default:
      return c.labelSecondary;
  }
}

export function statusOn(c: AppColors, status: string): string {
  switch (status) {
    case 'ok':
      return c.statusOkOn;
    case 'tight':
      return c.statusTightOn;
    case 'late':
      return c.statusLateOn;
    default:
      return c.surfaceContent;
  }
}

/** The orange Flutter's `Colors.orange.shade800` gave the import review's "needs a look" borders and notes. */
export const warningOrange = argb(0xffef6c00);

/** An opaque `#RRGGBB` colour at [alpha], as `#RRGGBBAA` (Flutter's `withValues(alpha:)`). */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `${color.slice(0, 7)}${a}`;
}
