import { metres, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import { spokenDistance } from '../../../../web/src/routing/distances';
import type { DriveRoute, DriveStep } from '../../../../web/src/routing/drive-types';
import type { WalkTarget } from '@/features/directions/directions';
import { PrefTypeError, type Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { finish, type PlanDrive } from './drives';
import { angleBetween, callsAt, moveOn, nextStep, secondsLeft, trackOf, type Track } from './progress';

const mutedKey = 'drive_muted';
/** A car this far from the line, or going the other way, has left the route when it stays so for a few seconds. */
const offMetres = 45;
const offMs = 4000;
const retryMs = 20_000;
/** From here the lot is in view. */
const nearMetres = 120;
/** Somebody who gets this far from the lot looks for it again. */
const leftMetres = 350;
const roughMetres = 100;

export type Voice = { say: (text: string) => void; hush: () => void };

export type DrivingState = {
  to: WalkTarget;
  route: DriveRoute;
  /** The car on the line of the route, or beside it when it is off the route. */
  car?: { lat: number; lon: number; bearing: number };
  fix?: Fix;
  /** The next thing to do, and the metres to it. */
  next: DriveStep;
  toNext: number;
  /** Metres and arrival at the lot and at the place. */
  left: number;
  parked: number;
  arrive: number;
  near: boolean;
  /** A new route is on its way. */
  busy: boolean;
  /** The phone does not know where it is. */
  lost: boolean;
};

const small = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function storedMuted(prefs: Prefs): boolean {
  try {
    return prefs.getBool(mutedKey) ?? false;
  } catch (e) {
    if (e instanceof PrefTypeError) return false;
    throw e;
  }
}

/** Whether the voice is off, kept on this phone. */
export class Muted extends Store<boolean> {
  constructor(private readonly prefs: Prefs) {
    super(storedMuted(prefs));
  }

  async set(muted: boolean): Promise<void> {
    this.state = muted;
    await this.prefs.setBool(mutedKey, muted);
  }
}

/** A drive that somebody follows, from the start to the parked car. */
export class Driving extends Store<DrivingState | null> {
  readonly muted: Muted;
  private track!: Track;
  private along = 0;
  private offSince?: number;
  private triedAt = -Infinity;
  /** Goes up with each drive and each end, so that a late plan counts for nothing. */
  private turn = 0;
  /** What the voice has said of the next step, and whether it said the one after it too. */
  private told = { step: -1, early: false, now: false, both: false };

  constructor(prefs: Prefs, private readonly plan: PlanDrive, private readonly voice: Voice) {
    super(null);
    this.muted = new Muted(prefs);
  }

  begin(to: WalkTarget, route: DriveRoute) {
    this.turn++;
    this.triedAt = -Infinity;
    this.take(to, route);
    this.say(this.first());
  }

  end() {
    this.turn++;
    this.voice.hush();
    this.state = null;
  }

  /** Ends the drive and gives where the walk starts. */
  park(): Fix | null {
    const at = this.state?.fix ?? null;
    this.end();
    return at;
  }

  async mute(muted: boolean): Promise<void> {
    if (muted) this.voice.hush();
    await this.muted.set(muted);
  }

  lose() {
    if (this.state) this.state = { ...this.state, lost: true };
  }

  update(fix: Fix) {
    const s = this.state;
    if (!s) return;
    if (fix.accuracy > roughMetres) {
      if (!s.lost) this.lose();
      return;
    }
    if (!s.lost && !worthKeeping(s.fix ?? null, fix)) return;
    const { track } = this;
    const seconds = s.fix ? Math.max(1, (fix.at - s.fix.at) / 1000) : 1;
    const speed = Math.max(0, fix.speed ?? (s.fix ? metres(s.fix, fix) / seconds : 0));
    const heading = fix.heading !== null && fix.heading >= 0 && speed > 4 ? fix.heading : null;
    const spot = moveOn(track, fix, this.along, s.fix ? speed * seconds : 0, heading);
    const off = spot === null || spot.off > Math.max(offMetres, Math.min(80, fix.accuracy)) || (heading !== null && angleBetween(heading, spot.bearing) > 120);
    if (off) {
      this.offSince ??= fix.at;
      const car = { lat: fix.lat, lon: fix.lon, bearing: heading ?? s.car?.bearing ?? 0 };
      const near = s.near && metres(fix, { lat: s.route.lot.lat, lon: s.route.lot.lng }) <= leftMetres;
      this.state = { ...s, fix, car, near, lost: false };
      if (fix.at - this.offSince >= offMs && !near && !s.busy && fix.at - this.triedAt >= retryMs) void this.again(fix, heading);
      return;
    }
    this.offSince = undefined;
    // A position jumps back and forth by some metres, and no turn comes twice for that.
    const back = this.along - spot.along;
    const along = (this.along = back > 0 && back < 40 ? this.along : spot.along);
    const step = nextStep(track, along);
    const toNext = Math.max(0, track.starts[step]! - along);
    const left = Math.max(0, track.length - along);
    const parked = fix.at + secondsLeft(track, along) * 1000;
    const near = left <= nearMetres;
    this.state = {
      ...s, fix, near, left, toNext, parked, lost: false, next: track.steps[step]!,
      car: { lat: spot.lat, lon: spot.lon, bearing: spot.bearing },
      arrive: parked + (s.route.arrive - s.route.parked),
    };
    if (!s.busy) this.tell(step, toNext, speed);
  }

  private take(to: WalkTarget, route: DriveRoute) {
    this.track = trackOf(route);
    this.along = 0;
    this.offSince = undefined;
    this.told = { step: -1, early: false, now: false, both: false };
    const next = nextStep(this.track, 0);
    this.state = {
      to, route, next: route.drive[next]!, toNext: this.track.starts[next]!, left: this.track.length,
      parked: route.parked, arrive: route.arrive, near: false, busy: false, lost: false,
    };
  }

  /** What the voice says first, with a turn that comes at once. */
  private first(): string {
    const { steps, starts } = this.track;
    const [start, then] = steps;
    const both = then !== undefined && starts[1]! <= 50;
    if (both) this.told = { step: 1, early: true, now: true, both: false };
    return both ? `${start!.text}, then ${small(then.text)}.` : `${start!.text}.`;
  }

  /** A new way to the same lot from where the car is. */
  private async again(fix: Fix, heading: number | null) {
    const { to, route } = this.state!;
    const turn = this.turn;
    this.triedAt = fix.at;
    this.state = { ...this.state!, busy: true };
    let found: DriveRoute | undefined;
    try {
      const plan = await finish(
        this.plan({
          from: { name: 'My location', lat: fix.lat, lon: fix.lon }, to: { name: to.label, lat: to.point.lat, lon: to.point.lon },
          leave: fix.at, until: to.until, lot: route.lot.id, heading,
        }),
        () => turn === this.turn,
      );
      if (plan?.kind === 'ready') found = plan.routes[0];
    } catch {
      // The old route stays, and a later position tries again.
    }
    if (turn !== this.turn || !this.state) return;
    if (!found) {
      this.state = { ...this.state, busy: false };
      return;
    }
    const { fix: last, car } = this.state;
    this.take(to, found);
    this.state = { ...this.state, fix: last, car };
    this.say('New route. ' + this.first());
  }

  private tell(step: number, toNext: number, speed: number) {
    if (step === this.told.step + 1 && this.told.both) this.told = { step, early: true, now: true, both: false };
    if (this.told.step !== step) this.told = { step, early: false, now: false, both: false };
    const { early, now } = callsAt(speed);
    const { steps, starts } = this.track;
    const { text } = steps[step]!;
    const then = steps[step + 1];
    const last = then === undefined;
    if (!this.told.now && toNext <= now) {
      // There is no time to say a turn that comes right after this one.
      const both = !last && starts[step + 1]! - starts[step]! <= Math.max(50, speed * 4);
      this.told = { step, early: true, now: true, both };
      this.say(last ? `${text}. Tap I parked when you stop.` : both ? `${text}, then ${small(then.text)}.` : `${text}.`);
    } else if (!this.told.early && toNext <= early) {
      this.told.early = true;
      this.say(`In ${spokenDistance(toNext)}, ${small(text)}.`);
    }
  }

  private say(text: string) {
    if (!this.muted.state) this.voice.say(text);
  }
}
