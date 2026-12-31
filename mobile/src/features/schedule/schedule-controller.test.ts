import { dayPlanOf } from '@/test/day-plan';
import { valueOf } from '@/lib/async-value';
import { MapPrefs } from '@/lib/storage/prefs';
import { createServices, type Services } from '@/services';
import { FakeReminderScheduler } from '@/test/fakes';
import { meeting, mondayNoon, testCampus, testHousing, testTerms } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { ScheduleError } from './import/clean';
import { isUnknownLocation, type Meeting } from './meeting';
import type { ImportSummary, ScheduleController } from './schedule-controller';

/** `container.read(scheduleProvider).value!`. */
function saved(s: Services) {
  const state = s.schedule.state;
  if (state.kind !== 'data') throw new Error(`the schedule is ${state.kind}`);
  return state.value;
}

describe('schedule', () => {
  it('importing merges, skips classes already there, and reports the notes', async () => {
    const rig = new TestRig({ stored: [meeting()] });
    const s = rig.services();
    await s.schedule.meetings();

    rig.schedule.nextImport = {
      meetings: [meeting(), meeting({ course: 'ABC 20', start: '16:00', end: '17:05' })],
      notes: ['Skipped DEF 30 (dropped).'],
      locations: [],
    };
    const summary = await s.schedule.importText('pasted');

    expect(summary.added).toBe(1);
    expect(summary.alreadyThere).toBe(1);
    expect(summary.message).toBe('Added 1 class (1 already there). Skipped DEF 30 (dropped).');
    expect(saved(s).map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
    expect(rig.schedule.stored).toHaveLength(2); // it is saved to the phone
  });

  it('a calendar file goes to the calendar reader', async () => {
    const rig = new TestRig();
    const s = rig.services();
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await s.schedule.meetings();

    await s.schedule.importCalendar('BEGIN:VCALENDAR');
    expect(rig.schedule.calls).toEqual(['ics:BEGIN:VCALENDAR']);
  });

  it('a class typed by hand is checked, then saved', async () => {
    const rig = new TestRig();
    const s = rig.services();
    await s.schedule.meetings();

    await s.schedule.add(meeting({ location: 'Thim Lecture 003' }));
    expect(rig.schedule.calls).toEqual(['clean:1']);
    expect(saved(s).map((m) => m.location)).toEqual(['Thim Lecture 003']);
  });

  it('a rejected class is not saved, and the error reaches the caller', async () => {
    const rig = new TestRig();
    const s = rig.services();
    await s.schedule.meetings();
    rig.schedule.failWith = new ScheduleError('Bad: the end time must be after the start time');

    await expect(s.schedule.add(meeting())).rejects.toThrow(ScheduleError);
    await expect(s.schedule.add(meeting())).rejects.toThrow(/end time/);
    expect(saved(s)).toEqual([]);
  });

  it('an edited class is checked, then takes the place of the old one', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    const s = rig.services();
    const [first] = await s.schedule.meetings();

    expect(await s.schedule.edit(first!, first!.copyWith({ location: 'Thim Lecture 003', days: [1, 3] }))).toBe(true);
    expect(rig.schedule.calls).toEqual(['clean:1']);
    expect(rig.schedule.stored.map((m) => [m.course, m.whenLabel, m.location])).toEqual([
      ['XYZ 10', 'TuTh', 'Thim Lecture 003'],
      ['ABC 20', 'MoWeFr', 'Kresge Acad 3201'],
    ]);
    expect(await s.schedule.edit(meeting({ course: 'Missing' }), first!)).toBe(false);

    rig.schedule.failWith = new ScheduleError('the end time must be after the start time');
    await expect(s.schedule.edit(saved(s)[0]!, first!)).rejects.toThrow('the end time');
    expect(rig.schedule.stored[0]!.whenLabel).toBe('TuTh');

    // The original reference follows the edit, even if the edit puts that very object back.
    rig.schedule.failWith = null;
    const changed = saved(s)[0]!;
    expect(await s.schedule.edit(first!, first!)).toBe(true);
    expect(rig.schedule.stored).toEqual([first, meeting({ course: 'ABC 20' })]);
    rig.schedule.stored = rig.schedule.stored.map((m) => m.copyWith({}));
    await s.schedule.reload();
    expect(await s.schedule.asSaved(changed)).toEqual(first);
  });

  it('removing and clearing', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    const s = rig.services();
    await s.schedule.meetings();

    expect(await s.schedule.remove(meeting())).not.toBeNull();
    expect(saved(s).map((m) => m.course)).toEqual(['ABC 20']);
    await s.schedule.removeAll(await s.schedule.meetings());
    expect(saved(s)).toEqual([]);
    expect(rig.schedule.stored).toEqual([]);
  });

  it('rooms the campus data cannot place are reported', async () => {
    const rig = new TestRig({
      stored: [meeting(), meeting({ location: 'Mystery Hall 9' }), meeting({ location: 'Online' })],
    });
    const s = rig.services();
    rig.schedule.nextImport = {
      meetings: [],
      notes: [],
      locations: [
        { kind: 'building', buildingName: null, roomKnown: null },
        { kind: 'unknown', buildingName: null, roomKnown: null },
        { kind: 'online', buildingName: null, roomKnown: null },
      ],
    };
    const infos = await s.locations.infos();
    expect(infos.map(isUnknownLocation)).toEqual([false, true, false]);
  });

  it('removing a class that is gone already takes no other', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    const s = rig.services();
    await s.schedule.meetings();
    expect(await Promise.all([s.schedule.remove(meeting()), s.schedule.remove(meeting())])).toEqual([expect.any(Function), null]);
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['ABC 20']);
  });

  it('a removed class goes back where it was, with its skipped days, and only once', async () => {
    const skipped = meeting({ course: 'ABC 20' }).copyWith({ skipDates: ['2026-10-21'] });
    const rig = new TestRig({ stored: [meeting(), skipped, meeting({ course: 'DEF 30' })] });
    const s = rig.services();
    const before = await s.schedule.meetings();
    const undo = await s.schedule.remove(before[1]!);
    expect(saved(s).map((m) => m.course)).toEqual(['XYZ 10', 'DEF 30']);
    await Promise.all([undo!(), undo!()]);
    expect(saved(s)).toEqual(before);
    expect(rig.schedule.stored).toEqual(before);
  });

  it.each([
    ['another end', { endDate: '2026-10-30' }],
    ['another skipped day', { skipDates: ['2026-10-21'] }],
    ['no difference', {}],
  ])('of one class saved twice with %s, the one chosen is removed and comes back', async (_, other) => {
    const rig = new TestRig({ stored: [meeting().copyWith(other), meeting()] });
    const s = rig.services();
    const before = await s.schedule.meetings();
    for (const [i, rest] of [[0, 1], [1, 0]] as const) {
      const undo = await s.schedule.remove(before[i]!);
      expect(saved(s)).toEqual([before[rest]]);
      await undo!();
      expect(saved(s)).toEqual(before);
    }
  });

  it('of two equal classes, the one chosen is the one that opens after changes to it', async () => {
    const rig = new TestRig({ stored: ['First', 'Second'].map((title) => meeting().copyWith({ title })) });
    const s = rig.services();
    const [first, second] = await s.schedule.meetings();
    const opens = async () => (await s.schedule.asSaved(second!))?.title;
    await s.schedule.skipDay(second!, '2026-10-21', '2026-10-19');
    expect(await opens()).toBe('Second');
    await s.schedule.edit(saved(s)[1]!, second!.copyWith({ title: 'Third' }));
    expect(await opens()).toBe('Third');
    const undo = await s.schedule.remove(saved(s)[1]!);
    expect(await opens()).toBeUndefined();
    await undo!();
    expect(await opens()).toBe('Third');
    expect(await s.schedule.asSaved(first!)).toBe(first);
  });

  it('a removed class that was added again does not come back a second time', async () => {
    const rig = new TestRig({ stored: [meeting()] });
    const s = rig.services();
    const undo = await s.schedule.remove(meeting());
    await s.schedule.addChecked([meeting().copyWith({ endDate: '2026-10-30' })]);
    await undo!();
    expect(saved(s).map((m) => m.endDate)).toEqual(['2026-10-30']);
  });

  it.each<[string, (schedule: ScheduleController) => Promise<ImportSummary>]>([
    ['added', (schedule) => schedule.add(meeting({ course: 'DEF 30' }))],
    ['pasted', (schedule) => schedule.importText('pasted')],
    ['read from a calendar', (schedule) => schedule.importCalendar('ics')],
  ])('a class %s just before the schedule is removed stays', async (_, change) => {
    const rig = new TestRig({ stored: [meeting()] });
    rig.schedule.nextImport = { meetings: [meeting({ course: 'DEF 30' })], notes: [], locations: [] };
    const s = rig.services();
    await s.schedule.meetings();
    const [summary] = await Promise.all([change(s.schedule), s.schedule.removeAll(await s.schedule.meetings())]);
    expect(summary.added).toBe(1);
    expect(saved(s).map((m) => m.course)).toEqual(['DEF 30']);
    expect(rig.schedule.stored).toHaveLength(1);
  });

  it('a failed save keeps the schedule as it was, and the error reaches the caller', async () => {
    const rig = new TestRig({ stored: [meeting()] });
    const s = rig.services();
    await s.schedule.meetings();
    rig.schedule.saveFails = new Error('disk full');
    await expect(s.schedule.removeAll(await s.schedule.meetings())).rejects.toThrow('disk full');
    expect(saved(s)).toHaveLength(1);
  });
});

describe('the real schedule repository, on the phone alone', () => {
  const real = (prefs: MapPrefs, now: number = mondayNoon) =>
    createServices({
      prefs,
      scheduler: new FakeReminderScheduler(),
      clock: () => now,
      campus: () => testCampus,
      housing: () => testHousing,
      terms: testTerms,
      activitySender: null,
      refreshIntervalMs: null,
    });

  const pasted =
    'XYZ 10 - Sample Calculus Status Units Grading Grade Deadlines Enrolled 5.00 Graded ' +
    '10002 01 Lecture MoWeFr 1:20PM - 2:25PM Kresge Acad 3201 A Instructor 09/24/2026 - 12/04/2026 ' +
    '10003 01 Lecture TuTh 11:40AM - 1:15PM Mystery Hall 9 B Instructor 09/24/2026 - 12/04/2026';

  it('pasted text is read, saved, and still there after a restart', async () => {
    const prefs = new MapPrefs();
    const s = real(prefs);
    await s.schedule.meetings();
    const summary = await s.schedule.importText(pasted);
    expect(summary.added).toBe(2);

    const restarted = real(prefs);
    expect((await restarted.schedule.meetings()).map((m) => m.location)).toEqual(['Kresge Acad 3201', 'Mystery Hall 9']);
    const infos = await restarted.locations.infos();
    expect([infos[0]!.kind, infos[0]!.buildingName, infos[1]!.kind]).toEqual([
      'building',
      'Kresge College Academic Building',
      'unknown',
    ]);
  });

  it('text that is not a schedule is refused with a message', async () => {
    const s = real(new MapPrefs());
    await s.schedule.meetings();
    await expect(s.schedule.importText('   ')).rejects.toThrow(new ScheduleError('paste your schedule first'));
  });

  it('a calendar file with no end date is ended with the current term', async () => {
    const s = real(new MapPrefs());
    await s.schedule.meetings();
    const ics =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:ABC 5 Lecture\r\nLOCATION:Cowell Acad 113\r\n' +
      'DTSTART;TZID=America/Los_Angeles:20260928T150000\r\nDTEND;TZID=America/Los_Angeles:20260928T160000\r\n' +
      'RRULE:FREQ=WEEKLY;BYDAY=MO\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    const summary = await s.schedule.importText(ics);
    expect(summary.added).toBe(1);
    const [only] = saved(s);
    expect([saved(s).length, only!.course, only!.component, only!.endDate]).toEqual([1, 'ABC 5', 'Lecture', '2026-12-04']);
  });

  it('a hand-typed class with an end before its start is refused', async () => {
    const s = real(new MapPrefs());
    await s.schedule.meetings();
    await expect(s.schedule.add(meeting({ start: '15:00', end: '14:00' }))).rejects.toThrow(ScheduleError);
  });

  it('a saved schedule that cannot be read is dropped, as in the Flutter app', async () => {
    for (const stored of ['not json', '{}', '[1]', '[{"days":["1"]}]']) {
      const s = real(new MapPrefs({ schedule_v1: stored }));
      expect([stored, await s.schedule.meetings()]).toEqual([stored, []]);
    }
  });

  it('a saved schedule of the wrong type stops the load, as the Dart cast does', async () => {
    const s = real(new MapPrefs({ schedule_v1: true }));
    await expect(s.schedule.meetings()).rejects.toThrow(TypeError);
    expect(s.schedule.state.kind).toBe('error');
  });
});

describe('schedule reads and what depends on them', () => {
  const held = (stored: readonly Meeting[] = []) => {
    const rig = new TestRig({ stored, now: mondayNoon });
    rig.schedule.holdLoads = true;
    return { rig, s: rig.services() };
  };

  it('a read that was superseded by reading again is ignored', async () => {
    const { rig, s } = held();
    const reread = s.schedule.reload();
    const [first, second] = rig.schedule.pendingLoads;
    second!.resolve([meeting({ course: 'NEW 2' })]);
    await reread;
    first!.resolve([meeting({ course: 'OLD 1' })]);
    await new Promise((go) => setTimeout(go, 0));
    expect(saved(s).map((m) => m.course)).toEqual(['NEW 2']);
  });

  it('while the schedule is read again, it and the day plan keep what they showed', async () => {
    const { rig, s } = held();
    rig.schedule.pendingLoads[0]!.resolve([meeting()]);
    await s.schedule.meetings();
    void s.schedule.reload();
    expect(s.schedule.state.kind).toBe('loading');
    expect(valueOf(s.schedule.state)?.map((m) => m.course)).toEqual(['XYZ 10']);
    const plan = dayPlanOf(s.schedule.state, s.terms, null, s.now.state);
    expect(plan.kind).toBe('data');
  });

  it('a failed refresh reports the error but retains classes and rooms for the next edit', async () => {
    const { rig, s } = held();
    rig.schedule.pendingLoads[0]!.resolve([meeting()]);
    const rooms = await s.locations.infos();
    expect(rooms).toHaveLength(1);

    const error = new Error('refresh failed');
    void s.schedule.reload();
    rig.schedule.pendingLoads[1]!.reject(error);
    await expect(s.schedule.meetings()).rejects.toBe(error);
    await expect(s.locations.infos()).rejects.toBe(error);
    expect(valueOf(s.locations.state)).toEqual(rooms);
    expect(dayPlanOf(s.schedule.state, s.terms, null, s.now.state)).toEqual({ kind: 'error', error });
    await expect(s.schedule.meetings()).rejects.toBe(error);

    void s.schedule.reload();
    expect(valueOf(s.schedule.state)).toEqual([meeting()]);
    rig.schedule.pendingLoads[2]!.reject(error);
    await expect(s.schedule.meetings()).rejects.toBe(error);
    await s.schedule.addChecked([meeting({ course: 'ABC 20' })]);
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it('a class added during the first read joins the saved ones', async () => {
    const { rig, s } = held();
    const adding = s.schedule.addChecked([meeting({ course: 'ABC 20' })]);
    rig.schedule.pendingLoads[0]!.resolve([meeting()]);
    expect((await adding).added).toBe(1);
    expect(saved(s).map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it('two changes at the same time both stay', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    const s = rig.services();
    await s.schedule.meetings();
    await Promise.all([
      s.schedule.addChecked([meeting({ course: 'ABC 20' })]),
      s.schedule.addChecked([meeting({ course: 'ABC 20' }), meeting({ course: 'DEF 30' })]),
      s.schedule.skipDay(meeting(), '2026-10-21', '2026-10-19'),
    ]);
    expect(saved(s).map((m) => [m.course, m.skipDates])).toEqual([['XYZ 10', ['2026-10-21']], ['ABC 20', []], ['DEF 30', []]]);
    expect(rig.schedule.stored).toEqual(saved(s));
  });

  it('a change that cannot be saved does not stop the next one', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    const s = rig.services();
    await s.schedule.meetings();
    rig.schedule.saveFails = new Error('disk full');
    const failed = s.schedule.removeAll(await s.schedule.meetings());
    await expect(failed).rejects.toThrow('disk full');
    rig.schedule.saveFails = null;
    await s.schedule.addChecked([meeting({ course: 'ABC 20' })]);
    expect(saved(s).map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it('a read that began before a change was saved does not undo it', async () => {
    const { rig, s } = held();
    rig.schedule.pendingLoads[0]!.resolve([meeting()]);
    await s.schedule.meetings();
    let save = () => {};
    rig.schedule.saveHold = new Promise((go) => (save = go));
    const adding = s.schedule.addChecked([meeting({ course: 'ABC 20' })]);
    await new Promise((go) => setTimeout(go, 0));
    const reread = s.schedule.reload();
    save();
    await adding;
    await reread;
    rig.schedule.pendingLoads[1]!.resolve([meeting()]);
    await new Promise((go) => setTimeout(go, 0));
    expect(saved(s).map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it.each([true, false])(
    'a room lookup still running when the schedule changes answers for the new schedule (listening: %s)',
    async (listening) => {
      const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
      const s = rig.services();
      await s.schedule.meetings();
      let release = () => {};
      rig.schedule.hold = new Promise((go) => (release = go));
      const stop = s.locations.subscribe(() => {});
      const pending = s.locations.infos();
      if (!listening) stop();
      await s.schedule.removeAll(await s.schedule.meetings());
      expect(await pending).toEqual([]);
      release();
      await new Promise((go) => setTimeout(go, 0));
      expect(s.locations.state).toEqual({ kind: 'data', value: [] });
      stop();
    },
  );

  it('a schedule that cannot be read is the error of the room details too', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    const error = new TypeError('unreadable');
    rig.schedule.loadFails = error;
    const s = rig.services();
    await expect(s.schedule.meetings()).rejects.toBe(error);
    await expect(s.locations.infos()).rejects.toBe(error);
    expect(s.locations.state).toEqual({ kind: 'error', error });
  });
});
