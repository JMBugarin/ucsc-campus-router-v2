import { act, fireEvent, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';

import type { Meeting } from '@/features/schedule/meeting';
import { wholeTimes } from '@/lib/format';
import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { meeting } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { utcMs } from '@/lib/time/tz-date-time';

/** Monday 2026-10-19, 1:00 PM Pacific. */
const monday = utcMs(2026, 10, 19, 20);

const cls = ({ course = 'XYZ 10', days = [0, 2, 4] as readonly number[], start = '09:00', end = '09:50' } = {}) =>
  meeting({ course, days, start, end });

const rigWith = (classes: readonly Meeting[], now = monday) => new TestRig({ stored: classes, now });

const openWeek = () => tapLabel('Week');

const twoClasses = () => [cls(), cls({ course: 'ABC 20', days: [0, 2], start: '13:00', end: '13:50' })];

const tile = (day: string) => screen.getByRole('button', { name: new RegExp(`^${day}`) });

describe('the Week screen', () => {
  it('lists seven days from today, with the classes of each', async () => {
    await openApp(rigWith(twoClasses()));
    await openWeek();

    expect(screen.getByText('Mon, Oct 19 to Sun, Oct 25')).toBeOnTheScreen();
    expect(screen.getByText('Today, Mon, Oct 19')).toBeOnTheScreen();
    expect(screen.getByText('Wed, Oct 21')).toBeOnTheScreen();
    expect(screen.getAllByLabelText(/\. 2 classes, 9:00 AM to 1:50 PM\. /)).toHaveLength(2);
    expect(screen.getAllByLabelText(/\. 1 class, 9:00 AM to 9:50 AM\. /)).toHaveLength(1);
    expect(screen.getAllByText(wholeTimes('9:00 AM–9:50 AM'))).toHaveLength(3);
    expect(screen.getAllByText('ABC 20 Lecture')).toHaveLength(2);
    expect(screen.getAllByText('Kresge Acad 3201')).toHaveLength(5);
    expect(tile('Fri, Oct 23')).toHaveAccessibleName(
      'Fri, Oct 23. 1 class, 9:00 AM to 9:50 AM. XYZ 10 Lecture, 9:00 AM–9:50 AM, Kresge Acad 3201.',
    );
    expect(tile('Sat, Oct 24')).toHaveAccessibleName('Sat, Oct 24. No classes: weekend.');
    expect(screen.getAllByText('No classes: weekend.')).toHaveLength(2);
  });

  it('marks the no-class days of the term (Veterans Day, Wednesday 2026-11-11)', async () => {
    await openApp(rigWith([cls()], utcMs(2026, 11, 9, 20)));
    await openWeek();
    expect(screen.getByText('Wed, Nov 11')).toBeOnTheScreen();
    expect(screen.getAllByText('No classes: holiday.')).toHaveLength(1);
  });

  it('moves a week at a time, and stops at the ends of the schedule', async () => {
    await openApp(rigWith([cls()]));
    await openWeek();
    await tapLabel('Next week');
    expect(screen.getByText('Mon, Oct 26 to Sun, Nov 1')).toBeOnTheScreen();
    await tapLabel('Previous week');
    expect(screen.getByText('Mon, Oct 19 to Sun, Oct 25')).toBeOnTheScreen();

    for (let i = 0; i < 9; i++) {
      if (screen.getByLabelText('Next week').props.accessibilityState?.disabled === true) break;
      await tapLabel('Next week');
    }
    expect(screen.getByLabelText('Next week')).toBeDisabled();
    expect(screen.getByText('Mon, Nov 30 to Sun, Dec 6')).toBeOnTheScreen();
    expect(screen.getAllByText('The term is over.')).toHaveLength(2);
  });

  it('tapping a day opens it in Today', async () => {
    await openApp(rigWith([cls()]));
    await openWeek();
    await tapText('Wed, Oct 21');

    expect(screen.queryByText('Week')).toBeNull();
    expect(screen.getByText('Classes on Wed, Oct 21')).toBeOnTheScreen();
    expect(screen.queryByText("Today's classes")).toBeNull();

    await openWeek();
    expect(screen.getByText('Mon, Oct 19 to Sun, Oct 25')).toBeOnTheScreen();
    expect(tile('Wed, Oct 21')).toBeSelected();
    expect(tile('Thu, Oct 22')).not.toBeSelected();
  });

  it('picking today in the week goes back to today', async () => {
    await openApp(rigWith([cls()]));
    await tapLabel('Next day');
    await tapLabel('Next day');
    expect(screen.getAllByText(/Classes on/)).toHaveLength(1);

    await openWeek();
    await tapText('Today, Mon, Oct 19');
    expect(screen.queryByText(/Classes on/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Today, Mon, Oct 19' })).toBeOnTheScreen();
  });

  it('a double tap opens one Week page', async () => {
    await openApp(rigWith([cls()]));
    const button = screen.getByLabelText('Week');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await settle();
    await tapLabel('Back');
    expect(screen.queryByLabelText('Previous week')).toBeNull();
    expect(screen.getByText("Today's classes")).toBeOnTheScreen();
  });

  it.each(['Back', /^Wed, Oct 21/])('a double tap on %s in Week ends on Today, not on the page before it', async (name) => {
    await openApp(rigWith([cls()]), 'schedule');
    await goToTab('Today');
    await openWeek();
    const button = screen.getByRole('button', { name });
    // Both land before the page is gone.
    await act(async () => {
      await fireEvent.press(button);
      await fireEvent.press(button);
    });
    await settle();
    expect(screen.getByRole('tab', { name: 'Today' })).toBeSelected();
    expect(screen.queryByLabelText('Previous week')).toBeNull();
    expect(screen.getByLabelText('Next day')).toBeOnTheScreen();
  });

  it('with no schedule the button is off', async () => {
    await openApp(rigWith([]));
    expect(screen.getByLabelText('Week')).toBeDisabled();
  });
});

describe('large text', () => {
  const window = Dimensions.get('window');
  afterEach(() => Dimensions.set({ window, screen: Dimensions.get('screen') }));

  it('does not break the week', async () => {
    Dimensions.set({ window: { ...window, fontScale: 2 }, screen: Dimensions.get('screen') });
    await openApp(rigWith(twoClasses()));
    await openWeek();
    expect(screen.getAllByText('ABC 20 Lecture').length).toBeGreaterThan(0);
  });
});
