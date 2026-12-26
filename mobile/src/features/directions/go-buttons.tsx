import { Platform } from 'react-native';

import { useServices } from '@/app-services';
import { FilledButton, OutlinedButton } from '@/components/buttons';
import { SideBySide } from '@/components/controls';
import { useFloatingBarInset } from '@/components/floating-bar';
import type { IconName } from '@/components/icon';
import { useSnackbar } from '@/components/snackbar';

import { transitDirectionsUri, walkingDirectionsUri, type WalkTarget } from './directions';

/** Opens walking or bus directions in the maps app, or says it could not (`walkThere` and `busThere`). */
export function useOpenDirections(): { walk: (target: WalkTarget) => Promise<void>; bus: (target: WalkTarget) => Promise<void> } {
  const { openUrl } = useServices();
  const snackbar = useSnackbar();
  const inset = useFloatingBarInset();
  const android = Platform.OS === 'android';
  const open = async (url: string) => {
    let opened = false;
    try {
      opened = await openUrl(url);
    } catch {
      opened = false;
    }
    if (!opened) snackbar.show({ message: "Couldn't open your maps app.", inset });
  };
  return {
    walk: (target) => open(walkingDirectionsUri(target, android)),
    bus: (target) => open(transitDirectionsUri(target, android)),
  };
}

/** Walk there, with the bus beside it for anyone who would rather ride. [walkOnly] leaves the bus out. */
export function GoButtons({
  target,
  home = false,
  walkIcon = 'directions_walk',
  walkOnly = false,
  onHeight,
}: {
  target: WalkTarget;
  home?: boolean;
  walkIcon?: IconName;
  walkOnly?: boolean;
  onHeight?: (height: number) => void;
}) {
  const { walk, bus } = useOpenDirections();
  const walking = <FilledButton label={home ? 'Walk home' : 'Walk there'} icon={walkIcon} onPress={() => void walk(target)} />;
  if (walkOnly) return walking;
  return (
    <SideBySide
      onHeight={onHeight}
      primary={walking}
      secondary={
        <OutlinedButton label="Bus" accessibilityLabel={home ? 'Bus home' : 'Bus there'} icon="directions_bus_outlined" onPress={() => void bus(target)} />
      }
    />
  );
}
