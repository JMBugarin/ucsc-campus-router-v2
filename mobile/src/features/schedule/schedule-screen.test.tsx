import * as pickers from '@/components/pickers';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import { Dimensions, Keyboard, ScrollView, StyleSheet, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { tabBarHeight } from '@/components/tab-bar';
import { addBy, doubleTap, goToTab, openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

import { ScheduleError } from './import/clean';
import type { LocationInfo } from './meeting';

const building = (buildingName: string): LocationInfo => ({ kind: 'building', buildingName, roomKnown: null });
const unknown: LocationInfo = { kind: 'unknown', buildingName: null, roomKnown: null };

const once = (course: string, date: string) => meeting({ course, days: [] }).copyWith({ startDate: date, endDate: date });

/** What a screen reader says for each row of a class. */
const rows = (label: string) => screen.queryAllByRole('button', { name: new RegExp(`^${label}, `) }).map((row) => row.props.accessibilityLabel as string);
const openClass = (label: string) => tap(screen.getAllByRole('button', { name: new RegExp(`^${label}, `) })[0]!);

const pickTime = jest.fn<Promise<pickers.TimeOfDay | null>, [pickers.TimeOfDay]>();

async function deleteClass(label: string) {
  await openClass(label);
  await tapText('Delete class');
}

async function paste(text: string) {
  await addBy('Paste from MyUCSC');
  await fireEvent.changeText(screen.getByLabelText('Schedule text'), text);
  await tapText('Import');
}

const bottomOf = (node: TestInstance) => (StyleSheet.flatten(node.props.style as ViewStyle) ?? {}).bottom;

function positionedAncestor(node: TestInstance): TestInstance {
  let at: TestInstance | null = node;
  while (at !== null && typeof bottomOf(at) !== 'number') at = at.parent;
  if (at === null) throw new Error('nothing above this is placed from the bottom');
  return at;
}

const messages = () => screen.container.queryAll((n) => typeof n.type === 'string' && n.props.accessibilityLiveRegion === 'polite');

describe('Schedule', () => {
  it('lists the classes and flags a room it cannot place', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'NEW 1', location: 'Nowhere Hall 9' })] });
    rig.schedule.nextImport = { meetings: [], notes: [], locations: [building('Kresge College Academic Building'), unknown] };
    await openApp(rig, 'week');

    for (const day of ['Monday', 'Wednesday', 'Friday']) expect(screen.getByRole('header', { name: day })).toBeOnTheScreen();
    expect(screen.queryByText('Tuesday')).toBeNull();
    const each = (label: string, room: string) => ['Monday', 'Wednesday', 'Friday'].map((day) => `${label}, ${day}, 2:40 PM–3:45 PM, ${room}`);
    expect(rows('XYZ 10 Lecture')).toEqual(each('XYZ 10 Lecture', 'Kresge Acad 3201 (Kresge College Academic Building)'));
    expect(rows('NEW 1 Lecture')).toEqual(each('NEW 1 Lecture', "Nowhere Hall 9 (Not recognised, so it can't be shown on the map)"));
  });

  it('sorts each day by time and puts what meets once last, by date', async () => {
    const rig = new TestRig({
      stored: [
        once('Late', '2026-11-20'),
        meeting({ course: 'B', days: [0, 1], start: '14:40' }),
        once('Early', '2026-10-30'),
        meeting({ course: 'A', days: [0], start: '09:20', end: '10:25' }),
      ],
    });
    await openApp(rig, 'week');
    const shown = screen.getAllByRole('button', { name: /Lecture/ }).map((row) => row.props.accessibilityLabel.split(',').slice(0, 3).join(','));
    expect(shown).toEqual([
      'A Lecture, Monday, 9:20 AM–10:25 AM', 'B Lecture, Monday, 2:40 PM–3:45 PM', 'B Lecture, Tuesday, 2:40 PM–3:45 PM',
      'Early Lecture, Fri, Oct 30', 'Late Lecture, Fri, Nov 20',
    ]);
    expect(screen.getAllByRole('header').map((h) => h.children.join(''))).toEqual(['Schedule', 'Monday', 'Tuesday', 'One time', 'Final exams', 'UCSC dates']);
  });

  it('a change to a class is valid for all its days and keeps the rest of it', async () => {
    const saved = meeting().copyWith({ title: 'Sample Calculus', section: '01', classNbr: '10002', skipDates: ['2026-10-14'] });
    const rig = new TestRig({ stored: [saved, meeting({ course: 'ABC 20' })], now: mondayNoon });
    await openApp(rig, 'week');
    await openClass('XYZ 10 Lecture');

    expect(screen.getByText('Edit class')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Sample Calculus')).toBeOnTheScreen();
    expect(screen.getByLabelText('Starts, 2:40 PM')).toBeOnTheScreen();
    expect(screen.getByLabelText('Last day, Dec 4, 2026')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Wednesday', selected: true })).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    await tapLabel('Wednesday');
    await tapText('Save');

    expect(screen.queryByText('Edit class')).toBeNull();
    expect(screen.getByText('Saved XYZ 10 Lecture.')).toBeOnTheScreen();
    expect(rig.schedule.stored).toEqual([saved.copyWith({ location: 'Thim Lecture 003', days: [0, 4] }), meeting({ course: 'ABC 20' })]);
    expect(rows('XYZ 10 Lecture')).toHaveLength(2);
    // It has no Wednesdays now, so the skipped one means nothing.
    expect(rows('XYZ 10 Lecture').join()).not.toMatch(/Skipping/);
  });

  it('a class can skip days and meet on them after all', async () => {
    const pickDate = jest.fn().mockResolvedValue(new Date(2026, 9, 21));
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
    try {
      const rig = new TestRig({ stored: [meeting().copyWith({ skipDates: ['2026-10-14'] })], now: mondayNoon });
      await openApp(rig, 'week');
      expect(rows('XYZ 10 Lecture')[0]).toMatch(/, Skipping Oct 14$/);
      await openClass('XYZ 10 Lecture');
      await tapText('Skip a day');
      expect(pickDate).toHaveBeenCalledWith({ title: 'Day to skip', initial: new Date(2026, 9, 12), first: new Date(2026, 8, 24), last: new Date(2026, 11, 4) });
      await tapLabel('Meet on Wed, Oct 14 after all');
      await tapText('Save');
      expect(rig.schedule.stored[0]!.skipDates).toEqual(['2026-10-21']);
      expect(rows('XYZ 10 Lecture')[0]).toMatch(/, Skipping Oct 21$/);
    } finally {
      spy.mockRestore();
    }
  });

  it('a double tap opens one form, for a class, a new class, a paste and for Remove', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig, 'week');
    for (const [button, title, first] of [['Add schedule', 'Add schedule'], ['Add to Fall 2026', 'Add to Fall 2026'], ['Add a class', 'Add a class', 'Add schedule'], ['Paste from MyUCSC', 'Paste from MyUCSC', 'Add schedule'], ['Remove Fall 2026', 'Remove Fall 2026?']] as const) {
      if (first !== undefined) await tapText(first);
      await doubleTap(screen.getByRole('button', { name: button.startsWith('Paste') || button === 'Add a class' ? new RegExp(`^${button}`) : button }));
      expect(screen.getAllByRole('header', { name: title })).toHaveLength(1);
      await tapText('Cancel');
    }
    await doubleTap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    await tapText('Save');
    expect(screen.queryByText('Edit class')).toBeNull();
    expect(screen.getByText('Saved XYZ 10 Lecture.')).toBeOnTheScreen();
    expect(rig.schedule.stored).toEqual([meeting({ location: 'Thim Lecture 003' })]);
    await openClass('XYZ 10 Lecture');
    expect(screen.getByText('Edit class')).toBeOnTheScreen();
  });

  it('a tap on a tab that comes just before the form shows does not change the page under it', async () => {
    await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'week');
    const selected = (tab: string) => expect(screen.getByRole('tab', { name: tab })).toBeSelected();
    await openClass('XYZ 10 Lecture');
    await goToTab('Settings');
    selected('Schedule');
    await tapText('Cancel');
    expect(screen.queryByText('Edit class')).toBeNull();
    await goToTab('Settings');
    selected('Settings');
  });

  it('a double tap in the form opens one picker for a time or a date, and one search for the room', async () => {
    const answers: ((none: null) => void)[] = [];
    const pick = jest.fn(() => new Promise<null>((resolve) => answers.push(resolve)));
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate: pick, pickTime: pick });
    try {
      await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'week');
      await openClass('XYZ 10 Lecture');
      for (const [n, name] of [/^Starts/, /^Ends/, /^First day/, /^Last day/].entries()) {
        await doubleTap(screen.getByRole('button', { name }));
        expect(pick).toHaveBeenCalledTimes(n + 1);
        answers[n]!(null);
        await settle();
      }
      await doubleTap(screen.getByRole('button', { name: 'Find the room' }));
      expect(screen.getAllByLabelText('Building and room')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('opens no form with the old values while a change is saved', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig, 'week');
    await openClass('XYZ 10 Lecture');
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    const hold = Promise.withResolvers<void>();
    rig.schedule.saveHold = hold.promise;
    await tapText('Save');
    await openClass('XYZ 10 Lecture');
    expect(screen.queryByText('Edit class')).toBeNull();
    hold.resolve();
    await settle();
    await openClass('XYZ 10 Lecture');
    expect(screen.getByDisplayValue('Thim Lecture 003')).toBeOnTheScreen();
  });

  it('keeps each skipped day, also after a double tap on Skip a day', async () => {
    const answers: ((day: Date) => void)[] = [];
    const pickDate = jest.fn(() => new Promise<Date | null>((resolve) => answers.push(resolve)));
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
    try {
      const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
      await openApp(rig, 'week');
      await openClass('XYZ 10 Lecture');
      for (const [n, day] of [14, 16].entries()) {
        await fireEvent.press(screen.getByText('Skip a day'));
        await fireEvent.press(screen.getByText('Skip a day'));
        expect(answers).toHaveLength(n + 1);
        answers[n]!(new Date(2026, 9, day));
        await settle();
      }
      await tapText('Save');
      expect(rig.schedule.stored[0]!.skipDates).toEqual(['2026-10-14', '2026-10-16']);
    } finally {
      spy.mockRestore();
    }
  });

  it('refuses to skip a day on which the class does not meet, and says why there', async () => {
    const pickDate = jest.fn();
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
    try {
      const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
      await openApp(rig, 'week');
      await openClass('XYZ 10 Lecture');
      // A Tuesday, and Veterans Day, which is a Wednesday.
      for (const [date, why] of [[new Date(2026, 9, 13), "This class doesn't meet on Tue, Oct 13."], [new Date(2026, 10, 11), "This class doesn't meet on Wed, Nov 11."]] as const) {
        pickDate.mockResolvedValueOnce(date);
        await tapText('Skip a day');
        expect(screen.getByText(why).parent!.parent).toContainElement(screen.getByText('Skip a day'));
        expect(announced()).toBe(why);
        expect(screen.queryByLabelText(/after all$/)).toBeNull();
      }
      pickDate.mockResolvedValueOnce(new Date(2026, 9, 14));
      await tapText('Skip a day');
      expect(screen.queryByText(/doesn't meet/)).toBeNull();
      await tapLabel('Tuesday');
      pickDate.mockResolvedValueOnce(new Date(2026, 9, 13));
      await tapText('Skip a day');
      await tapText('Save');
      expect(rig.schedule.stored[0]!.skipDates).toEqual(['2026-10-13', '2026-10-14']);
    } finally {
      spy.mockRestore();
    }
  });

  it('closes the keyboard before the day to skip is picked', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const openBefore = jest.fn();
    const pickDate = jest.fn(async () => {
      openBefore(dismiss.mock.calls.length);
      return null;
    });
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
    try {
      await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'week');
      await openClass('XYZ 10 Lecture');
      dismiss.mockClear();
      await tapText('Skip a day');
      expect(openBefore).toHaveBeenCalledWith(1);
    } finally {
      spy.mockRestore();
      dismiss.mockRestore();
    }
  });

  it('a one-time event can be changed and stays one', async () => {
    const rig = new TestRig({ stored: [once('Visit', '2026-10-30')], now: mondayNoon });
    await openApp(rig, 'week');
    await openClass('Visit Lecture');
    expect(screen.getByRole('switch', { name: 'Meets only once' })).toBeChecked();
    expect(screen.queryByText('Skipped days')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Course'), 'Tour');
    await tapText('Save');
    expect(rig.schedule.stored).toEqual([once('Tour', '2026-10-30')]);
  });

  it('a one-time event that becomes weekly asks for its last day', async () => {
    const pickDate = jest.fn().mockResolvedValue(new Date(2026, 11, 4));
    const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
    try {
      const rig = new TestRig({ stored: [once('Visit', '2026-10-30')], now: mondayNoon });
      await openApp(rig, 'week');
      await openClass('Visit Lecture');
      await fireEvent(screen.getByRole('switch', { name: 'Meets only once' }), 'valueChange', false);
      await tapLabel('Friday');
      await tapText('Save');
      expect(screen.getByText('Pick the first and last dates.')).toBeOnTheScreen();
      expect(rig.schedule.stored).toEqual([once('Visit', '2026-10-30')]);
      await tapLabel('Last day, not set');
      await tapText('Save');
      expect(rig.schedule.stored).toEqual([meeting({ course: 'Visit', days: [4] }).copyWith({ startDate: '2026-10-30', endDate: '2026-12-04' })]);
    } finally {
      spy.mockRestore();
    }
  });

  it('a one-time event that is skipped stays skipped after a change, until it meets after all', async () => {
    const skipped = once('Visit', '2026-10-30').copyWith({ skipDates: ['2026-10-30'] });
    const rig = new TestRig({ stored: [skipped], now: mondayNoon });
    await openApp(rig, 'week');
    await openClass('Visit Lecture');
    expect(screen.queryByText('Skip a day')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Course'), 'Tour');
    await tapText('Save');
    expect(rig.schedule.stored).toEqual([skipped.copyWith({ course: 'Tour' })]);
    await openClass('Tour Lecture');
    await tapLabel('Meet on Fri, Oct 30 after all');
    await tapText('Save');
    expect(rig.schedule.stored).toEqual([once('Tour', '2026-10-30')]);
  });

  it('a change that is refused shows the reason and keeps the class', async () => {
    const rig = new TestRig({ stored: [meeting()] });
    await openApp(rig, 'week');
    await openClass('XYZ 10 Lecture');
    rig.schedule.failWith = new ScheduleError('room is too long');
    await tapText('Save');
    expect(screen.getByText('Room is too long.')).toBeOnTheScreen();
    expect(rig.schedule.stored).toEqual([meeting()]);
  });

  it.each([
    [320, 1], [320, 1.4], [402, 3.5], [874, 2],
  ])('shows each class and its form %i wide at %fx text', async (width, fontScale) => {
    const [window, size] = [Dimensions.get('window'), Dimensions.get('screen')];
    const metrics = { width, height: 700, scale: 2, fontScale };
    Dimensions.set({ window: metrics, screen: metrics });
    try {
      await openApp(new TestRig({ stored: [meeting()] }), 'week');
      expect(rows('XYZ 10 Lecture')).toHaveLength(3);
      await openClass('XYZ 10 Lecture');
      expect(screen.getAllByRole('button', { name: /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/ })).toHaveLength(7);
    } finally {
      await act(async () => Dimensions.set({ window, screen: size }));
    }
  });

  it('the time of a class breaks after the dash, never inside a time', async () => {
    await openApp(new TestRig({ stored: [meeting()] }), 'week');
    expect(screen.getAllByText('2:40\u00A0PM–\u200B3:45\u00A0PM', { normalizer: (text) => text })).toHaveLength(3);
  });

  it('the note about the room keeps its width beside Find the room', async () => {
    await openApp(new TestRig({ stored: [meeting({ location: '' })] }), 'week');
    await openClass('XYZ 10 Lecture');
    expect(screen.getByText('No room yet.').parent).toHaveStyle({ minWidth: 140 });
  });

  it('pasting a schedule imports it and says what happened', async () => {
    const rig = new TestRig();
    rig.schedule.nextImport = {
      meetings: [meeting()],
      notes: ['Skipped DEF 30 (dropped).'],
      locations: [building('Kresge College Academic Building')],
    };
    await openApp(rig, 'week');

    await paste('my schedule text');
    expect(rig.schedule.calls).toContain('text:my schedule text');
    expect(screen.getAllByText(/Added 1 class\. Skipped DEF 30 \(dropped\)\./)).toHaveLength(1);
    expect(rows('XYZ 10 Lecture')).toHaveLength(3);
  });

  it('the message after an import floats above the tab bar, so the tabs stay tappable', async () => {
    const rig = new TestRig({ now: mondayNoon });
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await openApp(rig, 'week');
    await paste('my schedule text');

    expect(messages()).toHaveLength(1);
    const message = positionedAncestor(screen.getByText(/Added 1 class/));
    const bar = positionedAncestor(screen.getByRole('tab', { name: 'Map' }));
    expect(bottomOf(message)).toBeGreaterThanOrEqual((bottomOf(bar) as number) + tabBarHeight);

    await goToTab('Map');
    expect(screen.getByRole('tab', { name: 'Map' })).toBeSelected();
  });

  it('a calendar file is read and cancelling does nothing', async () => {
    const rig = new TestRig();
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await openApp(rig, 'week');

    rig.pickedCalendarText = null;
    await addBy('Calendar file');
    expect(rig.schedule.calls.filter((c) => c.startsWith('ics'))).toEqual([]);

    rig.pickedCalendarText = 'BEGIN:VCALENDAR\nEND:VCALENDAR';
    await addBy('Calendar file');
    expect(rig.schedule.calls).toContain('ics:BEGIN:VCALENDAR\nEND:VCALENDAR');
    expect(rig.schedule.stored).toEqual([]);
    await tapText('Save');
    expect(screen.getAllByText(/Added 1 class/)).toHaveLength(1);
  });

  it('lets the student change the calendar type before saving or cancel', async () => {
    const rig = new TestRig();
    rig.pickedCalendarText = 'BEGIN:VCALENDAR';
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await openApp(rig, 'week');
    await addBy('Calendar file');
    await tapText('Event');
    await tapText('Cancel');
    expect(rig.schedule.stored).toEqual([]);
    await paste(rig.pickedCalendarText);
    await tapText('Event');
    await tapText('Save');
    expect(rig.schedule.stored).toEqual([meeting({ course: 'XYZ 10 Lecture', component: 'Event' })]);
  });

  it('a double tap opens the calendar file picker once', async () => {
    const rig = new TestRig();
    const picked = Promise.withResolvers<string | null>();
    const pick = jest.fn(() => picked.promise);
    await openApp(rig, 'week', (s) => Object.assign(s, { pickCalendarText: pick }));
    await tapText('Add schedule');
    const button = screen.getByText('Calendar file');
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(pick).toHaveBeenCalledTimes(1);
    picked.resolve(null);
    await settle();
    await addBy('Calendar file');
    expect(pick).toHaveBeenCalledTimes(2);
  });

  describe('when the phone cannot store it', () => {
    const failed = "Couldn't save your classes on this phone.";
    const changed = meeting({ location: 'Thim Lecture 003' });

    it.each([
      ['a change', async () => {
        await openClass('XYZ 10 Lecture');
        await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
        await tapText('Save');
      }, 'Saved XYZ 10 Lecture.', [changed]],
      ['a paste', () => paste('my schedule text'), 'Added 1 class.', [meeting(), meeting({ course: 'ABC 20' })]],
      ['a calendar file', async () => { await addBy('Calendar file'); await tapText('Save'); }, 'Added 1 class.', [meeting(), meeting({ course: 'ABC 20' })]],
      ['a new class', async () => {
        await tapText('Add to Fall 2026');
        await tapText('Add a class');
        await fireEvent.changeText(screen.getByLabelText('Course'), 'ABC 20');
        await tapLabel('Friday');
        for (const [label, hour] of [['Starts, not set', 14], ['Ends, not set', 15]] as const) {
          pickTime.mockResolvedValueOnce({ hour, minute: 0 });
          await tapLabel(label);
        }
        await tapText('Add');
      }, 'Added 1 class.', [meeting(), meeting({ course: 'ABC 20', days: [4], start: '14:00', end: '15:00', location: '' })]],
      ['a deletion', () => deleteClass('XYZ 10 Lecture'), 'Removed XYZ 10 Lecture.', []],
      ['Remove', async () => {
        await tapLabel('Remove Fall 2026');
        await tap(screen.getAllByText('Remove').at(-1)!);
      }, null, []],
    ] as const)('says so for %s, keeps the classes, and can try again with the same', async (what, act, done, after) => {
      const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate: jest.fn(), pickTime });
      try {
        const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
        if (what === 'a paste' || what === 'a calendar file') rig.schedule.nextImport = { meetings: [meeting({ course: 'ABC 20' })], notes: [], locations: [] };
        rig.pickedCalendarText = 'BEGIN:VCALENDAR';
        await openApp(rig, 'week');
        rig.schedule.saveFails = new Error('disk full');
        await act();
        expect(screen.getByText(failed)).toBeOnTheScreen();
        expect(announced()).toBe(failed);
        expect(rig.schedule.stored).toEqual([meeting()]);
        await tapText('Try again');
        await settle(10_000);
        expect(screen.getByText(failed)).toBeOnTheScreen();

        rig.schedule.saveFails = null;
        await tapText('Try again');
        expect(screen.queryByText(failed)).toBeNull();
        if (done !== null) expect(screen.getByText(done)).toBeOnTheScreen();
        expect(rig.schedule.stored).toEqual(after);
      } finally {
        spy.mockRestore();
      }
    });

    it('opens no form with the old values while Try again saves', async () => {
      const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
      await openApp(rig, 'week');
      await openClass('XYZ 10 Lecture');
      await fireEvent.changeText(screen.getByLabelText('Title (optional)'), 'Sample Title');
      rig.schedule.saveFails = new Error('disk full');
      await tapText('Save');
      rig.schedule.saveFails = null;
      const hold = Promise.withResolvers<void>();
      rig.schedule.saveHold = hold.promise;
      await tapText('Try again');
      await openClass('XYZ 10 Lecture');
      expect(screen.queryByText('Edit class')).toBeNull();
      hold.resolve();
      await settle();
      expect(screen.getByDisplayValue('Sample Title')).toBeOnTheScreen();
    });

    it('says so for the Undo of a deletion', async () => {
      const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
      await openApp(rig, 'week');
      await deleteClass('XYZ 10 Lecture');
      rig.schedule.saveFails = new Error('disk full');
      await tapText('Undo');
      expect(screen.getByText(failed)).toBeOnTheScreen();
      rig.schedule.saveFails = null;
      await tapText('Try again');
      expect(rig.schedule.stored).toEqual([meeting()]);
    });

    it('says so for a calendar file that it cannot copy', async () => {
      await openApp(new TestRig(), 'week', (s) => Object.assign(s, { pickCalendarText: async () => Promise.reject(new Error('disk full')) }));
      await addBy('Calendar file');
      expect(screen.getByText("Couldn't open that file. Try again.")).toBeOnTheScreen();
    });
  });

  it('an import that is refused shows the reason', async () => {
    const rig = new TestRig();
    rig.schedule.failWith = new ScheduleError("that doesn't look like a calendar (.ics) file");
    await openApp(rig, 'week');

    await paste('hello');
    expect(screen.getByText("That doesn't look like a calendar (.ics) file.")).toBeOnTheScreen();
  });

  it('a class can be removed, and the whole quarter after confirming', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    await openApp(rig, 'week');

    await deleteClass('XYZ 10 Lecture');
    expect(rows('XYZ 10 Lecture')).toEqual([]);
    expect(rows('ABC 20 Lecture')).toHaveLength(3);

    await tapLabel('Remove Fall 2026');
    expect(screen.getByText('Remove Fall 2026?')).toBeOnTheScreen();
    await tap(screen.getAllByText('Remove').at(-1)!);
    expect(screen.getAllByText('No schedules yet')).toHaveLength(1);
    expect(screen.queryByText('Undo')).toBeNull();
    expect(rig.schedule.stored).toEqual([]);
  });

  it('a class removed by mistake can be put back', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    await openApp(rig, 'week');

    await deleteClass('XYZ 10 Lecture');
    expect(screen.getByText('Removed XYZ 10 Lecture.')).toBeOnTheScreen();
    await tapText('Undo');
    expect(rows('XYZ 10 Lecture')).toHaveLength(3);
    expect(screen.queryByText('Undo')).toBeNull();
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it('the add-a-class form checks its fields before saving anything', async () => {
    const rig = new TestRig();
    await openApp(rig, 'week');

    await addBy('Add a class');
    await tapText('Add');
    expect(screen.getByText('Enter the course, like CSE 130.')).toBeOnTheScreen();
    expect(announced()).toBe('Enter the course, like CSE 130.');

    await fireEvent.changeText(screen.getByLabelText('Course'), 'cse 130');
    await tapText('Add');
    expect(screen.getAllByText(/Pick the days it meets/)).toHaveLength(1);

    await fireEvent.press(screen.getByText('Mo'));
    await fireEvent.press(screen.getByText('We'));
    await settle();
    await tapText('Add');
    expect(screen.getByText('Pick a start and end time.')).toBeOnTheScreen();
    expect(rig.schedule.calls).toEqual([]);
  });

  it('the course and the room are kept as typed, and text to paste is not touched', async () => {
    await openApp(new TestRig(), 'week');
    await addBy('Add a class');
    for (const label of ['Course', 'Room']) expect(screen.getByLabelText(label).props.autoCorrect).toBe(false);
    await tapText('Cancel');
    await addBy('Paste from MyUCSC');
    expect(screen.getByLabelText('Schedule text').props.autoCorrect).toBeUndefined();
  });

  it('scrolls to the field that needs a change and says why there', async () => {
    await openApp(new TestRig(), 'week');
    await addBy('Add a class');
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const { scrollTo, getInnerViewRef } = jest.mocked(ScrollView.prototype);
    getInnerViewRef.mockReturnValue({} as never);
    const { measureLayout } = jest.requireActual<{ default: { measureLayout: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default;
    measureLayout.mockImplementation((_content: object, done: (...frame: number[]) => void) => done(0, 300, 200, 90));
    await tapText('Add');
    const why = screen.getByText('Enter the course, like CSE 130.');
    expect(why.parent!.parent).toContainElement(screen.getByLabelText('Course'));
    expect(screen.getByLabelText('Course').parent).toHaveStyle({ outlineWidth: 1.5 });
    expect(dismiss).toHaveBeenCalled();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 292 });

    // Text so large that the field and why do not both fit.
    const scroller = screen.container.queryAll((n) => n.type === 'RCTScrollView').at(-1)!;
    await fireEvent(scroller, 'layout', { nativeEvent: { layout: { height: 80 } } });
    await fireEvent.changeText(screen.getByLabelText('Course'), ' ');
    await tapText('Add');
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 318 });
    // They fit once the keyboard is gone.
    await fireEvent(scroller, 'layout', { nativeEvent: { layout: { height: 200 } } });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 292 });
    // It opens again for another field, which is then the one to keep in view.
    scrollTo.mockClear();
    for (const height of [80, 200]) await fireEvent(scroller, 'layout', { nativeEvent: { layout: { height } } });
    expect(scrollTo).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Course'), 'CSE 130');
    expect(screen.queryByText('Enter the course, like CSE 130.')).toBeNull();
  });
});
