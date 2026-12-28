import { randomBytes } from 'node:crypto';

import { MapPrefs, type PrefValue } from '@/lib/storage/prefs';
import { utcMs } from '@/lib/time/tz-date-time';
import { FakeActivitySender } from '@/test/fakes';

import { ActivityController, activityOn, HttpActivitySender, pacificWeek, participantCode, randomInstallId } from './activity';

jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(jest.requireActual('node:crypto').randomBytes(n)) }));

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function rig({ prefs = {} as Record<string, PrefValue>, counting = true } = {}) {
  const stored = new MapPrefs(prefs);
  const sender = new FakeActivitySender();
  let now = utcMs(2026, 11, 18, 19);
  const activity = new ActivityController(stored, () => now, counting ? sender : null);
  return { activity, sender, stored, setNow: (t: number) => (now = t) };
}

describe('participant codes', () => {
  it('are the first eight characters, and a shorter install id fails as Dart substring does', () => {
    expect(participantCode({ install: '0123456789' })).toBe('01234567');
    expect(participantCode({ install: null })).toBeNull();
    expect(() => participantCode({ install: 'abc' })).toThrow(RangeError);
  });
});

describe('weeks', () => {
  it('start on Monday, Pacific time, across both clock changes', () => {
    expect(pacificWeek(utcMs(2026, 11, 23, 7, 30))).toBe('2026-11-16');
    expect(pacificWeek(utcMs(2026, 11, 23, 8, 10))).toBe('2026-11-23');
    expect(pacificWeek(utcMs(2026, 11, 2, 7, 59))).toBe('2026-10-26');
    expect(pacificWeek(utcMs(2026, 11, 2, 8))).toBe('2026-11-02');
    expect(pacificWeek(utcMs(2027, 3, 15, 6, 30))).toBe('2027-03-08');
    expect(pacificWeek(utcMs(2027, 3, 15, 7))).toBe('2027-03-15');
  });
});

describe('install ids', () => {
  it('are random version 4 uuids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => randomInstallId()));
    expect(ids.size).toBe(50);
    expect([...ids].every((id) => uuid.test(id))).toBe(true);
  });

  it('set the version and variant bits on any bytes', () => {
    expect(randomInstallId(() => new Uint8Array(16).fill(0xff))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(randomInstallId(() => new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
    expect(uuid.test(randomInstallId((n) => new Uint8Array(randomBytes(n))))).toBe(true);
  });
});

describe('the weekly count', () => {
  it('sends nothing until counting is turned on', async () => {
    const { activity, sender } = rig();
    expect(activityOn(activity.state)).toBe(false);
    await activity.meaningfulAction();
    expect(sender.recorded).toEqual([]);
  });

  it('sends one ping per week, however many rooms are found', async () => {
    const { activity, sender, setNow } = rig();
    await activity.setOn(true);
    const id = activity.state.install!;
    expect(uuid.test(id)).toBe(true);
    expect(participantCode(activity.state)).toBe(id.substring(0, 8));
    for (let i = 0; i < 4; i++) await activity.meaningfulAction();
    setNow(utcMs(2026, 11, 23, 7, 59));
    await activity.meaningfulAction();
    setNow(utcMs(2026, 11, 23, 8));
    await activity.meaningfulAction();
    await activity.meaningfulAction();
    expect(sender.recorded).toEqual([
      [id, '2026-11-16'],
      [id, '2026-11-23'],
    ]);
  });

  it('sends a ping made offline later, and drops one too old', async () => {
    const { activity, sender, setNow, stored } = rig();
    await activity.setOn(true);
    const id = activity.state.install!;
    sender.next = 'failed';
    await activity.meaningfulAction();
    expect(sender.recorded).toEqual([]);
    sender.next = 'ok';
    setNow(utcMs(2026, 11, 30, 19));
    await activity.meaningfulAction();
    expect(sender.recorded).toEqual([
      [id, '2026-11-16'],
      [id, '2026-11-30'],
    ]);
    sender.next = 'failed';
    setNow(utcMs(2026, 12, 9, 19));
    await activity.meaningfulAction();
    sender.next = 'ok';
    setNow(utcMs(2027, 1, 20, 19));
    await activity.flush();
    expect(sender.recorded).toHaveLength(2);
    expect(stored.getStringList('activity_pending_weeks')).toEqual([]);
  });

  it.each([
    ['2026-09-28', '2026-09-21', utcMs(2026, 11, 2, 20)],
    ['2027-02-08', '2027-02-01', utcMs(2027, 3, 15, 20)],
  ])('still sends the week five back, %s, after the clocks changed, but not %s', async (week, older, now) => {
    const { sender, stored, setNow, activity } = rig({
      prefs: { activity_install: randomInstallId(), activity_pending_weeks: [older, week] },
    });
    setNow(now);
    await activity.flush();
    expect(sender.recorded.map(([, w]) => w)).toEqual([week]);
    expect(stored.getStringList('activity_pending_weeks')).toEqual([]);
  });

  it('turning counting off forgets the id and deletes what was sent', async () => {
    const { activity, sender } = rig();
    await activity.setOn(true);
    const id = activity.state.install!;
    await activity.meaningfulAction();
    sender.next = 'failed';
    await activity.setOn(false);
    expect(activityOn(activity.state)).toBe(false);
    expect(sender.withdrawn).toEqual([]);
    await activity.meaningfulAction();
    sender.next = 'ok';
    await activity.flush();
    expect(sender.withdrawn).toEqual([id]);
    expect(sender.recorded).toHaveLength(1);
    await activity.setOn(true);
    expect(activity.state.install).not.toBe(id);
  });

  it('a build without a server never counts', async () => {
    const { activity, sender } = rig({ counting: false, prefs: { activity_install: randomInstallId() } });
    expect(activityOn(activity.state)).toBe(false);
    await activity.setOn(true);
    await activity.meaningfulAction();
    expect(activityOn(activity.state)).toBe(false);
    expect(sender.recorded).toEqual([]);
  });

  it('tells listeners when counting is turned on and off', async () => {
    const { activity } = rig();
    const seen: boolean[] = [];
    const stop = activity.subscribe(() => seen.push(activityOn(activity.getSnapshot())));
    await activity.setOn(true);
    await activity.setOn(false);
    stop();
    await activity.setOn(true);
    expect(seen).toEqual([true, false]);
  });
});

describe('the HTTP sender', () => {
  const answering = (status: number | Error, body: () => Promise<ArrayBuffer> = async () => new ArrayBuffer(0)) => {
    const calls: { url: string; init: RequestInit }[] = [];
    let read = 0;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (status instanceof Error) throw status;
      return {
        status,
        arrayBuffer: () => {
          read++;
          return body();
        },
      } as unknown as Response;
    }) as unknown as typeof fetch;
    return { calls, fetchImpl, reads: () => read };
  };

  it('posts the install and week as JSON', async () => {
    const { calls, fetchImpl } = answering(204);
    const sender = new HttpActivitySender('https://transit.example/v1/activity', fetchImpl);
    expect(await sender.record('abc', '2026-11-16')).toBe('ok');
    expect(calls[0]!.url).toBe('https://transit.example/v1/activity');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body).toBe('{"install":"abc","week":"2026-11-16"}');
    expect(calls[0]!.init.headers).toEqual({ 'User-Agent': 'classmap', 'Content-Type': 'application/json; charset=utf-8' });
  });

  it('deletes by install, replacing any query in the address', async () => {
    const { calls, fetchImpl } = answering(204);
    await new HttpActivitySender('https://transit.example/v1/activity?x=1#top', fetchImpl).withdraw('a b');
    expect(calls[0]!.url).toBe('https://transit.example/v1/activity?install=a+b#top');
    expect(calls[0]!.init.method).toBe('DELETE');
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it('reads the answer before judging it, and a broken answer is a failure to retry', async () => {
    const fine = answering(400);
    expect(await new HttpActivitySender('https://transit.example/v1/activity', fine.fetchImpl).record('a', 'w')).toBe('rejected');
    expect(fine.reads()).toBe(1);
    for (const status of [204, 400]) {
      const broken = answering(status, () => Promise.reject(new TypeError('connection reset')));
      expect(await new HttpActivitySender('https://transit.example/v1/activity', broken.fetchImpl).record('a', 'w')).toBe('failed');
      expect(await new HttpActivitySender('https://transit.example/v1/activity', broken.fetchImpl).withdraw('a')).toBe('failed');
    }
  });

  it('sends a lone surrogate in an install as U+FFFD, as Dart encodes it', async () => {
    const { calls, fetchImpl } = answering(204);
    await new HttpActivitySender('https://transit.example/v1/activity', fetchImpl).withdraw('a\ud800b');
    expect(calls[0]!.url).toBe('https://transit.example/v1/activity?install=a%EF%BF%BDb');
  });

  it.each([
    [204, 'ok'],
    [400, 'rejected'],
    [429, 'failed'],
    [500, 'failed'],
    [200, 'failed'],
    [new TypeError('Network request failed'), 'failed'],
  ] as const)('answers %s as %s', async (status, want) => {
    expect(await new HttpActivitySender('https://transit.example/v1/activity', answering(status).fetchImpl).record('a', 'w')).toBe(
      want,
    );
  });
});
