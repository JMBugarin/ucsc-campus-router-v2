import { useColorScheme } from 'react-native';

import { darkColors, lightColors, type AppColors } from '@/theme/colors';

/** The colors for the phone's light or dark appearance (`context.colors`). */
export function useTheme(): { colors: AppColors; dark: boolean } {
  const dark = useColorScheme() === 'dark';
  return { colors: dark ? darkColors : lightColors, dark };
}
