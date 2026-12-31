import { screen } from 'expo-router/testing-library';

import { openApp, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { eventType } from './meeting';
import { blocksOf } from './week-calendar';

const lab = meeting({ course: 'CSE 101', component: 'Lab', days: [1], start: '09:00', end: '12:00' });
const once = (course: string, day: string) => meeting({ course, component: eventType, days: [], start: '18:00', end: '19:00', location: '' }).copyWith({ startDate: day, endDate: day });
const labels = () => screen.getAllByRole('button', { name: /[AP]M–/ }).map((b) => b.props.accessibilityLabel as string);
const calendar = { week_view: 'calendar' };

it('switches the week between a list and a calendar, and the phone keeps the choice', async () => {
  const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
  await openApp(rig, 'week');
  expect(screen.getByRole('header', { name: 'Monday' })).toBeOnTheScreen();
  await tapText('Calendar');
  expect(screen.queryByRole('header', { name: 'Monday' })).toBeNull();
  expect(screen.getByRole('header', { name: 'Oct 12 – Oct 18' })).toBeOnTheScreen();
  expect(rig.services().schedulePage.state.week).toBe('calendar');
  await tapText('Day');
  expect(screen.queryByText('Calendar')).toBeNull();
  await tapText('Week');
  await tapText('List');
  expect(screen.getByRole('header', { name: 'Monday' })).toBeOnTheScreen();
  expect(rig.services().schedulePage.state.week).toBe('list');
});

it('shows each class on its days, and events of one week only in that week', async () => {
  await openApp(new TestRig({ stored: [meeting(), lab, once('Fair', '2026-10-17')], now: mondayNoon, prefs: calendar }), 'week');
  const xyz = (day: string) => `XYZ 10 Lecture, ${day}, 2:40 PM–3:45 PM, Kresge Acad 3201`;
  const cse = (day: string) => `CSE 101 Lab, ${day}, 9:00 AM–12:00 PM, Kresge Acad 3201`;
  expect(labels()).toEqual([xyz('Mon, Oct 12'), cse('Tue, Oct 13'), xyz('Wed, Oct 14'), xyz('Fri, Oct 16'), 'Fair, Sat, Oct 17, 6:00 PM–7:00 PM']);
  expect(screen.queryByLabelText('Sun, Oct 18')).toBeNull();
  await tapLabel('Next week');
  expect(labels()).toEqual([xyz('Mon, Oct 19'), cse('Tue, Oct 20'), xyz('Wed, Oct 21'), xyz('Fri, Oct 23')]);
  expect(screen.queryByLabelText('Sat, Oct 24')).toBeNull();
  await tapText('Back to this week');
  expect(screen.getByText('This week')).toBeOnTheScreen();
});

it('leaves out skipped days and holidays', async () => {
  const skips = meeting().copyWith({ skipDates: ['2026-11-13'] });
  await openApp(new TestRig({ stored: [skips], now: mondayNoon + 30 * 86_400_000, prefs: calendar }), 'week');
  expect(labels()).toEqual([expect.stringContaining('Mon, Nov 9')]);
  expect(screen.getByLabelText('Today, Wed, Nov 11, Holiday')).toBeOnTheScreen();
});

it('marks the time of now only in the week of today', async () => {
  await openApp(new TestRig({ stored: [meeting(), lab], now: mondayNoon, prefs: calendar }), 'week');
  expect(screen.getByTestId('now-line')).toBeOnTheScreen();
  await tapLabel('Next week');
  expect(screen.queryByTestId('now-line')).toBeNull();
});

it('opens a day from its head, and the form from a class', async () => {
  await openApp(new TestRig({ stored: [lab], now: mondayNoon, prefs: calendar }), 'week');
  await tap(screen.getByLabelText(/^CSE 101 Lab, Tue/));
  expect(screen.getByText('Edit class')).toBeOnTheScreen();
  await tapText('Cancel');
  await tapLabel('Tue, Oct 13');
  expect(screen.getByRole('button', { name: 'Tue, Oct 13' })).toBeOnTheScreen();
  expect(screen.getByLabelText('Next day')).toBeOnTheScreen();
});

it('leads from an empty week to the next classes', async () => {
  const winter = lab.copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
  await openApp(new TestRig({ stored: [winter], now: Date.UTC(2026, 11, 31, 20), prefs: calendar }), 'week');
  expect(screen.getByText('Nothing this week.')).toBeOnTheScreen();
  await tapText('Go to Tue, Jan 5');
  expect(screen.getByRole('header', { name: 'Jan 4 – Jan 10' })).toBeOnTheScreen();
  expect(labels()).toHaveLength(1);
});

it('says to use a MyUCSC screenshot', async () => {
  const rig = new TestRig({ now: mondayNoon });
  rig.pictures = { read: jest.fn() } as never;
  await openApp(rig, 'schedule');
  await tapText('Add schedule');
  expect(screen.getByText('MyUCSC schedule screenshots work')).toBeOnTheScreen();
});

it('puts overlapping classes beside each other, and one after them on the full width', () => {
  const at = (start: string, end: string) => meeting({ start, end });
  const place = blocksOf([at('09:00', '11:00'), at('10:00', '10:30'), at('10:30', '12:00'), at('12:00', '13:00'), at('13:00', '13:05')]);
  expect(place.map(({ lane, lanes }) => [lane, lanes])).toEqual([[0, 2], [1, 2], [1, 2], [0, 1], [0, 1]]);
  expect(place.at(-1)).toMatchObject({ start: 780, end: 800 });
});
