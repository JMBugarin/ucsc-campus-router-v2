import { getRandomBytes } from 'expo-crypto';

import { dartDateTimeParse } from '@/lib/dart/date';
import { dartEncodeQueryComponent } from '@/lib/dart/num';
import { dartSubstring } from '@/lib/dart/string';
import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';
import { isoDate, pacificTime, utcDay } from '@/lib/time/pacific';

/** Where weekly pings go. Empty in builds that don't count usage, which hides the setting. */
export const activityUrl = process.env.EXPO_PUBLIC_ACTIVITY_URL ?? '';

export const weeksBack = 5;

const dayMs = 86_400_000;

/** The Monday that starts the America/Los_Angeles week holding [moment] (milliseconds since 1970). */
export function pacificWeek(moment: number): string {
  const p = pacificTime(moment);
  const day = utcDay(p.year, p.month, p.day);
  return isoDate(day.subtract((day.weekday - 1) * dayMs));
}

/** A random version 4 UUID. [randomBytes] is the phone's secure random source unless a test gives another. */
export function randomInstallId(randomBytes: (count: number) => Uint8Array = getRandomBytes): string {
  const b = Array.from(randomBytes(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}`;
}

export type Sent = 'ok' | 'rejected' | 'failed';

export interface ActivitySender {
  record(install: string, week: string): Promise<Sent>;
  withdraw(install: string): Promise<Sent>;
}

/** [url] with its query replaced by [params], as Dart's `Uri.replace(queryParameters:)` does. */
function withQuery(url: string, params: Record<string, string>): string {
  const hash = url.indexOf('#');
  const fragment = hash < 0 ? '' : url.substring(hash);
  const base = hash < 0 ? url : url.substring(0, hash);
  const question = base.indexOf('?');
  const query = Object.entries(params)
    .map(([k, v]) => `${dartEncodeQueryComponent(k)}=${dartEncodeQueryComponent(v)}`)
    .join('&');
  return `${question < 0 ? base : base.substring(0, question)}?${query}${fragment}`;
}

export class HttpActivitySender implements ActivitySender {
  /** The Flutter client allowed 10 s to connect and 15 s for the answer; fetch has one limit for both. */
  static readonly timeoutMs = 25_000;

  constructor(
    readonly url: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async send(method: string, url: string, body?: string): Promise<Sent> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), HttpActivitySender.timeoutMs);
    try {
      const headers: Record<string, string> = { 'User-Agent': 'classmap' };
      if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
      const response = await this.fetchImpl(url, { method, headers, body, signal: abort.signal });
      await response.arrayBuffer();
      if (response.status === 204) return 'ok';
      if (response.status === 400) return 'rejected';
      return 'failed';
    } catch {
      return 'failed';
    } finally {
      clearTimeout(timer);
    }
  }

  record(install: string, week: string): Promise<Sent> {
    return this.send('POST', this.url, JSON.stringify({ install, week }));
  }

  withdraw(install: string): Promise<Sent> {
    return this.send('DELETE', withQuery(this.url, { install }));
  }
}

export const defaultActivitySender = (): ActivitySender | null => (activityUrl === '' ? null : new HttpActivitySender(activityUrl));

export type ActivityState = {
  /** The random id made when counting was turned on; null while it is off. */
  readonly install: string | null;
};

export const activityOn = (s: ActivityState) => s.install !== null;

/** What a student reads out so the consent record can name their install without their name. */
export const participantCode = (s: ActivityState) => (s.install === null ? null : dartSubstring(s.install, 0, 8));

const kInstall = 'activity_install';
const kSent = 'activity_sent_week';
const kPending = 'activity_pending_weeks';
const kWithdraw = 'activity_withdraw';

const without = (list: readonly string[], value: string) => {
  const rest = [...list];
  const i = rest.indexOf(value);
  if (i >= 0) rest.splice(i, 1);
  return rest;
};

/** The opt-in weekly count: at most one ping a week, sent when a room was found or a class opened on the map. */
export class ActivityController extends Store<ActivityState> {
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly prefs: Prefs,
    private readonly clock: () => number,
    private readonly sender: ActivitySender | null,
    private readonly randomBytes?: (count: number) => Uint8Array,
  ) {
    super({ install: sender === null ? null : prefs.getString(kInstall) });
    if (sender !== null) queueMicrotask(() => void this.flush());
  }

  get available(): boolean {
    return this.sender !== null;
  }

  async setOn(on: boolean): Promise<void> {
    if (this.sender === null || on === activityOn(this.state)) return;
    if (on) {
      const id = randomInstallId(this.randomBytes);
      await this.prefs.setString(kInstall, id);
      this.state = { install: id };
      return;
    }
    const id = this.state.install!;
    await this.prefs.remove(kInstall);
    await this.prefs.remove(kSent);
    await this.prefs.remove(kPending);
    const waiting = this.prefs.getStringList(kWithdraw) ?? [];
    await this.prefs.setStringList(kWithdraw, [...waiting, id]);
    this.state = { install: null };
    await this.flushing;
    await this.flush();
  }

  /** A meaningful action happened: a room was found, or a saved class was opened on the map. */
  async meaningfulAction(): Promise<void> {
    if (!activityOn(this.state)) return;
    const week = pacificWeek(this.clock());
    const pending = this.prefs.getStringList(kPending) ?? [];
    if (this.prefs.getString(kSent) === week || pending.includes(week)) return;
    await this.prefs.setStringList(kPending, [...pending, week]);
    await this.flush();
  }

  flush(): Promise<void> {
    this.flushing ??= this.doFlush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async doFlush(): Promise<void> {
    const sender = this.sender;
    if (sender === null) return;
    for (const id of this.prefs.getStringList(kWithdraw) ?? []) {
      if ((await sender.withdraw(id)) === 'failed') continue;
      await this.prefs.setStringList(kWithdraw, without(this.prefs.getStringList(kWithdraw) ?? [], id));
    }
    const install = this.state.install;
    if (install === null) return;
    // Local-time dates, as in the Flutter app: if the clocks went back since, the week five back is dropped, not sent.
    const oldest = dartDateTimeParse(pacificWeek(this.clock())).ms - 7 * weeksBack * dayMs;
    for (const week of this.prefs.getStringList(kPending) ?? []) {
      const keep = !(dartDateTimeParse(week).ms < oldest);
      const result: Sent = keep ? await sender.record(install, week) : 'rejected';
      if (result === 'failed') continue;
      if (this.state.install !== install) return;
      await this.prefs.setStringList(kPending, without(this.prefs.getStringList(kPending) ?? [], week));
      if (result === 'ok') await this.prefs.setString(kSent, week);
    }
  }
}
