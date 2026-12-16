import Svg, { Path } from 'react-native-svg';

import { iconPaths, iconViewBox, type IconName } from './icon-paths.gen';

export type { IconName };

/** A Material icon, drawn from the glyph the Flutter app's `Icons` use. Hidden from screen readers, as in Flutter. */
export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg
      testID={process.env.NODE_ENV === 'test' ? `icon-${name}` : undefined}
      width={size}
      height={size}
      viewBox={iconViewBox}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no">
      <Path d={iconPaths[name]} fill={color} />
    </Svg>
  );
}
