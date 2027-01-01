import { GeoPoint } from '@/lib/campus/geo';
import { distanceToLine, drivingHeading, metres, OFF_ROUTE_M, replan, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import type { Prefs } from '@/lib/storage/prefs';
import type { DriveRoute } from '../../../../web/src/routing/drive-types';
import type { Planner, Options, Route, Step } from '../../../../web/src/routing/itinerary';
import { Store } from '@/lib/store';
import type { PlanDrive } from '@/features/driving/drives';
import type { BikePlanner } from '../../../../web/src/routing/bike-types';
import { endpoint, type WalkTarget } from './directions';

export function loadPlanner(): Planner {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings
  return require('../../../../web/src/routing/phone').createPlanner({
    campus: () => require('../../../../web/public/data/graph.json'),
    town: () => require('../../../../web/public/data/town.json'),
    metro: () => require('../../../../web/public/data/metro.json'),
  });
}

export function loadBikePlanner(): BikePlanner {
  /* eslint-disable @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings */
  return require('../../../../web/src/routing/bike').createBikePlanner({
    bike: () => require('../../../../web/public/data/bike.json'),
    campus: () => require('../../../../web/public/data/graph.json'),
    town: () => require('../../../../web/public/data/town.json'),
    racks: () => require('../../../assets/data/bikes.json').racks,
  });
  /* eslint-enable @typescript-eslint/no-require-imports */
}

let plan: Planner | undefined;
let planBike: BikePlanner | undefined;
export type Mode = keyof Pick<Options, 'walk' | 'bus' | 'drive' | 'bike'>;
export const modes: readonly Mode[] = ['walk', 'bus', 'drive', 'bike'];
const key = 'directions_mode';
const noRackKey = 'no_rack_notice_off';
/** Parking rules, traffic and the next bus can be others after this time. */
const staleMs = 5 * 60_000;
/** A bus takes other roads for a while. A new plan would start from the road and lose the ride. */
const rideOffMetres = 150;
const rideOffMs = 20_000;
/** So near the stop where the ride ends, the student can have left the bus. */
const stopMetres = 35;

const routeOf = (options: Options, mode: Mode): Route | undefined => options[mode] ?? undefined;
const near = ({ walk }: Options) => walk !== undefined && walk.arrive - walk.leave < 300_000;

export function initialMode(preferred: Mode, options: Options): Mode {
  if (near(options)) return 'walk';
  return [preferred, ...modes].find((mode) => options[mode]) ?? (options.drives ? 'drive' : 'walk');
}
/** [rough] is a position that can be some hundred metres off. */
export type Start = WalkTarget & { rough?: boolean; heading?: number | null; speed?: number | null; accuracy?: number };
const locationStart = ({ lat, lon, accuracy, heading, speed }: Fix): Start => ({
  label: 'My location', point: new GeoPoint(lat, lon), accuracy, heading, speed,
});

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
  /** The lot that the student chose, which a newer plan keeps. */
  lot?: string;
  live?: boolean;
  following?: boolean;
  position?: Fix;
  step?: number;
  /** Since when the bus has been off its line. */
  awaySince?: number;
  /** The bus of this step came to the stop where the ride ends. */
  atStop?: boolean;
  /** The phone knows its position too roughly to follow the route. */
  rough?: boolean;
  arrived?: boolean;
  lost?: boolean;
};

export class Directions extends Store<Session | null> {
  private timer?: ReturnType<typeof setTimeout>;
  /** Goes up with each plan and when one is no longer needed, so that a file that loads late counts for nothing. */
  private turn = 0;
  private latestAt = 0;
  /** The plan that runs has no drive, because it goes on with a route on foot or by bus. */
  private again = false;
  /** The plan that runs takes the place of one that is on the screen. */
  private quiet = false;
  private plannedAt = 0;

  constructor(private readonly prefs: Prefs, private readonly planDrive?: PlanDrive) {
    super(null);
  }

  private stop() {
    this.turn++;
    this.quiet = false;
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
    // Without a lot, Drive says why.
    if (picked && (options[picked] || (picked === 'drive' && options.drives))) return picked;
    return again && options[mode] ? mode : initialMode(this.saved(), options);
  }

  get warnsNoRack(): boolean {
    return this.prefs.getString(noRackKey) === null;
  }

  async stopNoRackWarning(): Promise<void> {
    await this.prefs.setString(noRackKey, 'off');
  }

  /** The roads load only for somebody who drives, or who has no other way. */
  private drives(options: Options): boolean {
    const { picked, options: before } = this.state!;
    if (before?.drives) return true;
    if (picked === 'drive') return true;
    return !near(options) && ((picked ?? this.saved()) === 'drive' || (!options.walk && !options.bus));
  }

  private bikes(options: Options): boolean {
    const { picked, options: before } = this.state!;
    if (picked === 'bike' || before?.bike !== undefined) return true;
    return !near(options) && (picked ?? this.saved()) === 'bike';
  }

  /** [at] is when a drive or a ride would leave that has no plan yet. */
  async choose(mode: Mode, at?: number) {
    // While a new plan is made on the way, the old route stays until the plan has this mode.
    const chosen = { mode, picked: mode };
    const position = this.state?.position;
    const from = position ? locationStart(position) : this.state?.from;
    if (this.state?.options) {
      const { options, busy, live } = this.state;
      this.state = { ...this.state, ...chosen, step: 0, awaySince: undefined, atStop: false, route: routeOf(options, mode) };
      if (mode === 'drive' || mode === 'bike') {
        // These are plans of their own, which GO begins.
        this.state = { ...this.state, following: false };
        if (at !== undefined && from && position) this.start(from, at, live);
        else if (at !== undefined && from && !busy && (mode === 'drive' ? !options.drives : options.bike === undefined)) this.run(this.withMore(options, from, at));
      }
    } else if (this.state) {
      const { busy, live } = this.state;
      this.state = { ...this.state, ...chosen };
      if ((mode === 'drive' || mode === 'bike') && at !== undefined && from && busy && this.again) this.start(from, at, live);
    }
    await this.prefs.setString(key, mode);
  }

  chooseLot(drive: DriveRoute) {
    if (this.state?.options) this.state = { ...this.state, options: { ...this.state.options, drive }, route: drive, lot: drive.lot.id };
  }

  /** The walk from the lot. The way that the student chose for the next trip stays. */
  walkOn(to: WalkTarget, car: Fix) {
    this.stop();
    this.state = { to, mode: 'walk', picked: 'walk' };
    this.latestAt = car.at;
    this.start(locationStart(car), car.at, true, car);
  }

  /** The end of a drive to a place with no walk from the car. */
  arrive(to: WalkTarget) {
    this.stop();
    this.state = { to, mode: 'drive', arrived: true };
  }

  follow(following: boolean, lost = false) {
    if (!this.state || (following && !(this.state.live && this.state.route))) return;
    if (this.quiet) this.stop();
    this.latestAt = 0;
    this.state = { ...this.state, following, lost, position: undefined, step: 0, awaySince: undefined, atStop: false, rough: false };
  }

  update(fix: Fix) {
    const s = this.state;
    if (!s?.following || !s.route || !s.from || fix.at < this.latestAt) return;
    this.latestAt = fix.at;
    // Too rough to tell the line from the next road.
    if (fix.accuracy > 100) {
      if (!s.rough) this.state = { ...s, rough: true };
      return;
    }
    if (!s.rough && !worthKeeping(s.position ?? null, fix)) return;
    const steps = s.route.steps;
    const byBus = s.mode !== 'bike';
    let step = s.step ?? 0;
    let nearest = distanceToLine(fix, steps[step]!.line);
    const endOf = ({ line }: Step) => ({ lat: line[line.length - 1]![1], lon: line[line.length - 1]![0] });
    const stopReached = (at: number) => (at === s.step && !!s.atStop) || metres(fix, endOf(steps[at]!)) <= stopMetres;
    let slept = false;
    for (let i = step + 1; i < steps.length; i++) {
      // Nobody is on a bus that has not come yet, though the walk to it can be along its road.
      if (steps[i]!.departs !== undefined && fix.at < steps[i]!.departs! - 60_000) break;
      // A ride ends at its stop, or for a phone that slept there, on the walk after it once the bus is due.
      const { color: ride, arrives } = steps[i - 1]!;
      if (ride && byBus && !stopReached(i - 1)) {
        if (arrives === undefined || fix.at < arrives) break;
        slept = true;
      }
      const distance = distanceToLine(fix, steps[i]!.line);
      if (slept && distance > OFF_ROUTE_M) continue;
      if (distance + 3 < nearest) {
        nearest = distance;
        step = i;
      }
    }
    const aboard = steps[step]!.color !== undefined;
    const riding = aboard && byBus;
    const atStop = riding && stopReached(step);
    // A bus can pass the door before it stops, and a bike on the way to its rack.
    const passing = aboard && step < steps.length - 1 && metres(fix, endOf(steps[step]!)) > 40;
    if (!passing && fix.accuracy <= 50 && metres(fix, s.to.point) <= Math.max(20, Math.min(40, fix.accuracy))) {
      this.stop();
      this.state = { to: s.to, mode: s.mode, arrived: true };
      return;
    }
    const whole = steps.flatMap((part) => part.line);
    const last = { lat: s.from.point.lat, lon: s.from.point.lon, at: s.route.leave };
    const away = riding ? nearest > rideOffMetres : replan(last, fix, whole).offRoute;
    const awaySince = away ? (s.awaySince ?? fix.at) : undefined;
    if (!s.busy && away && (!riding || fix.at - awaySince! >= rideOffMs)) {
      // The bike stays at its rack.
      if (s.mode === 'bike' && !aboard) this.state = { ...s, mode: 'walk', picked: 'walk' };
      this.start(locationStart(fix), fix.at, true, fix);
      return;
    }
    this.state = { ...s, position: fix, step, awaySince, atStop, rough: false };
  }

  start(from: Start, at: number, live = false, reroute?: Fix) {
    if (!this.state) return;
    this.plannedAt = at;
    const { mode, to } = this.state;
    const work = reroute && mode === 'bike' ? this.onlyBike(from, to, at) : (plan ??= loadPlanner())(endpoint(from), endpoint(to), at);
    this.state = { to, from, mode, picked: this.state.picked, live,
      following: !!reroute, position: reroute, route: reroute ? this.state.route : undefined };
    this.run(reroute ? work : this.withMore(work, from, at), reroute);
  }

  /** Whether the times on the screen are no longer true at [at]. */
  stale(at: number): boolean {
    const s = this.state;
    if (!s?.options || !s.from || s.busy || s.following || this.quiet) return false;
    return this.left(at) || at - this.plannedAt >= staleMs;
  }

  /** Whether the bus trip on the screen had to start before [at]. */
  left(at: number): boolean {
    const s = this.state;
    return s?.mode === 'bus' && !s.following && !!s.route && at > s.route.leave;
  }

  /** Begins the route on the screen, or looks for the next bus when it is too late for this one. */
  go(at: number) {
    if (this.left(at)) this.refresh(at);
    else this.follow(true);
  }

  /** Plans the same trip again for [at], with the old plan on the screen until the new one is there. */
  refresh(at: number, from = this.state?.from) {
    if (!this.stale(at) || !from) return;
    this.plannedAt = at;
    const work = (plan ??= loadPlanner())(endpoint(from), endpoint(this.state!.to), at);
    this.run(this.withMore(work, from, at), undefined, from);
  }

  private *onlyBike(from: Start, to: WalkTarget, at: number): Generator<Options | undefined, Options> {
    const bike = yield* (planBike ??= loadBikePlanner())(endpoint(from), endpoint(to), at);
    return bike ? { bike } : yield* (plan ??= loadPlanner())(endpoint(from), endpoint(to), at);
  }

  /** Adds the ride by bike and the drive to the other ways, where they are wanted. */
  private *withMore(others: Options | ReturnType<Planner>, from: Start, at: number): Generator<Options | Promise<unknown> | undefined, Options> {
    let options = 'next' in others ? yield* others : others;
    const { to } = this.state!;
    if (options.bike === undefined && this.bikes(options)) {
      yield options;
      options = { ...options, bike: yield* (planBike ??= loadBikePlanner())(endpoint(from), endpoint(to), at) };
    }
    if (!this.planDrive || options.drives || !this.drives(options)) return options;
    yield options;
    try {
      const drives = yield* this.planDrive({ from: endpoint(from), to: endpoint(to), leave: at, until: to.until, accuracy: from.accuracy, heading: drivingHeading(from.heading, from.speed) });
      return { ...options, drives, drive: drives.kind === 'ready' ? (drives.routes.find(({ lot }) => lot.id === this.state!.lot) ?? drives.routes[0]) : undefined };
    } catch {
      const before = this.state!.options;
      if (this.quiet && before?.drives) return { ...options, drives: before.drives, drive: before.drive };
      this.state = { ...this.state!, driveFailed: true };
      return options;
    }
  }

  private run(work: Generator<Options | Promise<unknown> | undefined, Options>, reroute?: Fix, quietFrom?: Start) {
    this.stop();
    this.again = reroute !== undefined;
    this.quiet = quietFrom !== undefined;
    const { turn } = this;
    if (!quietFrom) this.state = { ...this.state!, busy: true, driveFailed: false };
    const run = () => {
      const until = performance.now() + 6;
      while (this.state && turn === this.turn) {
        const { value, done } = work.next();
        if (value && 'then' in value) {
          void value.then(run, run);
          return;
        }
        if (value && (done || !(reroute || quietFrom))) {
          const mode = done ? this.modeFor(value, !!(reroute || quietFrom)) : this.state.mode;
          if (done) this.quiet = false;
          this.state = { ...this.state, from: quietFrom ?? this.state.from, options: value, mode, busy: !done, route: routeOf(value, mode), step: 0, awaySince: undefined, atStop: false,
            following: !!this.state.following && !!routeOf(value, mode) };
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
