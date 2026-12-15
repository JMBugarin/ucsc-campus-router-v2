import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import type { ColorToken } from '@/theme/colors';
import { roles, type TextRole } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

type TextProps = NativeTextProps & {
  /** A Material text role, as the Flutter screens name them. Plain text is `bodyMedium`, as in a Scaffold. */
  variant?: TextRole;
  color?: ColorToken;
};

export function Text({ variant = 'bodyMedium', color, style, ...props }: TextProps) {
  const { colors } = useTheme();
  const { secondary, ...ramp } = roles[variant];
  const tint = colors[color ?? (secondary ? 'labelSecondary' : 'labelPrimary')];
  return <NativeText style={[ramp, { color: tint }, style]} {...props} />;
}
