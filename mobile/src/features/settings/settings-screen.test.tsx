import { screen } from 'expo-router/testing-library';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Appearance, Dimensions } from 'react-native';

import { campusPlaces } from '@/features/map/campus-places';
import { openApp, tap, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { repoRoot } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

const reminders = () => screen.getByRole('switch', { name: /^Class reminders/ });

describe('Settings', () => {
  it('has no server or location settings, and says the data stays on the phone', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.queryByText(/server address/)).toBeNull();
    expect(screen.queryByText('Use my location')).toBeNull();
    expect(screen.getAllByText(/There is no account and no server/)).toHaveLength(1);
    expect(screen.getAllByText(/Only “My location” asks for your location/)).toHaveLength(1);
    expect(screen.getAllByText(/Not affiliated with or endorsed by UC Santa Cruz/)).toHaveLength(1);
  });

  it('names the two hosts that the map asks', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.getByText(/tiles and label fonts from OpenFreeMap \(tiles\.openfreemap\.org.*s3\.amazonaws\.com.*Both see the area you look at and your network address/)).toBeOnTheScreen();
  });

  it('says what the bus service sees only in a build with it', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'settings');
    expect(screen.queryByText(/no server/)).toBeNull();
    expect(screen.getByText(/It sees which stop you open and your network address, never your schedule or location/)).toBeOnTheScreen();
    await screen.unmount();
    await openApp(new TestRig(), 'settings');
    expect(screen.queryByText(/bus service|bus times/)).toBeNull();
  });

  it('says what the daily download of the opening hours sends', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.getByText('Opening hours come once a day from jmbugarin.github.io. It sees your network address, never your location, searches or schedule.')).toBeOnTheScreen();
  });

  it('says what a drive asks from Caltrans', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.getByText(/from Caltrans \(pems\.dot\.ca\.gov\)\. It sees your network address, never where you go\./)).toBeOnTheScreen();
  });

  it('credits the sources of the places on the map in each build', async () => {
    const from = (kind: string, source: string) => campusPlaces.filter((p) => p.kind === kind && p.source === source).length;
    expect(['osm', 'metro-gtfs'].map((source) => from('transit', source))).toEqual([6, 12]);
    expect(['osm', 'ucsc-facilities'].map((source) => from('landmark', source))).toEqual([37, 23]);
    expect(['osm', 'ucsc-facilities'].map((source) => from('dining', source))).toEqual([29, 2]);
    for (const [kind, source] of [['college', 'osm'], ['parking', 'taps']] as const)
      expect(from(kind, source)).toBe(campusPlaces.filter((p) => p.kind === kind).length);

    for (const [transit, what] of [[null, 'Most bus stops'], [new FakeTransit(), 'Most bus stops and all bus times']] as const) {
      await openApp(new TestRig({ transit }), 'settings');
      expect(screen.getByText(`${what} are open data from Santa Cruz METRO (CC BY 4.0), which does not endorse this app.`)).toBeOnTheScreen();
      expect(screen.getByText(/colleges, most dining locations and some stops and landmarks are © OpenStreetMap contributors \(ODbL\)\..* the other landmarks come from the public UCSC/)).toBeOnTheScreen();
      expect(screen.getByText(/^Parking lots, permits and prices come from UCSC Transportation and Parking Services, read \w{3} \d+, 20\d\d\.$/)).toBeOnTheScreen();
      await screen.unmount();
    }
  });

  it('gives METRO the same credit as the web app', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'settings');
    const credit = screen.getByText(/Santa Cruz METRO \(CC BY 4\.0\)/).children.join('');
    expect(readFileSync(join(repoRoot, 'web/src/features/Modals.tsx'), 'utf8')).toContain(` ${credit}\n`);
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

  it('a test notification says when notifications were blocked later', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');
    await tap(reminders());

    rig.scheduler.allowed = false;
    await tapText('Send a test notification');
    expect(rig.scheduler.shown).toEqual([]);
    expect(screen.getAllByText(/Notifications are blocked/)).toHaveLength(1);
  });

  it('the lead time is chosen from a list and remembered', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');
    await tapText('10 min');
    await tap(screen.getAllByText('30 min').at(-1)!);
    expect(screen.getAllByText('30 min')).toHaveLength(1);
    expect(rig.prefs.getInt('remind_lead_v2')).toBe(30);
  });

  it('without a home it leads to the map, and a saved home can be removed', async () => {
    const rig = new TestRig();
    await openApp(rig, 'settings');
    await tapText('Choose');
    expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
    await screen.unmount();

    const saved = new TestRig({ prefs: { home_place: 'crown-college-galileo-house' } });
    await openApp(saved, 'settings');
    expect(screen.getByText(/Galileo House · .*\. Your schedule offers the walk home/)).toBeOnTheScreen();
    await tapText('Remove');
    expect(saved.prefs.getString('home_place')).toBeNull();
    expect(screen.getByText('Choose')).toBeOnTheScreen();
  });
});

describe('the look in Settings', () => {
  const glass = () => screen.container.queryAll((n) => n.type === 'ViewManagerAdapter_ExpoBlur').length > 0;
  const row = (name: RegExp) => screen.getByRole('switch', { name });
  const onGlass = (look: Partial<TestRig['look']> = {}, prefs = {}) => {
    const rig = new TestRig({ prefs });
    rig.look = { ...rig.look, supported: true, ...look };
    return rig;
  };

  it('Appearance changes the whole app at once and is remembered', async () => {
    const scheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    const rig = onGlass();
    await openApp(rig, 'settings');
    expect(scheme).toHaveBeenLastCalledWith('auto');
    expect(screen.getByRole('button', { name: 'Auto' })).toBeSelected();
    await tapText('Dark');
    expect(scheme).toHaveBeenLastCalledWith('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toBeSelected();
    await screen.unmount();
    await openApp(rig, 'settings');
    expect(scheme).toHaveBeenLastCalledWith('dark');
    scheme.mockRestore();
  });

  it.each([[320, 1, false], [360, 1, true], [402, 1, true], [402, 2, false]])('at %i dp and text size %f, the choice of Appearance is beside its name: %s', async (width, fontScale, beside) => {
    const window = Dimensions.get('window');
    Dimensions.set({ window: { ...window, width, height: 800, fontScale }, screen: Dimensions.get('screen') });
    await openApp(onGlass(), 'settings');
    const setting = expect(screen.getByText('Appearance').parent!.parent!);
    if (beside) setting.toHaveStyle({ flexDirection: 'row' });
    else setting.not.toHaveStyle({ flexDirection: 'row' });
    await screen.unmount();
    Dimensions.set({ window, screen: Dimensions.get('screen') });
  });

  it('Opaque panels takes the glass away and gives it back', async () => {
    const rig = onGlass();
    await openApp(rig, 'settings');
    expect(glass()).toBe(true);
    await tap(row(/^Opaque panels/));
    expect(row(/^Opaque panels/)).toBeChecked();
    expect(glass()).toBe(false);
    expect(rig.prefs.getBool('opaque_panels')).toBe(true);
    await tap(row(/^Opaque panels/));
    expect(glass()).toBe(true);
  });

  it.each([{ reduceTransparency: true }, { increaseContrast: true }])('the phone wins with %p', async (look) => {
    await openApp(onGlass(look, { opaque_panels: false }), 'settings');
    expect(glass()).toBe(false);
    expect(row(/^Opaque panels/)).toBeChecked();
    expect(row(/^Opaque panels/)).toBeDisabled();
  });

  it('Reduce motion can be chosen here, and the phone wins', async () => {
    const rig = onGlass();
    await openApp(rig, 'settings');
    await tap(row(/^Reduce motion/));
    expect(row(/^Reduce motion/)).toBeChecked();
    expect(rig.prefs.getBool('reduce_motion')).toBe(true);
    await screen.unmount();

    await openApp(onGlass({ reduceMotion: true }, { reduce_motion: false }), 'settings');
    expect(row(/^Reduce motion/)).toBeChecked();
    expect(row(/^Reduce motion/)).toBeDisabled();
  });

  it('a phone without glass says so', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.getByText('This phone has no glass panels.')).toBeOnTheScreen();
    expect(row(/^Opaque panels/)).toBeDisabled();
  });
});
