import { act, fireEvent, screen } from 'expo-router/testing-library';

import { Meeting } from '@/features/schedule/meeting';
import { answerMeasurements, goToTab, openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { onItsSide } from '@/test/landscape';
import { TestRig } from '@/test/rig';
import { escape } from '@/test/voice-over';

const rigFor = ({ remindersOn = false } = {}) => new TestRig({ stored: [meeting()], now: mondayNoon, remindersOn });

async function skipFromMenu(label: string) {
  await tapLabel(`More for ${label}`);
  await tapText('Skip this day');
}

const only = <T,>(items: readonly T[]): T => {
  expect(items).toHaveLength(1);
  return items[0]!;
};

describe('skipping a day on Today', () => {
  it('Skip this day takes the class off the day, and Undo puts it back', async () => {
    const rig = rigFor();
    await openApp(rig);
    expect(screen.getByLabelText('More for XYZ 10 Lecture')).toBeOnTheScreen();

    await skipFromMenu('XYZ 10 Lecture');
    expect(screen.getByText('Skipped XYZ 10 Lecture on Mon, Oct 12.')).toBeOnTheScreen();
    expect(only(rig.schedule.stored).skipDates).toEqual(['2026-10-12']);
    expect(screen.queryByLabelText('More for XYZ 10 Lecture')).toBeNull();
    expect(screen.getAllByText(/No classes today\./)).toHaveLength(1);

    await tapText('Undo');
    expect(only(rig.schedule.stored).skipDates).toEqual([]);
    expect(screen.getByLabelText('More for XYZ 10 Lecture')).toBeOnTheScreen();
  });

  it.each(['in the same list', 'after the schedule is read again'])('Undo gives the day back to the right one of two equal classes, %s', async (when) => {
    const first = meeting().copyWith({ title: 'First', skipDates: ['2026-10-12'] });
    const rig = new TestRig({ stored: [first, meeting().copyWith({ title: 'Second' })], now: mondayNoon, remindersOn: true });
    const { schedule } = await openApp(rig);
    const skips = () => rig.schedule.stored.map((m) => [m.title, m.skipDates]);

    await skipFromMenu('XYZ 10 Lecture');
    expect(skips()).toEqual([['First', ['2026-10-12']], ['Second', ['2026-10-12']]]);
    if (when !== 'in the same list') {
      rig.schedule.stored = rig.schedule.stored.map((m) => Meeting.fromJson(m.toJson()));
      await act(() => schedule.reload());
    }
    await tapText('Undo');
    expect(skips()).toEqual([['First', ['2026-10-12']], ['Second', []]]);
  });

  it('Undo is gone while a change to the class is saved', async () => {
    const rig = rigFor();
    await openApp(rig);
    await skipFromMenu('XYZ 10 Lecture');
    await goToTab('Schedule');
    await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    expect(screen.getByText('Undo')).toBeOnTheScreen();
    const hold = Promise.withResolvers<void>();
    rig.schedule.saveHold = hold.promise;
    await tapText('Save');
    expect(screen.getByText('Checking the class…')).toBeOnTheScreen();
    expect(screen.queryByText('Undo')).toBeNull();
    hold.resolve();
    await settle();
    expect(screen.getByText('Saved XYZ 10 Lecture.')).toBeOnTheScreen();
    expect(only(rig.schedule.stored)).toMatchObject({ location: 'Thim Lecture 003', skipDates: ['2026-10-12'] });
  });

  it('Schedule opens the class as Undo leaves it, also while that is saved', async () => {
    const rig = rigFor();
    await openApp(rig);
    await skipFromMenu('XYZ 10 Lecture');
    await goToTab('Schedule');
    const hold = Promise.withResolvers<void>();
    rig.schedule.saveHold = hold.promise;
    await tapText('Undo');
    await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    expect(screen.queryByText('Edit class')).toBeNull();
    hold.resolve();
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    await tapText('Save');
    expect(only(rig.schedule.stored)).toMatchObject({ location: 'Thim Lecture 003', skipDates: [] });
  });

  it('a class that waits for Undo does not open over another page', async () => {
    const rig = rigFor();
    await openApp(rig);
    await skipFromMenu('XYZ 10 Lecture');
    await goToTab('Schedule');
    const hold = Promise.withResolvers<void>();
    rig.schedule.saveHold = hold.promise;
    await tapText('Undo');
    await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    await goToTab('Settings');
    hold.resolve();
    await settle();
    expect(only(rig.schedule.stored).skipDates).toEqual([]);
    expect(screen.queryByText('Edit class')).toBeNull();
    await goToTab('Schedule');
    await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    expect(screen.getByText('Edit class')).toBeOnTheScreen();
  });

  it('says so when the phone cannot store the skipped day or its Undo, and can try again', async () => {
    const failed = "Couldn't save your classes on this phone.";
    const rig = rigFor();
    await openApp(rig);
    for (const [tries, after] of [[() => skipFromMenu('XYZ 10 Lecture'), ['2026-10-12']], [() => tapText('Undo'), []]] as const) {
      const before = only(rig.schedule.stored).skipDates;
      rig.schedule.saveFails = new Error('disk full');
      await tries();
      expect(screen.getByText(failed)).toBeOnTheScreen();
      expect(only(rig.schedule.stored).skipDates).toEqual(before);
      rig.schedule.saveFails = null;
      await tapText('Try again');
      expect(screen.queryByText(failed)).toBeNull();
      expect(only(rig.schedule.stored).skipDates).toEqual(after);
    }
  });

  it('the menu of a class at the bottom of the screen stays on it, and closes when the phone turns', async () => {
    const phone = onItsSide();
    await openApp(rigFor());
    answerMeasurements(600, 290, 48, 48);
    await tapLabel('More for XYZ 10 Lecture');
    const menu = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true).at(-1)!;
    expect(menu).toHaveStyle({ top: 290 });
    await fireEvent(menu, 'layout', { nativeEvent: { layout: { width: 224, height: 160 } } });
    expect(menu).toHaveStyle({ top: 207 });
    await phone.upright();
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('the escape gesture of VoiceOver closes the menu and skips nothing', async () => {
    const rig = rigFor();
    await openApp(rig);
    await tapLabel('More for XYZ 10 Lecture');
    await escape();
    expect(screen.queryByText('Skip this day')).toBeNull();
    expect(only(rig.schedule.stored).skipDates).toEqual([]);
  });

  it('another day can be skipped too, with that day in the message', async () => {
    const rig = rigFor();
    await openApp(rig);
    await tapLabel('Next day');
    await tapLabel('Next day');

    await skipFromMenu('XYZ 10 Lecture');
    expect(screen.getByText('Skipped XYZ 10 Lecture on Wed, Oct 14.')).toBeOnTheScreen();
    expect(only(rig.schedule.stored).skipDates).toEqual(['2026-10-14']);
    expect(screen.getByText('No classes.')).toBeOnTheScreen();
  });

  it('a class that is over has nothing to skip', async () => {
    await openApp(new TestRig({ stored: [meeting({ start: '08:00', end: '09:00' })], now: mondayNoon }));
    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.queryByLabelText('More for XYZ 10 Lecture')).toBeNull();
  });

  it('skipping cancels the reminder already planned for that day', async () => {
    const rig = rigFor({ remindersOn: true });
    const { reminders, schedule } = rig.services();
    await reminders.settled();
    expect([...rig.scheduler.scheduled.keys()]).toContain('2026-10-14T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201');

    await schedule.skipDay(meeting(), '2026-10-14', '2026-10-12');
    await reminders.settled();
    expect([...rig.scheduler.scheduled.keys()]).not.toContain('2026-10-14T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201');
    expect(rig.scheduler.cancelled).toEqual(['2026-10-14T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201']);
    expect([...rig.scheduler.scheduled.keys()]).toContain('2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Kresge Acad 3201');
  });
});

describe('skipped days on the Schedule', () => {
  it('lists the days a class is not meeting, and its form gives them back', async () => {
    const skipped = meeting().skipping('2026-10-14', '2026-10-12')?.skipping('2026-10-21', '2026-10-12');
    if (skipped === null || skipped === undefined) throw new Error('could not skip the test days');
    const rig = new TestRig({ stored: [skipped], now: mondayNoon });
    await openApp(rig);
    await goToTab('Schedule');

    expect(screen.getAllByText('Skipping Oct 14, Oct 21')).toHaveLength(3);
    await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
    await tapLabel('Meet on Wed, Oct 14 after all');
    await tapLabel('Meet on Wed, Oct 21 after all');
    await tapText('Save');
    expect(screen.queryByText(/Skipping/)).toBeNull();
    expect(only(rig.schedule.stored).skipDates).toEqual([]);
  });
});

it.each(['edit', 'delete'])('queues Skip behind a pending %s of the second equal class', async (change) => {
  const first = meeting().copyWith({ title: 'First', skipDates: ['2026-10-12'] });
  const second = meeting().copyWith({ title: 'Second' });
  const rig = new TestRig({ stored: [first, second], now: mondayNoon, remindersOn: true });
  const { reminders } = await openApp(rig);
  const keys = () => [...rig.scheduler.scheduled.keys()].filter((key) => key.startsWith('2026-10-12'));
  await goToTab('Schedule');
  await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[1]!);
  const hold = Promise.withResolvers<void>();
  rig.schedule.saveHold = hold.promise;
  if (change === 'edit') {
    await fireEvent.changeText(screen.getByLabelText('Room'), 'Thim Lecture 003');
    await tapText('Save');
  } else await tapText('Delete class');
  await goToTab('Today');
  await skipFromMenu('XYZ 10 Lecture');
  hold.resolve();
  await settle();
  await reminders.settled();
  expect(keys()).toEqual([]);
  if (change === 'delete') {
    expect(rig.schedule.stored).toEqual([first]);
    expect(screen.getByText('XYZ 10 Lecture is no longer in your schedule.')).toBeOnTheScreen();
    return;
  }
  const edited = second.copyWith({ location: 'Thim Lecture 003' });
  expect(rig.schedule.stored).toEqual([first, edited.copyWith({ skipDates: ['2026-10-12'] })]);
  await tapText('Undo');
  await reminders.settled();
  expect(rig.schedule.stored).toEqual([first, edited]);
  expect(keys()).toEqual(['2026-10-12T14:40:00-07:00|class|XYZ 10 Lecture|Thim Lecture 003']);
});

it('only saves the first of two pending skips and keeps its Undo', async () => {
  const rig = rigFor();
  await openApp(rig);
  const save = jest.spyOn(rig.schedule, 'save');
  const hold = Promise.withResolvers<void>();
  rig.schedule.saveHold = hold.promise;
  await skipFromMenu('XYZ 10 Lecture');
  await skipFromMenu('XYZ 10 Lecture');
  hold.resolve();
  await settle();
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Skipped XYZ 10 Lecture on Mon, Oct 12.')).toBeOnTheScreen();
  await tapText('Undo');
  expect(only(rig.schedule.stored).skipDates).toEqual([]);
});
