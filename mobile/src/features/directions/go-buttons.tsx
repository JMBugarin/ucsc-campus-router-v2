import { Platform } from 'react-native';

import { useServices } from '@/app-services';
import { usePanel } from '@/components/panel';
import { useSnackbar } from '@/components/snackbar';
import { useSelectTab } from '@/features/navigation/tabs';

import { bikeDirectionsUri, drivingDirectionsUri, transitDirectionsUri, walkingDirectionsUri, type WalkTarget } from './directions';

/** Opens walking, bus, bike or driving directions in the maps app, or says it could not. */
export function useOpenDirections(): Record<'walk' | 'bus' | 'drive' | 'bike', (target: WalkTarget) => Promise<void>> {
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
    bike: (target) => open(bikeDirectionsUri(target, android)),
    drive: (target) => open(drivingDirectionsUri(target, android)),
  };
}

/** Opens the ways to a place on the Map page. */
export function useDirectionsTo(): (target: WalkTarget) => void {
  const { directions } = useServices();
  const { show } = usePanel();
  const selectTab = useSelectTab();
  return (target) => {
    directions.open(target);
    selectTab('map');
    show('half');
  };
}
