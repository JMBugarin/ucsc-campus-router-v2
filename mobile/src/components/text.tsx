import { StyleSheet, Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import type { ColorToken } from '@/theme/colors';
import { roles, type TextRole } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

type TextProps = NativeTextProps & {
  /** Plain text is `bodyMedium`. */
  variant?: TextRole;
  color?: ColorToken;
};

/** A page's title grows by this much at most, so that it still fits on a line beside its buttons. */
const largestTitle = 2;

export function Text({ variant = 'bodyMedium', color, style, ...props }: TextProps) {
  const { colors } = useTheme();
  const { secondary, ...ramp } = roles[variant];
  const tint = colors[color ?? (secondary ? 'labelSecondary' : 'labelPrimary')];
  const cap = variant === 'displayMedium' ? largestTitle : undefined;
  return <NativeText maxFontSizeMultiplier={cap} style={[ramp, { color: tint }, style]} {...props} />;
}

/** A heading for a screen reader only, where the page shows by its layout what comes next. */
export const SpokenHeading = ({ children }: { children: string }) => (
  <NativeText accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1} style={styles.spoken}>
    {children}
  </NativeText>
);

const styles = StyleSheet.create({
  // Android draws `transparent` text in black.
  spoken: { height: 1, marginBottom: -1, fontSize: 1, lineHeight: 1, color: '#00000001' },
});
