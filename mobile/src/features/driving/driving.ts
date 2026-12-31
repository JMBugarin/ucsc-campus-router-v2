import { drivingHeading, metres, worthKeeping, type Fix } from '../../../../web/src/state/tracking';
import { spokenDistance } from '../../../../web/src/routing/distances';
import type { DriveRoute, DriveStep } from '../../../../web/src/routing/drive-types';
import { arrivalText } from '../../../../web/src/routing/stay';
import type { WalkTarget } from '@/features/directions/directions';
import { PrefTypeError, type Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { finish, type PlanDrive, type RuleOf } from './drives';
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
/** Faster than any car here, in metres a second. */
const topSpeed = 50;
/** A car that moved and gives no position for this long may be past its next turn. */
const silentMs = 10_000;
/** A car that stands this long at its lot has parked, or its driver has gone. */
const standingMs = 3 * 60_000;

/** Whether no car gets from [a] to [b] in the time between them. */
const impossible = (a: Fix, b: Fix) => metres(a, b) > (topSpeed * Math.max(0, b.at - a.at)) / 1000 + a.accuracy + b.accuracy + 30;

export const carPosition = (fix: Fix, now: number) => fix.at <= now && now - fix.at <= silentMs && fix.accuracy <= 50;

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
  /** The car has stood at its lot for some minutes, and nothing follows it any more. */
  stopped: boolean;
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
  /** When the last good position was, how fast the car was then, and when it last moved. */
  private heard = 0;
  private speed = 0;
  private standingSince?: number;
  /** A position that no car could have reached, which counts once a second one agrees. */
  private jump?: Fix;
  private paused = false;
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
    if (this.state!.route.allowed || this.state!.route.parking.kind === 'unknown') this.say(this.first());
  }

  end() {
    this.turn++;
    this.voice.hush();
    this.state = null;
  }

  /** Where the car is, when the phone knows it now. */
  recent(now: number): Fix | null {
    const s = this.state;
    return s?.fix && !s.lost && carPosition(s.fix, now) ? s.fix : null;
  }

  /** The app went away: no plan, no voice and no turn until a new position. */
  pause() {
    this.turn++;
    this.paused = true;
    this.triedAt = -Infinity;
    this.voice.hush();
    if (this.state) this.state = { ...this.state, busy: false, lost: !this.state.stopped };
  }

  resume() {
    // What the voice was about to say may never have been heard.
    if (this.paused) this.told = { step: -1, early: false, now: false, both: false };
    this.paused = false;
    if (this.state?.stopped) this.state = { ...this.state, stopped: false, lost: true };
    this.standingSince = undefined;
  }

  /** What time alone changes: a silent phone, the rule of the lot, and a car that stands there. */
  tick(now: number) {
    const s = this.state;
    if (!s || this.paused || s.stopped) return;
    if (this.standingSince === undefined && !s.lost && this.speed > 2 && now - this.heard > silentMs) return this.lose();
    if (!s.lost && this.standingSince !== undefined && now - this.standingSince >= standingMs) {
      this.state = { ...s, stopped: true };
      return;
    }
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
    this.standingSince = undefined;
    if (this.state) this.state = { ...this.state, lost: true };
  }

  update(fix: Fix) {
    const s = this.state;
    if (!s || this.paused || fix.at <= this.heard) return;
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
    this.heard = fix.at;
    const seconds = s.fix ? Math.max(1, (fix.at - s.fix.at) / 1000) : 1;
    const speed = (this.speed = Math.max(0, fix.speed ?? (s.fix ? metres(s.fix, fix) / seconds : 0)));
    const [endLon, endLat] = track.points.at(-1)!;
    const atEnd = fix.accuracy <= 20 && metres(fix, { lat: endLat, lon: endLon }) <= 15;
    const lotDistance = metres(fix, { lat: s.route.lot.lat, lon: s.route.lot.lng });
    const inLot = fix.accuracy <= 20 && (lotDistance <= 20 || (this.standingSince !== undefined && lotDistance <= nearMetres));
    if (!inLot && !atEnd) this.standingSince = undefined;
    else if (speed > 1 || !s.fix || metres(s.fix, fix) >= 3) this.standingSince = fix.at;
    else this.standingSince ??= fix.at;
    const heading = drivingHeading(fix.heading, speed);
    const spot = moveOn(track, fix, this.along, s.fix ? speed * seconds : 0, heading, !s.fix || jumped || this.offSince !== undefined || seconds > silentMs / 1000);
    const off = spot === null || spot.off > Math.max(offMetres, Math.min(80, fix.accuracy)) || (heading !== null && angleBetween(heading, spot.bearing) > 120);
    if (off) {
      this.offSince ??= fix.at;
      const car = { lat: fix.lat, lon: fix.lon, bearing: heading ?? s.car?.bearing ?? 0 };
      const near = inLot || (s.near && lotDistance <= leftMetres);
      this.state = { ...s, fix, car, near, lost: false };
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
    const near = inLot || left <= nearMetres;
    if (!inLot && left > 15) this.standingSince = undefined;
    this.state = {
      ...s, fix, near, left, toNext, parked, lost: false, next: track.steps[step]!,
      car: { lat: spot.lat, lon: spot.lon, bearing: spot.bearing },
      arrive: parked + (s.route.arrive - s.route.parked),
    };
    this.judge(fix, heading);
    if (!this.state.busy && (this.state.route.allowed || this.state.route.parking.kind === 'unknown')) this.tell(nextStep(track, along), toNext, speed);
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
    if (fix && !rule.allowed && this.fits && !s.busy && this.clock() - this.triedAt >= retryMs) void this.again(fix, heading, true);
  }

  private take(to: WalkTarget, route: DriveRoute, same = false) {
    this.fits = route.allowed;
    if (!same) this.kinds.clear();
    this.kinds.add(route.parking.kind);
    const delay = this.clock() - route.leave;
    this.standingSince = undefined;
    this.track = trackOf(route);
    this.along = 0;
    this.offSince = undefined;
    this.told = { step: -1, early: false, now: false, both: false };
    const next = nextStep(this.track, 0);
    this.state = {
      to, route, next: route.drive[next]!, toNext: this.track.starts[next]!, left: this.track.length,
      parked: route.parked + delay, arrive: route.arrive + delay, near: false, busy: false, lost: false, stopped: false,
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
            from: { name: 'My location', lat: fix.lat, lon: fix.lon }, to: { name: to.label, lat: to.point.lat, lon: to.point.lon },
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
          if (!rule.allowed && !(lot && !fits && rule.parking.kind === 'unknown')) continue;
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
    this.take(to, found, found.lot.id === route.lot.id);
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
      this.say(last ? `${text}.${pay} Tap I parked when you stop.` : both ? `${text}, then ${small(then.text)}.` : `${text}.`);
    } else if (!this.told.early && toNext <= early) {
      this.told.early = true;
      this.say(`In ${spokenDistance(toNext)}, ${small(text)}.`);
    }
  }

  private say(text: string) {
    if (!this.muted.state && !this.paused) this.voice.say(text);
  }
}
