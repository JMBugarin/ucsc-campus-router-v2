import { Platform } from 'react-native';

import { useServices } from '@/app-services';
import { FilledButton, OutlinedButton } from '@/components/buttons';
import { SideBySide } from '@/components/controls';
import type { IconName } from '@/components/icon';
import { useSnackbar } from '@/components/snackbar';

import { drivingDirectionsUri, transitDirectionsUri, walkingDirectionsUri, type WalkTarget } from './directions';

/** Opens walking, bus or driving directions in the maps app, or says it could not. */
export function useOpenDirections(): Record<'walk' | 'bus' | 'drive', (target: WalkTarget) => Promise<void>> {
  const { openUrl } = useServices();
  const snackbar = useSnackbar();
  const android = Platform.OS === 'android';
  const open = async (url: string) => {
    let opened = false;
    try {
      opened = await openUrl(url);
    } catch {
      opened = false;
    }
    if (!opened) snackbar.show({ message: "Couldn't open your maps app." });
  };
  return {
    walk: (target) => open(walkingDirectionsUri(target, android)),
    bus: (target) => open(transitDirectionsUri(target, android)),
    drive: (target) => open(drivingDirectionsUri(target, android)),
  };
}

/** Walk there, with the bus beside it for anyone who would rather ride. [walkOnly] leaves the bus out. */
export function GoButtons({
  target,
  home = false,
  walkIcon = 'walk',
  walkOnly = false,
}: {
  target: WalkTarget;
  home?: boolean;
  walkIcon?: IconName;
  walkOnly?: boolean;
}) {
  const { walk, bus } = useOpenDirections();
  const walking = <FilledButton label={home ? 'Walk home' : 'Walk there'} icon={walkIcon} onPress={() => void walk(target)} />;
  if (walkOnly) return walking;
  return (
    <SideBySide
      primary={walking}
      secondary={
        <OutlinedButton label="Bus" accessibilityLabel={home ? 'Bus home' : 'Bus there'} icon="transit" onPress={() => void bus(target)} />
      }
    />
  );
}
