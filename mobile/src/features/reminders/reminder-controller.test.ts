import { utcMs } from '@/lib/time/tz-date-time';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { reminderProblem } from './reminder-controller';

describe('reminders kept in step with the schedule', () => {
  it('with reminders on, the next classes are scheduled ahead of time', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    const { reminders } = rig.services();
    await reminders.settled();

    expect(reminders.state).toEqual({ kind: 'data', value: null });
    expect([...rig.scheduler.scheduled.keys()][0]).toBe('2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201');
    expect(rig.scheduler.scheduled.get('2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201')).toBe(utcMs(2026, 10, 12, 21, 30));
  });

  it('the lead time in the settings is used', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon, prefs: { remind_lead_v2: 30 } });
    await rig.services().reminders.settled();
    expect(rig.scheduler.scheduled.get('2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201')).toBe(utcMs(2026, 10, 12, 21, 10));
  });

  it('with reminders off nothing is scheduled', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await rig.services().reminders.settled();
    expect(rig.scheduler.scheduled.size).toBe(0);
    expect(rig.scheduler.scheduleCalls).toBe(0);
  });

  it('switching reminders off cancels the ones planned', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    const { reminders, settings } = rig.services();
    await reminders.settled();
    expect(rig.scheduler.scheduled.size).toBeGreaterThan(0);

    await settings.setRemindersOn(false);
    await reminders.settled();
    expect(rig.scheduler.scheduled.size).toBe(0);
    expect(rig.scheduler.cancelled.length).toBeGreaterThan(0);
  });

  it('removing every class cancels the reminders', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    const { reminders, schedule } = rig.services();
    await reminders.settled();
    await schedule.removeAll(await schedule.meetings());
    await reminders.settled();
    expect(rig.scheduler.scheduled.size).toBe(0);
  });

  it('a notification failure is reported and does not hide the schedule', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    rig.scheduler.failing = true;
    const { reminders, schedule } = rig.services();
    await reminders.settled();
    expect(reminders.state).toEqual({ kind: 'data', value: reminderProblem });
    expect(await schedule.meetings()).toHaveLength(1);
  });

  it('the first read of the schedule starts one plan, not a second one when it finishes', async () => {
    const rig = new TestRig({ stored: [meeting({ start: '12:10', end: '13:00' })], remindersOn: true, now: mondayNoon });
    rig.scheduler.scheduleFails = true;
    const { reminders } = rig.services();
    await reminders.settled();
    expect(rig.scheduler.shown).toEqual(['2026-10-12T12:10:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201']);
    expect(rig.scheduler.scheduleAttempts).toBe(1);
    expect(reminders.state).toEqual({ kind: 'data', value: reminderProblem });
  });

  it.each(['settings', 'reload', 'save'])('plans once after a %s change during the first read', async (change) => {
    const rig = new TestRig({ remindersOn: true, now: mondayNoon });
    rig.schedule.holdLoads = true;
    rig.scheduler.scheduleFails = true;
    const { schedule, settings, reminders } = rig.services();
    const classes = [meeting({ start: '12:10', end: '13:00' })];
    if (change === 'settings') {
      await settings.setRemindLead(5);
      await settings.setRemindLead(10);
      rig.schedule.pendingLoads[0]!.resolve(classes);
    } else if (change === 'reload') {
      void schedule.reload();
      rig.schedule.pendingLoads[1]!.resolve(classes);
    } else {
      const adding = schedule.addChecked(classes);
      rig.schedule.pendingLoads[0]!.resolve([]);
      await adding;
    }

    await reminders.settled();
    expect(rig.scheduler.shown).toEqual(['2026-10-12T12:10:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201']);
    expect(rig.scheduler.scheduleAttempts).toBe(1);
    expect(reminders.state).toEqual({ kind: 'data', value: reminderProblem });
  });

  it('changes while the scheduler is busy trigger one follow-up with the final lead', async () => {
    const rig = new TestRig({ stored: [meeting({ days: [0] })], remindersOn: true, now: mondayNoon });
    let entered = () => {};
    let release = () => {};
    const busy = new Promise<void>((resolve) => (entered = resolve));
    const hold = new Promise<void>((resolve) => (release = resolve));
    const schedule = rig.scheduler.schedule.bind(rig.scheduler);
    jest.spyOn(rig.scheduler, 'schedule').mockImplementationOnce(async (reminder, at) => {
      entered();
      await hold;
      await schedule(reminder, at);
    });
    const { reminders, settings } = rig.services();
    await busy;
    await settings.setRemindLead(5);
    await settings.setRemindLead(30);
    expect(rig.scheduler.schedule).toHaveBeenCalledTimes(1);
    release();
    await reminders.settled();
    expect(rig.scheduler.scheduleCalls).toBe(2);
    expect([...rig.scheduler.scheduled.values()]).toEqual([utcMs(2026, 10, 12, 21, 10)]);
  });

  it('a schedule that cannot be read is the error of the reminders too, and nothing is planned', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    const error = new TypeError('unreadable');
    rig.schedule.loadFails = error;
    const { reminders } = rig.services();
    await reminders.settled();
    expect(reminders.state).toEqual({ kind: 'error', error });
    expect(rig.scheduler.scheduleCalls).toBe(0);
  });

  it('after changes during a plan, the last plan follows the latest settings', async () => {
    const rig = new TestRig({ stored: [meeting()], remindersOn: true, now: mondayNoon });
    const { reminders, settings } = rig.services();
    const first = reminders.replan();
    void settings.setRemindLead(30);
    void settings.setRemindLead(20);
    await first;
    await reminders.settled();
    expect(rig.scheduler.scheduled.get('2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201')).toBe(utcMs(2026, 10, 12, 21, 20));
  });
});
