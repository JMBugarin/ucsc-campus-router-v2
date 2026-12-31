import * as pickers from '@/components/pickers';
import { fireEvent, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';

import { addBy, goToTab, openApp, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { eventType, Meeting } from './meeting';

const fall = meeting();
const winter = meeting({ course: 'CSE 101', days: [1] }).copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}, `) });
const height = () => (screen.getByLabelText('Panel height').props.accessibilityValue as { text: string }).text;

const pickTime = jest.fn<Promise<pickers.TimeOfDay | null>, [pickers.TimeOfDay]>();
const pickDate = jest.fn<Promise<Date | null>, [object]>();
const [window, size] = [Dimensions.get('window'), Dimensions.get('screen')];
beforeEach(() => {
  jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime });
  const phone = { width: 402, height: 874, scale: 3, fontScale: 1 };
  Dimensions.set({ window: phone, screen: phone });
});
afterEach(() => {
  jest.restoreAllMocks();
  Dimensions.set({ window, screen: size });
});

async function times(start: number, end: number) {
  for (const [label, hour] of [['Starts, not set', start], ['Ends, not set', end]] as const) {
    pickTime.mockResolvedValueOnce({ hour, minute: 0 });
    await tapLabel(label);
  }
}

describe('the cards of the quarters', () => {
  it('list each quarter with its classes, and one opens at a time', async () => {
    await openApp(new TestRig({ stored: [fall, winter, meeting({ course: 'ABC 20' })], now: mondayNoon }), 'schedule');
    expect(screen.getAllByRole('button', { name: /^(Fall|Winter) 20/ }).map((b) => b.props.accessibilityLabel)).toEqual(['Winter 2027, CSE 101', 'Fall 2026, XYZ 10 · ABC 20']);
    expect(screen.queryByText('Week')).toBeNull();
    expect(height()).toBe('Half');

    await tap(card('Fall 2026'));
    expect(card('Fall 2026')).toBeExpanded();
    expect(height()).toBe('Full');
    expect(screen.getByRole('header', { name: 'Monday' })).toBeOnTheScreen();
    await tap(card('Winter 2027'));
    expect(card('Fall 2026')).toBeCollapsed();
    expect(screen.queryByRole('header', { name: 'Monday' })).toBeNull();
    expect(screen.getByRole('header', { name: 'Tuesday' })).toBeOnTheScreen();
    await tap(card('Winter 2027'));
    expect(screen.queryByRole('header', { name: 'Tuesday' })).toBeNull();
  });

  it('by day, the present quarter opens on today and another one on its first day', async () => {
    await openApp(new TestRig({ stored: [fall, winter], now: mondayNoon }), 'schedule');
    await tap(card('Fall 2026'));
    await tapText('Day');
    expect(screen.getByLabelText('Today, Mon, Oct 12')).toBeOnTheScreen();
    await tap(card('Winter 2027'));
    expect(screen.getByRole('button', { name: 'Mon, Jan 4' })).toBeOnTheScreen();
    await tapLabel('Next day');
    expect(screen.getByText('CSE 101 Lecture')).toBeOnTheScreen();
  });

  it('removes one quarter and keeps the other', async () => {
    const rig = new TestRig({ stored: [fall, winter], now: mondayNoon });
    await openApp(rig, 'week');
    await tapLabel('Remove Fall 2026');
    await tapText('Cancel');
    expect(rig.schedule.stored).toEqual([fall, winter]);
    await tapLabel('Remove Fall 2026');
    await tap(screen.getAllByText('Remove').at(-1)!);
    expect(rig.schedule.stored).toEqual([winter]);
    expect(card('Winter 2027')).toBeOnTheScreen();
  });

  it('an event that goes on in another quarter stays when one is removed', async () => {
    const club = new Meeting({ ...fall.toJson(), course: 'Chess club', component: eventType, startDate: '2026-10-01', endDate: '2027-03-12' } as never);
    const rig = new TestRig({ stored: [fall, club, winter], now: mondayNoon });
    await openApp(rig, 'week');
    await tapLabel('Remove Fall 2026');
    expect(screen.getByText(/Entries that go on in another quarter stay/)).toBeOnTheScreen();
    await tap(screen.getAllByText('Remove').at(-1)!);
    expect(rig.schedule.stored.map((m) => m.course)).toEqual(['Chess club', 'CSE 101']);
  });
});

it('keeps a club that meets in January when Fall is removed', async () => {
  const club = meeting({ course: 'Chess club', component: eventType, days: [0] }).copyWith({ startDate: '2026-12-07', endDate: '2027-01-11' });
  const rig = new TestRig({ stored: [fall, club, winter], now: Date.UTC(2027, 0, 4, 20) });
  await openApp(rig, 'schedule');
  expect(card('Winter 2027').props.accessibilityLabel).toContain('Chess club');
  await tap(card('Fall 2026'));
  await tapLabel('Remove Fall 2026');
  await tap(screen.getAllByText('Remove').at(-1)!);
  expect(rig.schedule.stored).toEqual([club, winter]);
});

describe('Add schedule', () => {
  it('suggests the next quarter, and a new class gets its dates and opens its card', async () => {
    const rig = new TestRig({ stored: [fall], now: mondayNoon });
    await openApp(rig, 'schedule');
    await tapText('Add schedule');
    expect(screen.getByText('Winter 2027')).toBeOnTheScreen();
    await tapText('Add a class');
    await fireEvent.changeText(screen.getByLabelText('Course'), 'CSE 101');
    await tapLabel('Friday');
    await times(9, 10);
    await tapText('Add');
    expect(rig.schedule.stored.at(-1)).toMatchObject({ course: 'CSE 101', startDate: '2027-01-04', endDate: '2027-03-12' });
    expect(card('Winter 2027')).toBeExpanded();
  });

  it('asks for the dates of a class in a quarter without published ones', async () => {
    const rig = new TestRig({ now: mondayNoon });
    rig.terms = [];
    await openApp(rig, 'schedule');
    await addBy('Add a class');
    expect(screen.getByLabelText('First day, not set')).toBeOnTheScreen();
  });

  it('adds a one-time event without any schedule, on the day it is for', async () => {
    const rig = new TestRig({ now: mondayNoon });
    await openApp(rig, 'schedule');
    await addBy('Add an event');
    expect(screen.queryByLabelText('Course')).toBeNull();
    await tapText('Add');
    expect(rig.schedule.stored).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Career fair');
    pickDate.mockResolvedValueOnce(new Date(2026, 9, 15));
    await tapLabel('Date, Oct 12, 2026');
    await times(17, 18);
    await tapText('Add');
    expect(rig.schedule.stored).toMatchObject([{ course: 'Career fair', component: eventType, days: [], startDate: '2026-10-15', endDate: '2026-10-15', location: '' }]);
    expect(card('Fall 2026')).toBeExpanded();
    expect(screen.getByRole('button', { name: /^Career fair, Thu, Oct 15, 5:00 PM–6:00 PM/ })).toBeOnTheScreen();
  });

  it('starts an event today, also when the next quarter is suggested for classes', async () => {
    await openApp(new TestRig({ stored: [fall], now: mondayNoon }), 'schedule');
    await addBy('Add an event');
    expect(screen.getByLabelText('Date, Oct 12, 2026')).toBeOnTheScreen();
  });

  it('adds an event that repeats, which meets on a holiday too, and changes it', async () => {
    const rig = new TestRig({ now: mondayNoon });
    await openApp(rig, 'schedule');
    await addBy('Add an event');
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Chess club');
    await fireEvent(screen.getByRole('switch', { name: 'Repeats every week' }), 'valueChange', true);
    await tapLabel('Monday');
    await tapLabel('Wednesday');
    await times(18, 19);
    await tapText('Add');
    expect(rig.schedule.stored).toMatchObject([{ course: 'Chess club', days: [2], startDate: '2026-10-12', endDate: '2026-12-04' }]);

    await tap(screen.getByRole('button', { name: /^Chess club, Wednesday/ }));
    expect(screen.getByText('Edit event')).toBeOnTheScreen();
    pickDate.mockResolvedValueOnce(new Date(2026, 10, 11));
    await tapText('Skip a day');
    expect(screen.getByLabelText('Meet on Wed, Nov 11 after all')).toBeOnTheScreen();
    await tapText('Delete event');
    expect(rig.schedule.stored).toEqual([]);
  });
});

it('the map marks the rooms of the next classes in the break, also with a club that goes on', async () => {
  const club = meeting({ course: 'Chess club', component: eventType, location: '' }).copyWith({ startDate: '2026-10-01', endDate: '2027-03-12' });
  await openApp(new TestRig({ stored: [fall, club, winter], now: Date.UTC(2026, 11, 20, 20) }), 'map');
  expect((screen.getByLabelText('Campus map').props.accessibilityActions as { name: string }[]).map((a) => a.name)).toEqual(['Kresge College Academic Building 3201']);
});

it('the map marks the rooms of the present quarter', async () => {
  const other = winter.copyWith({ location: 'Cowell Acad 113' });
  await openApp(new TestRig({ stored: [fall, other], now: mondayNoon }), 'map');
  const actions = () => (screen.getByLabelText('Campus map').props.accessibilityActions as { name: string }[]).map((a) => a.name);
  expect(actions()).toEqual(['Kresge College Academic Building 3201']);
  await goToTab('Schedule');
  await tap(card('Winter 2027'));
  expect((screen.getByLabelText('Campus map', { includeHiddenElements: true }).props.accessibilityActions as { name: string }[]).map((a) => a.name)).toEqual(['Cowell College Academic Building 113']);
});
