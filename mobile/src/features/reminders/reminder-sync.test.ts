import dartFixture from '@/lib/dart/dart-semantics.fixture.json';
import { MapPrefs } from '@/lib/storage/prefs';
import { StoredPrefs } from '@/lib/storage/stored-prefs';
import { utcMs } from '@/lib/time/tz-date-time';
import { FakeReminderScheduler, FakeStorage } from '@/test/fakes';
import { meeting, mondayNoon } from '@/test/helpers';

import type { Meeting } from '../schedule/meeting';
import { notificationId, type Reminder } from './reminder';
import { planReminders } from './reminder-planner';
import { maxPendingReminders, ReminderSync } from './reminder-sync';

const soon = (key: string, inSeconds: number): Reminder => ({ stage: 'class', key, inSeconds, title: 'Class soon', body: '' });

const now = mondayNoon;
const day = [
  meeting({ start: '09:00', end: '09:50', days: [0] }),
  meeting({ course: 'ABC 20', start: '11:00', end: '11:50', days: [0] }),
  meeting({ course: 'DEF 30', start: '14:40', end: '15:45', days: [0] }),
];
const planFor = (meetings: Meeting[]) =>
  planReminders({ meetings, now: utcMs(2026, 10, 12, 15), holidays: new Set(), leadMinutes: 10 });

describe('notification ids', () => {
  it('are the same every time and fit in 31 bits', () => {
    expect(notificationId('2026-10-12T14:40:00-07:00|class')).toBe(notificationId('2026-10-12T14:40:00-07:00|class'));
    expect(notificationId('a')).not.toBe(notificationId('b'));
    for (const key of ['a', '2026-10-12T14:40:00-07:00|class', 'x'.repeat(500)]) {
      expect(notificationId(key)).toBeGreaterThanOrEqual(0);
      expect(notificationId(key)).toBeLessThanOrEqual(0x7fffffff);
    }
  });

  it('are the numbers the Flutter app gave the same keys', () => {
    for (const [key, id] of dartFixture.notificationIds) expect([key, notificationId(key as string)]).toEqual([key, id]);
  });
});

describe('ReminderSync', () => {
  let scheduler: FakeReminderScheduler;
  let sync: ReminderSync;
  const eight = utcMs(2026, 10, 12, 15);

  beforeEach(() => {
    scheduler = new FakeReminderScheduler();
    sync = new ReminderSync(scheduler, new MapPrefs());
  });

  it('schedules what is still to come at the right moment', async () => {
    const plan = planFor(day);
    expect(plan).toHaveLength(3);
    await sync.apply(plan, eight);
    expect([...scheduler.scheduled.keys()]).toEqual(plan.map((r) => r.key));
    expect(scheduler.scheduled.get(plan[0]!.key)).toBe(utcMs(2026, 10, 12, 15, 50));
    expect(scheduler.shown).toEqual([]);
  });

  it('two classes at the same time are both set, and dropping one leaves the other', async () => {
    const both = [day[0]!, meeting({ course: 'ABC 20', start: '09:00', end: '09:50', days: [0] })];
    const plan = planFor(both);
    await sync.apply(plan, eight);
    expect([...scheduler.scheduled.values()]).toEqual([utcMs(2026, 10, 12, 15, 50), utcMs(2026, 10, 12, 15, 50)]);
    await sync.apply(planFor([both[1]!]), eight);
    expect(scheduler.cancelled).toEqual([plan[0]!.key]);
    expect([...scheduler.scheduled.keys()]).toEqual([plan[1]!.key]);
  });

  it('a class that moves to another room gets a new reminder', async () => {
    const [before] = planFor([day[0]!]);
    await sync.apply([before!], eight);
    const [after] = planFor([day[0]!.copyWith({ location: 'Thim Lecture 003' })]);
    await sync.apply([after!], eight);
    expect(scheduler.cancelled).toEqual([before!.key]);
    expect([...scheduler.scheduled.keys()]).toEqual([after!.key]);
  });

  it('reminders set by an older version give way to the new ones', async () => {
    const old = '2026-10-12T09:00:00-07:00|class';
    const upgraded = new ReminderSync(scheduler, new MapPrefs({ reminders_v1: JSON.stringify({ [old]: utcMs(2026, 10, 12, 15, 50) }) }));
    const plan = planFor([day[0]!]);
    await upgraded.apply(plan, eight);
    expect(scheduler.cancelled).toEqual([old]);
    expect([...scheduler.scheduled.keys()]).toEqual([plan[0]!.key]);
  });

  it('dropping one class cancels only its own reminder', async () => {
    const plan = planFor(day);
    await sync.apply(plan, eight);
    const withoutMiddle = planFor([day[0]!, day[2]!]);
    await sync.apply(withoutMiddle, eight);
    expect(scheduler.cancelled).toEqual([plan[1]!.key]);
    expect([...scheduler.scheduled.keys()]).toEqual(withoutMiddle.map((r) => r.key));
  });

  it('a late reminder is shown straight away, once', async () => {
    const late = soon('late', -30);
    await sync.apply([late], now);
    await sync.apply([late], now + 60_000);
    expect(scheduler.shown).toEqual(['late']);
    expect(scheduler.scheduled.size).toBe(0);
  });

  it('a reminder is only reported as fired once its time has passed', async () => {
    await sync.apply([soon('a', 2), soon('b', 302)], now);
    expect(sync.firedKeys(now)).toEqual([]);
    expect(sync.firedKeys(now + 10_000)).toEqual(['a']);
    expect(sync.firedKeys(now + 6 * 60_000)).toEqual(['a', 'b']);
  });

  it('planning again replaces rather than duplicates', async () => {
    const plan = planFor(day);
    await sync.apply(plan, eight);
    await sync.apply(plan, eight + 60_000);
    expect(scheduler.scheduled.size).toBe(3);
    expect(scheduler.cancelled).toEqual([]);
  });

  it('a pending reminder that dropped out of the plan is cancelled', async () => {
    const plan = planFor(day);
    await sync.apply(plan, eight);
    await sync.apply([plan[1]!, plan[2]!], eight + 60_000);
    expect(scheduler.cancelled).toEqual([plan[0]!.key]);
  });

  it('one that already fired is not cancelled when it drops out of the plan', async () => {
    const plan = [soon('a', 2), soon('b', 302)];
    await sync.apply(plan, now);
    await sync.apply([plan[1]!], now + 30_000);
    expect(scheduler.cancelled).toEqual([]);
  });

  it('clear cancels what is pending and forgets everything', async () => {
    const plan = planFor(day);
    await sync.apply(plan, eight);
    expect(sync.hasAny).toBe(true);
    await sync.clear(eight + 60_000);
    expect(scheduler.cancelled).toEqual(plan.map((r) => r.key));
    expect(sync.hasAny).toBe(false);
  });

  it('old entries are dropped after a day', async () => {
    await sync.apply([soon('a', 2)], now);
    await sync.apply([], now + 2 * 86_400_000);
    expect(sync.hasAny).toBe(false);
  });

  it('only the soonest reminders stay scheduled, within the platform limit', async () => {
    const plan = Array.from({ length: 100 }, (_, i) => soon(`k${i + 1}`, (i + 1) * 60.0));
    await sync.apply(plan, now);
    expect(scheduler.scheduled.size).toBe(maxPendingReminders);
    expect([...scheduler.scheduled.keys()]).toEqual(Array.from({ length: maxPendingReminders }, (_, i) => `k${i + 1}`));
    await sync.apply([soon('near', 30), ...plan], now);
    expect(scheduler.scheduled.size).toBe(maxPendingReminders);
    for (const key of ['near', 'k1', `k${maxPendingReminders - 1}`]) expect(scheduler.scheduled.has(key)).toBe(true);
    expect(scheduler.scheduled.has(`k${maxPendingReminders}`)).toBe(false);
    expect(scheduler.cancelled).toEqual([`k${maxPendingReminders}`]);
  });

  it('one already set for the same moment is not set again, one that moved is', async () => {
    const plan = Array.from({ length: 5 }, (_, i) => soon(`k${i + 1}`, (i + 1) * 600.0));
    await sync.apply(plan, now);
    expect(scheduler.scheduleCalls).toBe(5);
    await sync.apply(plan, now);
    await sync.apply(plan, now + 1000);
    expect(scheduler.scheduleCalls).toBe(5);
    await sync.apply([soon('k1', 700), ...plan.slice(1)], now);
    expect(scheduler.scheduleCalls).toBe(6);
    expect(scheduler.scheduled.get('k1')).toBe(now + 700_000);
  });

  it('reminders set before the phone refused one can still be cancelled', async () => {
    const plan = planFor(day);
    const schedule = scheduler.schedule.bind(scheduler);
    jest.spyOn(scheduler, 'schedule').mockImplementation(async (r, at) => {
      if (r.key === plan[2]!.key) throw new Error('too many alarms');
      await schedule(r, at);
    });
    await expect(sync.apply(plan, eight)).rejects.toThrow('too many alarms');
    expect([...scheduler.scheduled.keys()]).toEqual([plan[0]!.key, plan[1]!.key]);
    await sync.clear(eight);
    expect(scheduler.cancelled).toEqual([plan[0]!.key, plan[1]!.key]);
    expect(scheduler.scheduled.size).toBe(0);
  });

  it('reminders that were set but could not be saved can still be cancelled', async () => {
    const storage = new FakeStorage();
    const forgetful = new ReminderSync(scheduler, await StoredPrefs.load(storage));
    const plan = planFor(day);
    storage.failing = true;
    await expect(forgetful.apply(plan, eight)).rejects.toThrow('disk full');
    storage.failing = false;
    expect(forgetful.hasAny).toBe(true);
    await forgetful.clear(eight);
    expect(scheduler.cancelled).toEqual(plan.map((r) => r.key));
    expect(forgetful.hasAny).toBe(false);
  });

  it('reminders switched off while the store is full are set again when switched on', async () => {
    const storage = new FakeStorage();
    const forgetful = new ReminderSync(scheduler, await StoredPrefs.load(storage));
    const plan = planFor(day);
    await forgetful.apply(plan, eight);
    storage.failing = true;
    await expect(forgetful.clear(eight)).rejects.toThrow('disk full');
    storage.failing = false;
    expect(scheduler.scheduled.size).toBe(0);
    await forgetful.apply(plan, eight);
    expect([...scheduler.scheduled.keys()]).toEqual(plan.map((r) => r.key));
  });

  it('reminders cancelled before the phone refused to cancel one are set again too', async () => {
    const plan = planFor(day);
    await sync.apply(plan, eight);
    const cancel = scheduler.cancel.bind(scheduler);
    const spy = jest.spyOn(scheduler, 'cancel').mockImplementation(async (key) => {
      if (key === plan[1]!.key) throw new Error('no answer');
      await cancel(key);
    });
    await expect(sync.clear(eight)).rejects.toThrow('no answer');
    spy.mockRestore();
    await sync.apply(plan, eight);
    expect([...scheduler.scheduled.keys()].sort()).toEqual(plan.map((r) => r.key).sort());
  });

  it('a broken store is treated as empty', async () => {
    for (const stored of ['not json', '[1, 2]', '{"a": "soon"}', 'null']) {
      const broken = new ReminderSync(scheduler, new MapPrefs({ reminders_v1: stored }));
      expect(broken.firedKeys(now)).toEqual([]);
    }
    const broken = new ReminderSync(scheduler, new MapPrefs({ reminders_v1: 'not json' }));
    await broken.apply(planFor(day), eight);
    expect(scheduler.scheduled.size).toBe(3);
    expect(new ReminderSync(scheduler, new MapPrefs({ reminders_v1: true })).hasAny).toBe(false);
  });

  it('keeps what it scheduled in the format the Flutter app saved', async () => {
    const prefs = new MapPrefs();
    await new ReminderSync(scheduler, prefs).apply([soon('a', 2), soon('b', 302)], now);
    expect(prefs.getString('reminders_v1')).toBe(`{"a":${now + 2000},"b":${now + 302000}}`);
  });
});
