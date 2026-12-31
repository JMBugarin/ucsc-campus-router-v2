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
export type Mode = 'walk' | 'bus';
type Session = {
  to: WalkTarget;
  from?: WalkTarget;
  options?: Options;
  busy?: boolean;
  mode: Mode;
  route?: Route;
};

export class Directions extends Store<Session | null> {
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    super(null);
  }

  close() {
    clearTimeout(this.timer);
    this.state = null;
  }

  open(to: WalkTarget, mode: Mode = 'walk') {
    this.close();
    this.state = { to, mode };
  }

  choose(mode: Mode) {
    if (this.state) this.state = { ...this.state, mode, route: this.state.options?.[mode] };
  }

  start(from: WalkTarget, at: number) {
    if (!this.state) return;
    clearTimeout(this.timer);
    const work = (plan ??= loadPlanner())(endpoint(from), endpoint(this.state.to), at);
    this.state = { to: this.state.to, from, mode: this.state.mode, busy: true };
    const run = () => {
      const until = performance.now() + 6;
      while (this.state) {
        const { value: options, done } = work.next();
        if (options) {
          const mode = this.state.mode;
          this.state = { ...this.state, options, busy: !done, route: options[mode] };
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
