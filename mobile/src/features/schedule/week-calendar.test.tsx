import { StyleSheet } from 'react-native';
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
  expect(screen.getByRole('header', { name: 'Oct 11 – Oct 17' })).toBeOnTheScreen();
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
  await tapLabel('Next week');
  expect(labels()).toEqual([xyz('Mon, Oct 19'), cse('Tue, Oct 20'), xyz('Wed, Oct 21'), xyz('Fri, Oct 23')]);
  expect(screen.getAllByRole('button', { name: /^(Sun|Sat|Mon|Tue|Wed|Thu|Fri), Oct \d+$/ }).map((b) => b.props.accessibilityLabel)).toEqual(['Sun, Oct 18', 'Mon, Oct 19', 'Tue, Oct 20', 'Wed, Oct 21', 'Thu, Oct 22', 'Fri, Oct 23', 'Sat, Oct 24']);
  await tapText('Back to this week');
  expect(screen.getByText('This week')).toBeOnTheScreen();
});

it('leaves out skipped days and holidays', async () => {
  const skips = meeting().copyWith({ skipDates: ['2026-11-13'] });
  await openApp(new TestRig({ stored: [skips], now: mondayNoon + 30 * 86_400_000, prefs: calendar }), 'week');
  expect(labels()).toEqual([expect.stringContaining('Mon, Nov 9')]);
  expect(screen.getByLabelText('Today, Wed, Nov 11, Holiday')).toBeOnTheScreen();
  expect(screen.getByText('Holiday')).toBeOnTheScreen();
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
  expect(screen.getByText('No classes this week.')).toBeOnTheScreen();
  expect(screen.getByText('Winter break')).toBeOnTheScreen();
  await tapText('Go to Tue, Jan 5');
  expect(screen.getByRole('header', { name: 'Jan 3 – Jan 9' })).toBeOnTheScreen();
  expect(labels()).toHaveLength(1);
});

it.each([
  ['Saturday', 17, 'Oct 11 – Oct 17'],
  ['Sunday', 18, 'Oct 18 – Oct 24'],
])('starts a new week on Sunday: %s', async (_, day, title) => {
  await openApp(new TestRig({ stored: [meeting()], now: Date.UTC(2026, 9, day, 19), prefs: calendar }), 'week');
  expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
  expect(screen.getByText('This week')).toBeOnTheScreen();
});

it('lists Sunday first', async () => {
  await openApp(new TestRig({ stored: [meeting({ days: [0, 5, 6] })], now: mondayNoon }), 'week');
  expect(screen.getAllByRole('header').map((h) => h.children.join(''))).toEqual(['Schedule', 'Sunday', 'Monday', 'Saturday', 'UCSC dates']);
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
  expect(place.at(-1)).toMatchObject({ start: 780, end: 785 });
  expect(blocksOf([at('13:00', '13:05'), at('13:10', '14:00')]).map((b) => b.lane)).toEqual([0, 1]);
});

it('ends at midnight for an event just before it', async () => {
  const before = once('Before', '2026-10-12').copyWith({ start: '23:20', end: '23:50' });
  const late = once('Late', '2026-10-12').copyWith({ start: '23:50', end: '23:55' });
  await openApp(new TestRig({ stored: [before, late], now: mondayNoon, prefs: calendar }), 'week');
  const first = StyleSheet.flatten(screen.getByLabelText(/^Before,/).props.style);
  const last = StyleSheet.flatten(screen.getByLabelText(/^Late,/).props.style);
  expect(last.top).toBeGreaterThanOrEqual(first.top + first.height);
  const texts = (label: string) => screen.queryAllByText(label, { includeHiddenElements: true });
  expect([texts('11 PM').length, texts('12 AM').length, texts('1 AM').length]).toEqual([1, 1, 0]);
});

it('announces a holiday without squeezing its text into an empty weekend column', async () => {
  const monday = meeting({ days: [0] }).copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
  await openApp(new TestRig({ stored: [monday], now: Date.UTC(2027, 0, 4, 20), prefs: calendar }), 'week');
  expect(screen.getByLabelText('Sun, Jan 3, Holiday')).toBeOnTheScreen();
  expect(screen.queryByText('Holiday')).toBeNull();
});

it('leaves out summer holidays, and keeps events on them', async () => {
  const summer = meeting({ days: [0] }).copyWith({ startDate: '2027-06-21', endDate: '2027-07-23' });
  const event = meeting({ course: 'Practice', component: eventType, days: [0], location: '' }).copyWith({ startDate: '2027-06-21', endDate: '2027-07-23' });
  await openApp(new TestRig({ stored: [summer, event], now: Date.UTC(2027, 6, 6, 19), prefs: calendar }), 'week');
  expect(labels()).toEqual(['Practice, Mon, Jul 5, 2:40 PM–3:45 PM']);
  expect(screen.getByLabelText('Mon, Jul 5, Holiday')).toBeOnTheScreen();
});

it('leads on from an empty week, never back', async () => {
  const winter = meeting({ course: 'ART 20' }).copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
  await openApp(new TestRig({ stored: [meeting(), winter], now: Date.UTC(2026, 11, 1, 20), prefs: calendar }), 'week');
  await tapLabel('Next week');
  await tapLabel('Next week');
  expect(screen.getByText('No classes this week.')).toBeOnTheScreen();
  expect(screen.queryByText(/^Go to/)).toBeNull();
  expect(screen.getByText('Back to this week')).toBeOnTheScreen();
});
