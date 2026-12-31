import { useServices, useStore } from '@/app-services';

import { lotsOf, parkingAt, type Lot, type Parking, type ParkingFile } from '../../../../web/src/data/parking';

/** UCSC's lots and their rules (`assets/data/parking.json`, from the web map). */
export const parkingFile: ParkingFile = require('../../../assets/data/parking.json');
export const lots: readonly Lot[] = lotsOf(parkingFile);
const byId = new Map(lots.map((lot) => [lot.id, lot]));

/** The lot behind a place of the map. */
export const lotOf = (placeId: string): Lot | null => byId.get(placeId) ?? null;

/** What parking at a place takes now with the saved permit. Null for a place that is no lot. */
export function useParking(): (placeId: string) => Parking | null {
  const s = useServices();
  const now = new Date(useStore(s.now));
  const permit = useStore(s.parkingPermit);
  return (placeId) => {
    const lot = lotOf(placeId);
    return lot === null ? null : parkingAt(lot, now, now, permit);
  };
}
