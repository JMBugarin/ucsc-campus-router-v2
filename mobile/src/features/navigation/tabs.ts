import { useRouter } from 'expo-router';

export type Tab = 'map' | 'today' | 'schedule' | 'settings';

export const tabPaths = { map: '/', today: '/today', schedule: '/schedule', settings: '/settings' } as const;

/** Switches tabs, as screens did with `selectedTabProvider` ("Go to Schedule", "Show on the map"). */
export function useSelectTab(): (tab: Tab) => void {
  const router = useRouter();
  return (tab) => router.navigate(tabPaths[tab]);
}
