import { Directions } from '@/features/directions/planner';
import { Driving } from '@/features/driving/driving';
import { drivesWith, rulesWith } from '@/features/driving/drives';
import type { LiveTraffic } from '@/features/driving/live-traffic';
import { phoneVoice } from '@/features/driving/voice';
import { lots } from '@/features/parking/parking-lots';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { Linking } from 'react-native';

import type { PictureReader } from '@/features/schedule/ocr/picture-reader';
import { FocusedPlace, MapSearch } from '@/features/map/focused-place';
import { pickCalendarFileText } from '@/features/schedule/calendar-file';
import { canPark, parkingAt } from '../../web/src/data/parking';
import { createServices, type ServiceOptions, type Services } from '@/services';

/** Everything the screens use: the services and the state that only the screens share. */
export type AppServices = Services & {
  directions: Directions;
  driving: Driving;
  focusedPlace: FocusedPlace;
  mapSearch: MapSearch;
  pictures: PictureReader | null;
  /** Opens a link outside the app; false or a rejection means it did not open. Tests replace it. */
  openUrl: (url: string) => Promise<boolean>;
  /** The text of a calendar file the student picks, or null. Tests replace it. */
  pickCalendarText: () => Promise<string | null>;
};

export const openExternally = async (url: string): Promise<boolean> => {
  await Linking.openURL(url);
  return true;
};

export function createAppServices(
  o: ServiceOptions & { pictures?: PictureReader | null; liveTraffic?: LiveTraffic; openUrl?: (url: string) => Promise<boolean>; pickCalendarText?: () => Promise<string | null> },
): AppServices {
  const services = createServices(o);
  const mapSearch = new MapSearch();
  const parking = { lots: () => lots, parkingAt, canPark };
  const permit = () => services.parkingPermit.state;
  const planDrive = drivesWith(parking, permit, o.liveTraffic);
  return {
    ...services,
    pictures: o.pictures ?? null,
    mapSearch,
    directions: new Directions(o.prefs, planDrive),
    driving: new Driving(o.prefs, planDrive, phoneVoice, rulesWith(parking, permit)),
    focusedPlace: new FocusedPlace(mapSearch, (place) => {
      // The weekly count is of students who found a room or opened a class, as Settings says.
      if (place.isHousing || services.campus().buildings.has(place.buildingId)) void services.activity.meaningfulAction();
    }),
    openUrl: o.openUrl ?? openExternally,
    pickCalendarText: o.pickCalendarText ?? pickCalendarFileText,
  };
}

const Context = createContext<AppServices | null>(null);

export function ServicesProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <Context.Provider value={services}>{children}</Context.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(Context);
  if (services === null) throw new Error('useServices needs a ServicesProvider');
  return services;
}

/** The current state of a store, and a new render when it changes. */
export function useStore<T>(store: { subscribe: (listener: () => void) => () => void; getSnapshot: () => T }): T {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
