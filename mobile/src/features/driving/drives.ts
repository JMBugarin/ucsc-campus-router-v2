import { campusPlaces } from '@/features/map/campus-places';

import type { DrivePlan, DrivePlanner, DriveRequest, ParkingSource } from '../../../../web/src/routing/drive-types';
import { roadFile, roadIndex } from './road-files';

/** The lots of the map without their rules, for a build without the parking data. */
export const unknownParking: ParkingSource = {
  lots: () => campusPlaces.filter((p) => p.kind === 'parking').map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lon })),
  parkingAt: () => ({ kind: 'unknown', label: 'Check the sign' }),
  canPark: () => false,
};

export type PlanDrive = (request: Omit<DriveRequest, 'permit'>) => Generator<Promise<unknown> | undefined, DrivePlan>;

/** Plans drives with this person's [permit]. The roads load with the first one. */
export function drivesWith(parking: ParkingSource, permit: () => string | null): PlanDrive {
  let planner: DrivePlanner | undefined;
  return (request) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings
    planner ??= require('../../../../web/src/routing/drive').createDrivePlanner(
      {
        index: roadIndex,
        roads: roadFile,
        campus: () => require('../../../../web/public/data/graph.json'),
        town: () => require('../../../../web/public/data/town.json'),
      },
      parking,
    ) as DrivePlanner;
    return planner({ ...request, permit: permit() });
  };
}

/** Runs a plan in parts of a few milliseconds, and stops when it is no longer [wanted]. */
export async function finish<T>(work: Generator<Promise<unknown> | undefined, T>, wanted: () => boolean): Promise<T | undefined> {
  let until = performance.now() + 6;
  for (;;) {
    const { value, done } = work.next();
    if (done) return value;
    if (value) await value.catch(() => {});
    else if (performance.now() < until) continue;
    else await new Promise((resolve) => setTimeout(resolve, 0));
    if (!wanted()) return undefined;
    until = performance.now() + 6;
  }
}
