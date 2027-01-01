import Svg, { Path } from 'react-native-svg';

/** Line icons on a 24 grid. The first block is `ICON_PATHS` of the web app; the second is drawn for the phone in the same way. */
export const iconPaths = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.5-4.5',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  academic: 'M3 9.5L12 5l9 4.5-9 4.5L3 9.5zM7 12v4.5c0 1 2.2 2.5 5 2.5s5-1.5 5-2.5V12M21 9.5v5',
  college: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6M2 20h20',
  library: 'M5 4h4v16H5zM11 4h4v16h-4zM17.5 5.5l3 .8-3.6 13.4-3-.8',
  dining: 'M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M17 21V3c-2 1.5-3 4-3 7v3h3',
  parking: 'M5 3h14v18H5zM9.5 17V7.5h3.2a2.7 2.7 0 0 1 0 5.4H9.5',
  transit: 'M6 3h12a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM4 11h16M8 21v-3M16 21v-3M8 15h.01M16 15h.01',
  landmark: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z',
  walk: 'M13 4.5a1.5 1.5 0 1 0 0 .01M10 21l1.5-6-2-2 1-5.5M11.5 8.5l3 2.5 2.5.5M11.5 15l3 2 .5 4',
  route: 'M6 19a2 2 0 1 0 0-.01M18 5a2 2 0 1 0 0-.01M8 19h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6',
  door: 'M6 21V4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1V21M3.5 21h17M14.5 12.5h.01',
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 7.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
  warn: 'M12 3.5L2.5 20h19L12 3.5zM12 10v4.5M12 17.5h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  home: 'M4 11.2 12 4.5l8 6.7M6.3 9.6V19.5h11.4V9.6M10 19.5v-5.2h4v5.2',
  bike: 'M5.75 12.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5zM18.25 12.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5zM5.75 16L9 9h6.5l-4 7H5.75M9 9l-.9-2.7M6.7 6.3h3M18.25 16L15 6.3h2.6',
  ebike: 'M13.5 3L6 13.5h5L10 21l8-11h-5.5L13.5 3z',
  chevron: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5 5-2z',

  map: 'M3 6.5L9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20zM9 4v13.5M15 6.5V20',
  today: 'M5 5.5h14v15H5zM5 10h14M8.5 3v4M15.5 3v4M10 13.5h4v3.5h-4z',
  calendar: 'M5 5.5h14v15H5zM5 10h14M8.5 3v4M15.5 3v4M8.5 13.7h.01M12 13.7h.01M15.5 13.7h.01M8.5 17.2h.01M12 17.2h.01',
  week: 'M4 5h16v14H4zM9.3 5v14M14.7 5v14',
  settings:
    'M10.3 5.3L10.6 3.1L13.4 3.1L13.7 5.3L15.6 6.1L17.3 4.7L19.3 6.7L17.9 8.4L18.7 10.3L20.9 10.6L20.9 13.4L18.7 13.7L17.9 15.6L19.3 17.3L17.3 19.3L15.6 17.9L13.7 18.7L13.4 20.9L10.6 20.9L10.3 18.7L8.4 17.9L6.7 19.3L4.7 17.3L6.1 15.6L5.3 13.7L3.1 13.4L3.1 10.6L5.3 10.3L6.1 8.4L4.7 6.7L6.7 4.7L8.4 6.1zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2',
  camera: 'M4 7.5h3.5L9 5h6l1.5 2.5H20v11.5H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  trash: 'M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10.2 11v5M13.8 11v5',
  clearAll: 'M4 6h16M4 12h9M4 18h7M15.5 14.5l5 5M20.5 14.5l-5 5',
  paste: 'M8.5 5H6v16h12V5h-2.5M8.5 3h7v4h-7zM9 12h6M9 16h4',
  more: 'M5.5 11.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4zM12 11.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4zM18.5 11.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10.5 21h3',
  offline: 'M8 18.5h-.5a4 4 0 0 1-.6-7.9M9.5 6.6A5.5 5.5 0 0 1 17.4 10a4.3 4.3 0 0 1 2.4 7.1M4 4l16 16',
  pinOff: 'M8 3.8a7 7 0 0 1 11 5.7c0 1.6-.6 3.3-1.5 4.8M15.6 17C13.8 19.4 12 21 12 21S5 14.8 5 9.5c0-.9.2-1.8.5-2.6M4 4l16 16',
  sync: 'M20 11a8 8 0 0 0-14.3-4M4 13a8 8 0 0 0 14.3 4M5.5 3.5V7H9M18.5 20.5V17H15',
  wait: 'M7 3.5h10M7 20.5h10M8 3.5v4l4 4.5 4-4.5v-4M8 20.5v-4l4-4.5 4 4.5v4',
  down: 'M6 9l6 6 6-6',
  car: 'M4 16.5v-4l2-5.5h12l2 5.5v4zM4 12.5h16M6.5 16.5V19M17.5 16.5V19M7.5 14.5h.01M16.5 14.5h.01',
  sound: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  soundOff: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  straight: 'M12 20V4M7 9l5-5 5 5',
  left: 'M18 20v-7a4 4 0 0 0-4-4H5M9.5 4.5L5 9l4.5 4.5',
  right: 'M6 20v-7a4 4 0 0 1 4-4h9M14.5 4.5L19 9l-4.5 4.5',
  slightLeft: 'M16 20v-6.5L7 5M7 11.5V5h6.5',
  slightRight: 'M8 20v-6.5L17 5M17 11.5V5h-6.5',
  uTurn: 'M18 20V9a5.5 5.5 0 0 0-11 0v8M3 13l4 4 4-4',
  roundabout: 'M12 20v-5M12 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM15 8.2L19 4.5M15.5 4H19.5V8',
} as const;

export type IconName = keyof typeof iconPaths;

/** An icon of the design. Hidden from screen readers. */
export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg
      testID={process.env.NODE_ENV === 'test' ? `icon-${name}` : undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no">
      <Path d={iconPaths[name]} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
