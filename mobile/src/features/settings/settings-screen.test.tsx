import { screen } from 'expo-router/testing-library';

import { openApp, tap, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

const reminders = () => screen.getByRole('switch', { name: /^Class reminders/ });

describe('Settings', () => {
  it('has no server or location settings, and says the data stays on the phone', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.queryByText(/server address/)).toBeNull();
    expect(screen.queryByText('Use my location')).toBeNull();
    expect(screen.getAllByText(/There is no account and no server/)).toHaveLength(1);
    expect(screen.getAllByText(/never asks for your location/)).toHaveLength(1);
    expect(screen.getAllByText(/Not affiliated with or endorsed by UC Santa Cruz/)).toHaveLength(1);
  });

  it('names the two hosts that the map asks', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.getByText(/tiles\.openfreemap\.org.*s3\.amazonaws\.com.*Both see the area you look at and your network address/)).toBeOnTheScreen();
  });

  it('says what the bus service sees, and credits METRO, only in a build with it', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'settings');
    expect(screen.queryByText(/no server/)).toBeNull();
    expect(screen.getByText(/It sees which stop you open and your network address, never your schedule or location/)).toBeOnTheScreen();
    expect(screen.getByText(/Santa Cruz METRO \(CC BY 4\.0\)/)).toBeOnTheScreen();
    await screen.unmount();
    await openApp(new TestRig(), 'settings');
    expect(screen.queryByText(/METRO|bus service/)).toBeNull();
  });

  it('reminders turn on only once notifications are allowed', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');

    rig.scheduler.allowed = false;
    await tap(reminders());
    expect(reminders()).not.toBeChecked();
    expect(screen.getAllByText(/Notifications are blocked/)).toHaveLength(1);
    expect(announced()).toMatch(/^Notifications are blocked/);

    rig.scheduler.allowed = true;
    await tap(reminders());
    expect(reminders()).toBeChecked();
    expect(screen.queryByText(/Notifications are blocked/)).toBeNull();
  });

  it('a test notification can be sent once reminders are on', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');
    expect(screen.queryByText('Send a test notification')).toBeNull();

    await tap(reminders());
    await tapText('Send a test notification');
    expect(rig.scheduler.shown).toEqual(['test']);
  });

  it('the lead time is chosen from a list and remembered', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');
    await tapText('10 min');
    await tap(screen.getAllByText('30 min').at(-1)!);
    expect(screen.getAllByText('30 min')).toHaveLength(1);
    expect(rig.prefs.getInt('remind_lead_v2')).toBe(30);
  });
});
