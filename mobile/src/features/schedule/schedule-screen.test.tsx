import { fireEvent, getDefaultNormalizer, screen, within } from 'expo-router/testing-library';
import { Keyboard, StyleSheet, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { tabBarHeight } from '@/components/floating-bar';
import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

import { ScheduleError } from './import/clean';
import type { LocationInfo } from './meeting';

const building = (buildingName: string): LocationInfo => ({ kind: 'building', buildingName, roomKnown: null });
const unknown: LocationInfo = { kind: 'unknown', buildingName: null, roomKnown: null };

async function paste(text: string) {
  await tapText('Paste from MyUCSC');
  await fireEvent.changeText(screen.getByPlaceholderText('Paste here'), text);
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
    await openApp(rig);
    await goToTab('Schedule');

    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.getAllByText(/MoWeFr {2}2:40 PM–3:45 PM/, { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) })).toHaveLength(2);
    expect(screen.getAllByText(/Kresge Acad 3201 \(Kresge College Academic Building\)/)).toHaveLength(1);
    expect(screen.getAllByText(/Not recognised, so it can't be shown on the map/)).toHaveLength(1);
  });

  it('pasting a schedule imports it and says what happened', async () => {
    const rig = new TestRig();
    rig.schedule.nextImport = {
      meetings: [meeting()],
      notes: ['Skipped DEF 30 (dropped).'],
      locations: [building('Kresge College Academic Building')],
    };
    await openApp(rig);
    await goToTab('Schedule');

    await paste('my schedule text');
    expect(rig.schedule.calls).toContain('text:my schedule text');
    expect(screen.getAllByText(/Added 1 class\. Skipped DEF 30 \(dropped\)\./)).toHaveLength(1);
    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
  });

  it('the message after an import floats above the tab bar, so the tabs stay tappable', async () => {
    const rig = new TestRig({ now: mondayNoon });
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await openApp(rig);
    await goToTab('Schedule');
    await paste('my schedule text');

    expect(messages()).toHaveLength(1);
    const message = positionedAncestor(screen.getByText(/Added 1 class/));
    const bar = positionedAncestor(screen.getByRole('tab', { name: 'Map' }));
    expect(bottomOf(message)).toBeGreaterThanOrEqual((bottomOf(bar) as number) + tabBarHeight);

    expect(screen.queryByText("Today's classes")).toBeNull();
    await goToTab('Today');
    expect(screen.getByText("Today's classes")).toBeOnTheScreen();
  });

  it('a calendar file is read and cancelling does nothing', async () => {
    const rig = new TestRig();
    rig.schedule.nextImport = { meetings: [meeting()], notes: [], locations: [] };
    await openApp(rig);
    await goToTab('Schedule');

    rig.pickedCalendarText = null;
    await tapText('Calendar file');
    expect(rig.schedule.calls.filter((c) => c.startsWith('ics'))).toEqual([]);

    rig.pickedCalendarText = 'BEGIN:VCALENDAR\nEND:VCALENDAR';
    await tapText('Calendar file');
    expect(rig.schedule.calls).toContain('ics:BEGIN:VCALENDAR\nEND:VCALENDAR');
    expect(screen.getAllByText(/Added 1 class/)).toHaveLength(1);
  });

  it('an import that is refused shows the reason', async () => {
    const rig = new TestRig();
    rig.schedule.failWith = new ScheduleError("that doesn't look like a calendar (.ics) file");
    await openApp(rig);
    await goToTab('Schedule');

    await paste('hello');
    expect(screen.getByText("That doesn't look like a calendar (.ics) file.")).toBeOnTheScreen();
  });

  it('a class can be removed, and all of them after confirming', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    await openApp(rig);
    await goToTab('Schedule');

    await tapLabel('Remove XYZ 10 Lecture');
    expect(screen.queryByText('XYZ 10 Lecture')).toBeNull();
    expect(screen.getByText('ABC 20 Lecture')).toBeOnTheScreen();

    await tapLabel('Remove all classes');
    expect(screen.getByText('Remove all classes?')).toBeOnTheScreen();
    await tapText('Remove all');
    expect(screen.getAllByText(/No classes yet/)).toHaveLength(1);
    expect(rig.schedule.stored).toEqual([]);
  });

  it('a class removed by mistake can be put back', async () => {
    const rig = new TestRig({ stored: [meeting(), meeting({ course: 'ABC 20' })] });
    await openApp(rig);
    await goToTab('Schedule');

    await tapLabel('Remove XYZ 10 Lecture');
    expect(screen.getByText('Removed XYZ 10 Lecture.')).toBeOnTheScreen();
    await tapText('Undo');
    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.queryByText('Undo')).toBeNull();
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['XYZ 10', 'ABC 20']);
  });

  it('the add-a-class form checks its fields before saving anything', async () => {
    const rig = new TestRig();
    await openApp(rig);
    await goToTab('Schedule');

    await tapText('Add a class');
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
    await openApp(new TestRig());
    await goToTab('Schedule');
    await tapText('Add a class');
    for (const label of ['Course', 'Room']) expect(screen.getByLabelText(label).props.autoCorrect).toBe(false);
    await tapText('Cancel');
    await tapText('Paste from MyUCSC');
    expect(screen.getByLabelText('Paste here').props.autoCorrect).toBeUndefined();
  });

  it('what is wrong with the form stays in view beside Add', async () => {
    await openApp(new TestRig());
    await goToTab('Schedule');
    await tapText('Add a class');
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await tapText('Add');

    const form = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true).at(-1)!;
    const [scrolls] = form.queryAll((n) => n.type === 'RCTScrollView');
    expect(within(scrolls!).getByLabelText('Course')).toBeOnTheScreen();
    expect(within(scrolls!).queryByText(/Enter the course/)).toBeNull();
    expect(within(form).getByText(/Enter the course/)).toBeOnTheScreen();
    expect(dismiss).toHaveBeenCalled();
  });
});
