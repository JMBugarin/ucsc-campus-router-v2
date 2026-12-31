import { GeoPoint } from '@/lib/campus/geo';
import { distanceToLine, metres, replan, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import type { Prefs } from '@/lib/storage/prefs';
import type { Planner, Options, Route } from '../../../../web/src/routing/itinerary';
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
  /** The phone knows its position too roughly to follow the route. */
  rough?: boolean;
  arrived?: boolean;
  lost?: boolean;
};

export class Directions extends Store<Session | null> {
  private timer?: ReturnType<typeof setTimeout>;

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
    if (this.state) this.state = { ...this.state, mode, picked: mode, step: 0, awaySince: undefined, route: this.state.options?.[mode] };
    await this.prefs.setString(key, mode);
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
      clearTimeout(this.timer);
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
          this.state = { ...this.state, options, mode, busy: !done, route: options[mode], step: 0, awaySince: undefined,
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
