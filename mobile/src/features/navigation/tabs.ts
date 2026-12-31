import { useRouter } from 'expo-router';

import { useServices } from '@/app-services';

export type Tab = 'map' | 'schedule' | 'settings';

export const tabPaths = { map: '/', schedule: '/schedule', settings: '/settings' } as const;

/** Opens another tab, as a room of a class does. */
export function useSelectTab(): (tab: Tab) => void {
  const router = useRouter();
  return (tab) => router.navigate(tabPaths[tab]);
}

/** Opens the list of homes on the Map page, to choose one. */
export function useChooseHome(): () => void {
  const { directions, focusedPlace, mapSearch } = useServices();
  const selectTab = useSelectTab();
  return () => {
    directions.close();
    focusedPlace.clear();
    mapSearch.pick('housing');
    selectTab('map');
  };
}
