import { GeoPoint } from '@/lib/campus/geo';
import { distanceToLine, metres, replan, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import type { Prefs } from '@/lib/storage/prefs';
import type { DriveRoute } from '../../../../web/src/routing/drive-types';
import type { Planner, Options, Route } from '../../../../web/src/routing/itinerary';
import { Store } from '@/lib/store';
import type { PlanDrive } from '@/features/driving/drives';
import type { WalkTarget } from './directions';

export function loadPlanner(): Planner {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings
  return require('../../../../web/src/routing/phone').createPlanner({
    campus: () => require('../../../../web/public/data/graph.json'),
    town: () => require('../../../../web/public/data/town.json'),
    metro: () => require('../../../../web/public/data/metro.json'),
  });
}

let plan: Planner | undefined;
const endpoint = ({ label, point }: WalkTarget) => ({ name: label, lat: point.lat, lon: point.lon });
export type Mode = keyof Pick<Options, 'walk' | 'bus' | 'drive'>;
export const modes: readonly Mode[] = ['walk', 'bus', 'drive'];
const key = 'directions_mode';
/** A bus takes other roads for a while. A new plan would start from the road and lose the ride. */
const rideOffMetres = 150;
const rideOffMs = 20_000;

const near = ({ walk }: Options) => walk !== undefined && walk.arrive - walk.leave < 300_000;

export function initialMode(preferred: Mode, options: Options): Mode {
  if (near(options)) return 'walk';
  return [preferred, ...modes].find((mode) => options[mode]) ?? 'walk';
}
/** [rough] is a position that can be some hundred metres off. */
export type Start = WalkTarget & { rough?: boolean };
type Session = {
  to: WalkTarget;
  from?: Start;
  /** The student wants another start than the one that the app would take. */
  choosing?: boolean;
  options?: Options;
  busy?: boolean;
  /** The roads did not load. */
  driveFailed?: boolean;
  mode: Mode;
  /** The student's own choice, which stays until the page closes. */
  picked?: Mode;
  route?: Route;
  live?: boolean;
  following?: boolean;
  position?: Fix;
  step?: number;
  /** Since when the bus has been off its line. */
  awaySince?: number;
  /** The phone knows its position too roughly to follow the route. */
  rough?: boolean;
  arrived?: boolean;
  lost?: boolean;
};

export class Directions extends Store<Session | null> {
  private timer?: ReturnType<typeof setTimeout>;
  /** Goes up with each plan and when one is no longer needed, so that a file that loads late counts for nothing. */
  private turn = 0;

  constructor(private readonly prefs: Prefs, private readonly planDrive?: PlanDrive) {
    super(null);
  }

  private stop() {
    this.turn++;
    clearTimeout(this.timer);
  }

  close() {
    this.stop();
    this.state = null;
  }

  private saved(): Mode {
    return modes.find((mode) => mode === this.prefs.getString(key)) ?? 'walk';
  }

  open(to: WalkTarget) {
    this.close();
    this.state = { to, mode: this.saved() };
  }

  changeStart() {
    if (!this.state) return;
    this.stop();
    const { to, picked } = this.state;
    this.state = { to, picked, mode: picked ?? this.saved(), choosing: true };
  }

  /** The way to show for a new plan. [again] is a plan for the rest of a route that the student follows. */
  private modeFor(options: Options, again: boolean): Mode {
    const { mode, picked } = this.state!;
    if (picked && options[picked]) return picked;
    return again && options[mode] ? mode : initialMode(this.saved(), options);
  }

  /** The roads load only for somebody who drives, or who has no other way. */
  private drives(options: Options): boolean {
    const { picked } = this.state!;
    if (picked === 'drive') return true;
    return !near(options) && ((picked ?? this.saved()) === 'drive' || (!options.walk && !options.bus));
  }

  /** [at] is when a drive would leave that has no plan yet. */
  async choose(mode: Mode, at?: number) {
    if (this.state) {
      const { options, position, busy } = this.state;
      const from = position ? { label: 'My location', point: new GeoPoint(position.lat, position.lon) } : this.state.from;
      this.state = { ...this.state, mode, picked: mode, step: 0, awaySince: undefined, route: options?.[mode] };
      if (mode === 'drive' && at !== undefined && options && from && !busy && !options.drives) {
        this.state = { ...this.state, from };
        this.run(this.withDrive(options, from, at));
      }
    }
    await this.prefs.setString(key, mode);
  }

  chooseLot(drive: DriveRoute) {
    if (this.state?.options) this.state = { ...this.state, options: { ...this.state.options, drive }, route: drive };
  }

  /** The walk from the parked car. The way that the student chose for the next trip stays. */
  walkOn(to: WalkTarget, car: Fix) {
    this.stop();
    this.state = { to, mode: 'walk', picked: 'walk' };
    this.start({ label: 'Your car', point: new GeoPoint(car.lat, car.lon) }, car.at, true, car);
  }

  follow(following: boolean, lost = false) {
    if (this.state?.live && this.state.route) this.state = { ...this.state, following, lost, position: undefined, step: 0, awaySince: undefined, rough: false };
  }

  update(fix: Fix) {
    const s = this.state;
    if (!s?.following || !s.route || !s.from) return;
    // Too rough to tell the line from the next road.
    if (fix.accuracy > 100) {
      if (!s.rough) this.state = { ...s, rough: true };
      return;
    }
    if (!s.rough && !worthKeeping(s.position ?? null, fix)) return;
    const steps = s.route.steps;
    let step = s.step ?? 0;
    let nearest = distanceToLine(fix, steps[step]!.line);
    for (let i = step + 1; i < steps.length; i++) {
      // Nobody is on a bus that has not come yet, though the walk to it can be along its road.
      if (steps[i]!.departs !== undefined && fix.at < steps[i]!.departs! - 60_000) break;
      const distance = distanceToLine(fix, steps[i]!.line);
      if (distance + 3 < nearest) {
        nearest = distance;
        step = i;
      }
    }
    const { color, line } = steps[step]!;
    const riding = color !== undefined;
    const [lon, lat] = line[line.length - 1]!;
    // A bus can pass the door before it stops.
    const passing = riding && step < steps.length - 1 && metres(fix, { lat, lon }) > 40;
    if (!passing && fix.accuracy <= 50 && metres(fix, s.to.point) <= Math.max(20, Math.min(40, fix.accuracy))) {
      this.stop();
      this.state = { to: s.to, mode: s.mode, arrived: true };
      return;
    }
    const whole = steps.flatMap((part) => part.line);
    const last = { lat: s.from.point.lat, lon: s.from.point.lon, at: s.route.leave };
    const away = riding ? distanceToLine(fix, whole) > rideOffMetres : replan(last, fix, whole).offRoute;
    const awaySince = away ? (s.awaySince ?? fix.at) : undefined;
    if (!s.busy && away && (!riding || fix.at - awaySince! >= rideOffMs)) {
      this.start({ label: 'My location', point: new GeoPoint(fix.lat, fix.lon) }, fix.at, true, fix);
      return;
    }
    this.state = { ...s, position: fix, step, awaySince, rough: false };
  }

  start(from: Start, at: number, live = false, reroute?: Fix) {
    if (!this.state) return;
    const work = (plan ??= loadPlanner())(endpoint(from), endpoint(this.state.to), at);
    this.state = { to: this.state.to, from, mode: this.state.mode, picked: this.state.picked, live,
      following: !!reroute, position: reroute, route: reroute ? this.state.route : undefined };
    this.run(reroute ? work : this.withDrive(work, from, at), reroute);
  }

  /** Adds the drive to the other ways, where it is wanted. */
  private *withDrive(others: Options | ReturnType<Planner>, from: Start, at: number): Generator<Options | Promise<unknown> | undefined, Options> {
    const options = 'next' in others ? yield* others : others;
    if (!this.planDrive || !this.drives(options)) return options;
    yield options;
    const { to } = this.state!;
    try {
      const drives = yield* this.planDrive({ from: endpoint(from), to: endpoint(to), leave: at, until: to.until });
      return { ...options, drives, drive: drives.kind === 'ready' ? drives.routes[0] : undefined };
    } catch {
      this.state = { ...this.state!, driveFailed: true };
      return options;
    }
  }

  private run(work: Generator<Options | Promise<unknown> | undefined, Options>, reroute?: Fix) {
    this.stop();
    const { turn } = this;
    this.state = { ...this.state!, busy: true, driveFailed: false };
    const run = () => {
      const until = performance.now() + 6;
      while (this.state && turn === this.turn) {
        const { value, done } = work.next();
        if (value && 'then' in value) {
          void value.then(run, run);
          return;
        }
        if (value && (done || !reroute)) {
          const mode = done ? this.modeFor(value, !!reroute) : this.state.mode;
          this.state = { ...this.state, options: value, mode, busy: !done, route: value[mode], step: 0, awaySince: undefined,
            following: !!this.state.following && !!value[mode] };
        }
        if (done) return;
        if (performance.now() >= until) {
          this.timer = setTimeout(run, 0);
          return;
        }
      }
    };
    this.timer = setTimeout(run, 0);
  }
}
