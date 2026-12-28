import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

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
