import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import type { ColorToken } from '@/theme/colors';
import { roles, type TextRole } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

type TextProps = NativeTextProps & {
  /** A Material text role, as the Flutter screens name them. Plain text is `bodyMedium`, as in a Scaffold. */
  variant?: TextRole;
  color?: ColorToken;
};

/** Apple's large title grows by this much at most, so that its words still fit on a line. */
const largestTitle = 60 / 34;

export function Text({ variant = 'bodyMedium', color, style, ...props }: TextProps) {
  const { colors } = useTheme();
  const { secondary, ...ramp } = roles[variant];
  const tint = colors[color ?? (secondary ? 'labelSecondary' : 'labelPrimary')];
  const cap = variant === 'displayMedium' ? largestTitle : undefined;
  return <NativeText maxFontSizeMultiplier={cap} style={[ramp, { color: tint }, style]} {...props} />;
}
