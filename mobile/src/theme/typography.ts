import type { TextStyle } from 'react-native';

const style = (fontSize: number, lineHeight: number, fontWeight: TextStyle['fontWeight']): TextStyle => ({
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing: 0,
});

/**
 * The type ramp (`design/type.dart`). Sizes and line heights are the design's; the system font is used, and the
 * phone's text size setting scales every style.
 */
export const type = {
  display: style(48, 52, '700'),
  largeTitle: style(34, 41, '700'),
  title1: style(28, 34, '700'),
  title2: style(22, 28, '700'),
  title3: style(20, 25, '600'),
  headline: style(17, 22, '600'),
  body: style(17, 22, '400'),
  callout: style(16, 21, '400'),
  subhead: style(15, 20, '400'),
  footnote: style(13, 18, '400'),
  caption: style(12, 16, '400'),
} satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;

/** `body` for one-line fields. The key is left out because Android reads `lineHeight: undefined` as 0. */
const { lineHeight, ...inputText } = type.body;
export { inputText };

/**
 * The Material text roles the Flutter screens use, mapped onto the ramp as `AppText.textTheme` does. `secondary`
 * roles take `labelSecondary`, the rest `labelPrimary`.
 */
export const roles = {
  displayMedium: { ...type.largeTitle, secondary: false },
  titleLarge: { ...type.title3, secondary: false },
  titleMedium: { ...type.headline, secondary: false },
  titleSmall: { ...type.subhead, fontWeight: '600', secondary: false },
  bodyLarge: { ...type.body, secondary: false },
  bodyMedium: { ...type.callout, secondary: false },
  bodySmall: { ...type.footnote, secondary: true },
  labelLarge: { ...type.subhead, fontWeight: '600', secondary: false },
  labelMedium: { ...type.footnote, secondary: true },
  labelSmall: { ...type.caption, secondary: true },
} as const satisfies Record<string, TextStyle & { secondary: boolean }>;

export type TextRole = keyof typeof roles;
