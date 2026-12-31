import type { DrivePlan, DrivePlanner, DriveRequest, Lot, ParkingSource } from '../../../../web/src/routing/drive-types';
import { ruleAt, type Rule } from '../../../../web/src/routing/stay';
import type { LiveTraffic } from './live-traffic';
import { roadFile, roadIndex } from './road-files';

export type PlanDrive = (request: Omit<DriveRequest, 'permit'>) => Generator<Promise<unknown> | undefined, DrivePlan>;

/** The rule of a lot for this person, for a car that comes at [arrive]. */
export type RuleOf = (lot: Lot, arrive: number, until?: number) => Rule;
export const rulesWith = (parking: ParkingSource, permit: () => string | null): RuleOf => (lot, arrive, until) => ruleAt(parking, lot, arrive, until, permit());

/** Plans drives with this person's [permit]. The roads load with the first one, and a new plan ends the one before. */
export function drivesWith(parking: ParkingSource, permit: () => string | null, live?: LiveTraffic | null): PlanDrive {
  let planner: DrivePlanner | undefined;
  let speed: (road: unknown, at: Date) => number;
  let latest = 0;
  return function* (request) {
    const mine = ++latest;
    const wait = live?.refresh();
    // A car on the way needs its next turn now.
    if (wait && request.heading === undefined) yield wait;
    if (mine !== latest) throw new Error('A new plan began');
    /* eslint-disable @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings */
    planner ??= require('../../../../web/src/routing/drive').createDrivePlanner(
      {
        index: roadIndex,
        roads: roadFile,
        campus: () => require('../../../../web/public/data/graph.json'),
        town: () => require('../../../../web/public/data/town.json'),
      },
      parking,
      (road: unknown, at: Date) => speed(road, at),
    ) as DrivePlanner;
    speed = require('../../../../web/src/routing/traffic').speedFactorFrom(require('../../../../web/public/data/traffic.json'), live?.now());
    /* eslint-enable @typescript-eslint/no-require-imports */
    const work = planner({ ...request, permit: permit() });
    for (;;) {
      // Both would write on the same roads.
      if (mine !== latest) throw new Error('A new plan began');
      const { value, done } = work.next();
      if (done) return value;
      yield value;
    }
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
