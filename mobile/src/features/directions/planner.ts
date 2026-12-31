import { GeoPoint } from '@/lib/campus/geo';
import { distanceToLine, metres, OFF_ROUTE_M, replan, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import type { Prefs } from '@/lib/storage/prefs';
import type { Planner, Options, Route, Step } from '../../../../web/src/routing/itinerary';
import { Store } from '@/lib/store';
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
export type Mode = keyof Pick<Options, 'walk' | 'bus'>;
export const modes: readonly Mode[] = ['walk', 'bus'];
const key = 'directions_mode';
/** A bus takes other roads for a while. A new plan would start from the road and lose the ride. */
const rideOffMetres = 150;
const rideOffMs = 20_000;
/** So near the stop where the ride ends, the student can have left the bus. */
const stopMetres = 35;

export function initialMode(preferred: Mode, options: Options): Mode {
  const { walk } = options;
  if (walk && walk.arrive - walk.leave < 300_000) return 'walk';
  if (options[preferred]) return preferred;
  return walk || !options.bus ? 'walk' : 'bus';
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
  /** The bus of this step came to the stop where the ride ends. */
  atStop?: boolean;
  /** The phone knows its position too roughly to follow the route. */
  rough?: boolean;
  arrived?: boolean;
  lost?: boolean;
};

export class Directions extends Store<Session | null> {
  private timer?: ReturnType<typeof setTimeout>;
  private latestAt = 0;

  constructor(private readonly prefs: Prefs) {
    super(null);
  }

  close() {
    clearTimeout(this.timer);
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
    clearTimeout(this.timer);
    const { to, picked } = this.state;
    this.state = { to, picked, mode: picked ?? this.saved(), choosing: true };
  }

  /** The way to show for a new plan. [again] is a plan for the rest of a route that the student follows. */
  private modeFor(options: Options, again: boolean): Mode {
    const { mode, picked } = this.state!;
    if (picked && options[picked]) return picked;
    return again && options[mode] ? mode : initialMode(this.saved(), options);
  }

  async choose(mode: Mode) {
    // While a new plan is made on the way, the old route stays until the plan has this mode.
    const chosen = { mode, picked: mode };
    if (this.state?.options) this.state = { ...this.state, ...chosen, step: 0, awaySince: undefined, atStop: false, route: this.state.options[mode] };
    else if (this.state) this.state = { ...this.state, ...chosen };
    await this.prefs.setString(key, mode);
  }

  follow(following: boolean, lost = false) {
    if (!this.state || (following && !(this.state.live && this.state.route))) return;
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
      if (ride && !stopReached(i - 1)) {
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
    const riding = steps[step]!.color !== undefined;
    const atStop = riding && stopReached(step);
    // A bus can pass the door before it stops.
    const passing = riding && step < steps.length - 1 && metres(fix, endOf(steps[step]!)) > 40;
    if (!passing && fix.accuracy <= 50 && metres(fix, s.to.point) <= Math.max(20, Math.min(40, fix.accuracy))) {
      clearTimeout(this.timer);
      this.state = { to: s.to, mode: s.mode, arrived: true };
      return;
    }
    const whole = steps.flatMap((part) => part.line);
    const last = { lat: s.from.point.lat, lon: s.from.point.lon, at: s.route.leave };
    const away = riding ? nearest > rideOffMetres : replan(last, fix, whole).offRoute;
    const awaySince = away ? (s.awaySince ?? fix.at) : undefined;
    if (!s.busy && away && (!riding || fix.at - awaySince! >= rideOffMs)) {
      this.start({ label: 'My location', point: new GeoPoint(fix.lat, fix.lon) }, fix.at, true, fix);
      return;
    }
    this.state = { ...s, position: fix, step, awaySince, atStop, rough: false };
  }

  start(from: Start, at: number, live = false, reroute?: Fix) {
    if (!this.state) return;
    clearTimeout(this.timer);
    const work = (plan ??= loadPlanner())(endpoint(from), endpoint(this.state.to), at);
    this.state = { to: this.state.to, from, mode: this.state.mode, picked: this.state.picked, busy: true, live,
      following: !!reroute, position: reroute, route: reroute ? this.state.route : undefined };
    const run = () => {
      const until = performance.now() + 6;
      while (this.state) {
        const { value: options, done } = work.next();
        if (options && (done || !reroute)) {
          const mode = done ? this.modeFor(options, !!reroute) : this.state.mode;
          this.state = { ...this.state, options, mode, busy: !done, route: options[mode], step: 0, awaySince: undefined, atStop: false,
            following: !!this.state.following && !!options[mode] };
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
