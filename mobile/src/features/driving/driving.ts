import { drivingHeading, metres, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import { spokenDistance } from '../../../../web/src/routing/distances';
import type { DriveRoute, DriveStep } from '../../../../web/src/routing/drive-types';
import { arrivalText } from '../../../../web/src/routing/stay';
import { endpoint, type WalkTarget } from '@/features/directions/directions';
import { PrefTypeError, type Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { finish, type PlanDrive, type RuleOf } from './drives';
import { angleBetween, callsAt, moveOn, nextStep, secondsLeft, trackOf, type Spot, type Track } from './progress';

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
/** Faster than any car here, in metres a second. */
const topSpeed = 50;
/** A car that moved and gives no position for this long may be past its next turn. */
const silentMs = 10_000;
/** Only a position this good can tell a lot from the road beside it. */
const sharpMetres = 30;
/** A car this slow, in metres a second, may be in its lot, and one this slow may have parked. */
const slowSpeed = 5;
const stillSpeed = 2;
/** In the lot: this close to its middle on the line, or off the line. */
const middleMetres = 25;
const insideMetres = 40;
const endMetres = 10;
const insideMs = 3000;
/** Parked near the middle of the lot: off the line, or on it, where it can also be a light. */
const besideMs = 30_000;
const standingMs = 90_000;

/** Whether no car gets from [a] to [b] in the time between them. */
const impossible = (a: Fix, b: Fix) => metres(a, b) > (topSpeed * Math.max(0, b.at - a.at)) / 1000 + a.accuracy + b.accuracy + 30;

export type Voice = { say: (text: string) => void; hush: () => void };

export type DrivingState = {
  id: number;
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
  /** Where the car was when it came into its lot. */
  arrived?: Fix;
};

/** Whether to drive there: this person may park, only the sign knows, or the lot itself is the destination and open. */
export const canDriveTo = ({ allowed, parking, walk }: DriveRoute) => allowed || parking.kind === 'unknown' || (walk.length === 0 && parking.kind !== 'closed');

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
  /** When the last good position was, how fast the car was then, and when it last moved. */
  private heard = 0;
  private speed = 0;
  /** A position that no car could have reached, which counts once a second one agrees. */
  private jump?: Fix;
  private paused = false;
  /** Since when each sign of a parked car has held without a gap. */
  private signs: { inside?: number; beside?: number; standing?: number } = {};
  /** The kinds of parking that the voice has told for this lot. */
  private kinds = new Set<string>();
  /** Whether this person could park at the lot when the route was made. */
  private fits = false;
  private offSince?: number;
  private triedAt = -Infinity;
  /** Goes up with each drive and each end, so that a late plan counts for nothing. */
  private turn = 0;
  /** What the voice has said of the next step, and whether it said the one after it too. */
  private told = { step: -1, early: false, now: false, both: false };

  constructor(prefs: Prefs, private readonly plan: PlanDrive, private readonly voice: Voice, private readonly rule: RuleOf, private readonly clock = Date.now) {
    super(null);
    this.muted = new Muted(prefs);
  }

  begin(to: WalkTarget, route: DriveRoute) {
    this.turn++;
    this.triedAt = -Infinity;
    this.paused = false;
    this.heard = 0;
    this.speed = 0;
    this.jump = undefined;
    this.take(to, route);
    this.judge(undefined, null);
    if (canDriveTo(this.state!.route)) this.say(this.first());
  }

  end() {
    this.voice.hush();
    this.finish();
  }

  /** Ends at the lot, and lets the voice say so to the end. */
  finish() {
    this.turn++;
    this.state = null;
  }

  /** The app went away: no plan, no voice and no turn until a new position. */
  pause() {
    if (!this.state) return;
    this.turn++;
    this.paused = true;
    this.jump = undefined;
    this.signs = {};
    this.triedAt = -Infinity;
    this.voice.hush();
    this.state = { ...this.state, busy: false, lost: true };
  }

  resume() {
    // What the voice was about to say may never have been heard.
    if (this.paused) this.told = { step: -1, early: false, now: false, both: false };
    this.paused = false;
  }

  /** What time alone changes: a silent phone and the rule of the lot. */
  tick(now: number) {
    const s = this.state;
    if (!s || this.paused || s.arrived) return;
    if (!s.lost && this.speed > 2 && now - this.heard > silentMs) return this.lose();
    const parked = now + secondsLeft(this.track, this.along) * 1000;
    if (parked > s.parked) {
      this.state = { ...s, parked, arrive: parked + (s.route.arrive - s.route.parked) };
      this.judge(s.route.allowed ? s.fix : undefined, null);
    }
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
    if (!s || this.paused || s.arrived || fix.at <= this.heard) return;
    if (fix.accuracy > roughMetres) {
      if (!s.lost) this.lose();
      return;
    }
    const { track } = this;
    const [lon, lat] = track.points[0]!;
    // Since the plan the car may have moved some way already.
    const before = s.fix ?? { lat, lon, accuracy: 500, heading: null, at: fix.at };
    if (impossible(before, fix) && (!this.jump || fix.at <= this.jump.at || impossible(this.jump, fix))) {
      this.jump = fix;
      return;
    }
    const jumped = this.jump !== undefined && impossible(before, fix);
    this.jump = undefined;
    if (!s.lost && !worthKeeping(s.fix ?? null, fix)) return;
    if (s.lost || fix.at - this.heard > 20_000) this.signs = {};
    this.heard = fix.at;
    const seconds = s.fix ? Math.max(1, (fix.at - s.fix.at) / 1000) : 1;
    const speed = (this.speed = fix.speed != null && fix.speed >= 0 ? fix.speed : s.fix ? metres(s.fix, fix) / seconds : 0);
    const lotDistance = metres(fix, { lat: s.route.lot.lat, lon: s.route.lot.lng });
    const heading = drivingHeading(fix.heading, speed);
    const spot = moveOn(track, fix, this.along, s.fix ? speed * seconds : 0, heading, !s.fix || jumped || this.offSince !== undefined || seconds > silentMs / 1000);
    const off = spot === null || spot.off > Math.max(offMetres, Math.min(80, fix.accuracy)) || (heading !== null && angleBetween(heading, spot.bearing) > 120);
    const parkedNow = this.hasParked(fix, speed, lotDistance, spot);
    if (off) {
      this.offSince ??= fix.at;
      const car = { lat: fix.lat, lon: fix.lon, bearing: heading ?? s.car?.bearing ?? 0 };
      const near = s.near && lotDistance <= leftMetres;
      const arrived = parkedNow ? fix : undefined;
      this.state = { ...s, fix, car, near, lost: false, arrived };
      if (arrived) return;
      if (fix.at - this.offSince >= offMs && !near && !s.busy && this.clock() - this.triedAt >= retryMs) void this.again(fix, heading);
      return;
    }
    this.offSince = undefined;
    // A position jumps back and forth by some metres, and no turn comes twice for that.
    const back = this.along - spot.along;
    const along = (this.along = back > 0 && back < 40 ? this.along : spot.along);
    const step = nextStep(track, along);
    const toNext = Math.max(0, track.starts[step]! - along);
    const left = Math.max(0, track.length - along);
    const parked = this.clock() + secondsLeft(track, along) * 1000;
    const near = left <= nearMetres;
    this.state = {
      ...s, fix, near, left, toNext, parked, lost: false, next: track.steps[step]!,
      car: { lat: spot.lat, lon: spot.lon, bearing: spot.bearing },
      arrive: parked + (s.route.arrive - s.route.parked),
    };
    this.judge(fix, heading);
    if (!this.state.busy && canDriveTo(this.state.route)) this.tell(nextStep(track, along), toNext, speed);
    if (!this.state.busy && parkedNow) this.state = { ...this.state, arrived: fix };
  }

  /** Whether the car is in its lot. One position, a fast one or silence never tells. */
  private hasParked(fix: Fix, speed: number, lotDistance: number, spot: Spot | null): boolean {
    const { points, length } = this.track;
    const { lot } = this.state!.route;
    const [lon, lat] = points.at(-1)!;
    const aside = spot === null || spot.off > Math.max(15, fix.accuracy);
    const atEnd = spot !== null && length - spot.along <= endMetres;
    const pastEnd = atEnd && aside && lotDistance < metres({ lat, lon }, { lat: lot.lat, lon: lot.lng }) - endMetres;
    const inside = lotDistance <= (aside || atEnd ? insideMetres : middleMetres) || pastEnd;
    const sharp = fix.accuracy <= sharpMetres;
    const still = sharp && speed <= stillSpeed && lotDistance <= nearMetres;
    const since = (holds: boolean, before?: number) => (holds ? (before ?? fix.at) : undefined);
    const signs = (this.signs = {
      inside: since(sharp && speed < slowSpeed && inside, this.signs.inside),
      beside: since(still && aside, this.signs.beside),
      standing: since(still, this.signs.standing),
    });
    const held = (from: number | undefined, ms: number) => from !== undefined && fix.at - from >= ms;
    return held(signs.inside, insideMs) || held(signs.beside, besideMs) || held(signs.standing, standingMs);
  }

  /** Keeps the rule of the lot true for when the car comes there, and looks for another lot when it no longer fits. */
  private judge(fix: Fix | undefined, heading: number | null) {
    const s = this.state!;
    const { route } = s;
    const rule = this.rule(route.lot, s.parked, s.to.until);
    const { kind, label, detail } = rule.parking;
    if (rule.allowed !== route.allowed || kind !== route.parking.kind || label !== route.parking.label || detail !== route.parking.detail) {
      const drive = [...route.drive.slice(0, -1), { ...route.drive.at(-1)!, text: arrivalText(route.lot, rule) }];
      this.track = { ...this.track, steps: drive };
      const next = drive[route.drive.indexOf(s.next)] ?? s.next;
      this.state = { ...s, route: { ...route, ...rule, drive }, next };
      if (!this.kinds.has(kind)) this.say(`${route.lot.name}: ${label}.`);
      this.kinds.add(kind);
    }
    if (fix && !rule.allowed && this.fits && route.walk.length > 0 && !s.busy && this.clock() - this.triedAt >= retryMs) void this.again(fix, heading, true);
  }

  private take(to: WalkTarget, route: DriveRoute, same = false, id = this.turn) {
    this.fits = route.allowed;
    if (!same) this.kinds.clear();
    this.kinds.add(route.parking.kind);
    const delay = this.clock() - route.leave;
    this.track = trackOf(route);
    this.along = 0;
    this.offSince = undefined;
    if (!same) this.signs = {};
    this.told = { step: -1, early: false, now: false, both: false };
    const next = nextStep(this.track, 0);
    this.state = {
      id, to, route, next: route.drive[next]!, toNext: this.track.starts[next]!, left: this.track.length,
      parked: route.parked + delay, arrive: route.arrive + delay, near: false, busy: false, lost: false,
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

  /** A new way from where the car is, to the same lot while that fits, else to [another]. */
  private async again(fix: Fix, heading: number | null, another = false) {
    const { to, route } = this.state!;
    const { fits } = this;
    const turn = this.turn;
    this.triedAt = this.clock();
    this.state = { ...this.state!, busy: true };
    let found: DriveRoute | undefined;
    let exhausted = false;
    try {
      const first = async (lot?: string) => {
        const plan = await finish(
          this.plan({
            from: { name: 'My location', lat: fix.lat, lon: fix.lon }, to: endpoint(to),
            leave: this.clock(), until: to.until, lot, heading, accuracy: fix.accuracy, enRoute: true,
          }),
          () => turn === this.turn,
        );
        if (turn !== this.turn || !plan) return;
        if (plan.kind !== 'ready') {
          exhausted = !lot && plan.kind === 'none' && !plan.current && !plan.partial;
          return;
        }
        for (const candidate of plan.routes) {
          const parked = this.clock() + (candidate.parked - candidate.leave);
          const rule = this.rule(candidate.lot, parked, to.until);
          if (!rule.allowed && candidate.walk.length > 0 && !(lot && !fits && rule.parking.kind === 'unknown')) continue;
          const drive = [...candidate.drive.slice(0, -1), { ...candidate.drive.at(-1)!, text: arrivalText(candidate.lot, rule) }];
          return { ...candidate, ...rule, drive };
        }
        exhausted = !lot;
      };
      if (!another) found = await first(route.lot.id);
      if (turn === this.turn && !found) {
        found = await first();
      }
    } catch {
      // The old route stays, and a later position tries again.
    }
    if (turn !== this.turn || !this.state) return;
    if (!found) {
      this.state = { ...this.state, busy: false };
      if (exhausted && !this.state.route.allowed && this.fits) {
        this.fits = false;
        this.say('No other lot fits your permit or stay.');
      }
      return;
    }
    const { fix: last, car } = this.state;
    this.take(to, found, found.lot.id === route.lot.id, this.state.id);
    this.state = { ...this.state, fix: last, car };
    this.say((found.lot.id === route.lot.id ? 'New route. ' : `New route to ${found.lot.name}. `) + this.first());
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
      const pay = this.state!.route.parking.kind === 'pay' ? ` ${this.state!.route.parking.label}.` : '';
      this.say(last ? `${text}.${pay}` : both ? `${text}, then ${small(then.text)}.` : `${text}.`);
    } else if (!this.told.early && toNext <= early) {
      this.told.early = true;
      this.say(`In ${spokenDistance(toNext)}, ${small(text)}.`);
    }
  }

  private say(text: string) {
    if (!this.muted.state && !this.paused) this.voice.say(text);
  }
}
