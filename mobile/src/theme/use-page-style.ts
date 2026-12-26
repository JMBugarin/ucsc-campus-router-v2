import { useWindowDimensions } from 'react-native';

import { useTheme } from '@/theme/use-theme';

/** The canvas of a page. An iPhone lays a page out in a new text size only when a style in it changes, so its least width does. */
export function usePageStyle() {
  return { backgroundColor: useTheme().colors.bgCanvas, minWidth: useWindowDimensions().fontScale };
}
