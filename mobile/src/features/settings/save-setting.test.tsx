import { screen } from 'expo-router/testing-library';

import { HomePlace } from '@/features/home/home-place';
import { StoredPrefs } from '@/lib/storage/stored-prefs';
import { openApp, settle, tap, tapText } from '@/test/app';
import { FakeActivitySender } from '@/test/fakes';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { SettingsController } from './settings';

const failure = "Couldn't save this on this phone. Try again.";
const disk = new Error('disk full');

it.each([
  ['Reduce motion', 'setBool'],
  ['Opaque panels', 'setBool'],
  ['Class reminders', 'setBool'],
  ['Count my weekly use', 'setString'],
] as const)('restores %s and accepts another tap', async (name, method) => {
  const rig = new TestRig({ activity: new FakeActivitySender(), stored: [meeting()], now: mondayNoon });
  rig.look.supported = true;
  const { reminders } = await openApp(rig, 'settings');
  const toggle = () => screen.getByRole('switch', { name: new RegExp('^' + name) });
  const hold = Promise.withResolvers<void>();
  jest.spyOn(rig.prefs, method).mockReturnValueOnce(hold.promise);
  await tap(toggle());
  if (name === 'Class reminders') {
    expect(toggle()).toBeChecked();
    await reminders.settled();
    expect(rig.scheduler.scheduled.size).toBeGreaterThan(0);
  }
  hold.reject(disk);
  await settle();
  await reminders.settled();
  expect(toggle()).not.toBeChecked();
  expect(rig.scheduler.scheduled.size).toBe(0);
  expect(screen.getByText(failure)).toBeOnTheScreen();
  await tap(toggle());
  expect(toggle()).toBeChecked();
});

it('restores the saved appearance and retries', async () => {
  const rig = new TestRig({ prefs: { appearance: 'light' } });
  await openApp(rig, 'settings');
  jest.spyOn(rig.prefs, 'setString').mockRejectedValueOnce(disk);
  await tapText('Dark');
  expect(screen.getByRole('button', { name: 'Light' })).toBeSelected();
  expect(screen.getByText(failure)).toBeOnTheScreen();
  await tapText('Dark');
  expect(rig.prefs.getString('appearance')).toBe('dark');
});

it('restores the saved lead time and retries', async () => {
  const rig = new TestRig({ prefs: { remind_lead_v2: 5 } });
  await openApp(rig, 'settings');
  jest.spyOn(rig.prefs, 'setInt').mockRejectedValueOnce(disk);
  const choose = async () => {
    await tapText('5 min');
    await tap(screen.getAllByText('30 min').at(-1)!);
  };
  await choose();
  expect(screen.getByText('5 min')).toBeOnTheScreen();
  expect(screen.getByText(failure)).toBeOnTheScreen();
  await choose();
  expect(rig.prefs.getInt('remind_lead_v2')).toBe(30);
});

it.each(['map', 'settings'] as const)('restores home on %s and retries', async (tab) => {
  const id = 'college-nine-apartment-building-2';
  const rig = new TestRig({ prefs: tab === 'settings' ? { home_place: id } : {} });
  await openApp(rig, tab);
  if (tab === 'map') {
    await tapText('Set your home');
    await tapText('College Nine Apartment Building 2');
    jest.spyOn(rig.prefs, 'setString').mockRejectedValueOnce(disk);
  } else jest.spyOn(rig.prefs, 'remove').mockRejectedValueOnce(disk);
  const action = tab === 'map' ? 'Set as home' : 'Remove';
  await tapText(action);
  expect(screen.getByText(action)).toBeOnTheScreen();
  expect(screen.getByText(failure)).toBeOnTheScreen();
  await tapText(action);
  expect(rig.prefs.getString('home_place')).toBe(tab === 'map' ? id : null);
});

it('reconciles each failed write with storage and preserves a newer choice', async () => {
  const save = jest.fn(async () => {});
  const prefs = await StoredPrefs.load({
    getAllKeysAsync: async () => [], getItemAsync: async () => null,
    setItemAsync: save, removeItemAsync: async () => true,
  });
  const settings = new SettingsController(prefs);
  const home = new HomePlace(prefs);
  const choices = [
    () => settings.setAppearance('dark'),
    () => settings.setRemindersOn(true),
    () => settings.setOpaquePanels(true),
    () => settings.setReduceMotion(true),
    () => settings.setRemindLead(15),
    () => home.set('first'),
  ];
  const newer = [
    () => settings.setAppearance('light'),
    () => settings.setRemindersOn(false),
    () => settings.setOpaquePanels(false),
    () => settings.setReduceMotion(false),
    () => settings.setRemindLead(30),
    () => home.set('second'),
  ];
  const check = () => {
    expect(settings.state).toEqual(new SettingsController(prefs).state);
    expect(home.state).toBe(new HomePlace(prefs).state);
  };
  for (const [index, change] of choices.entries()) {
    save.mockRejectedValueOnce(disk);
    await expect(change()).rejects.toThrow(disk);
    check();
    save.mockRejectedValueOnce(disk);
    const failed = change();
    const latest = newer[index]!();
    await expect(failed).rejects.toThrow(disk);
    await latest;
    check();
  }
});
