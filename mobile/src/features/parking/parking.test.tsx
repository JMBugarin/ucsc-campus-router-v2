import * as maplibre from '@maplibre/maplibre-react-native';
import { fireEvent, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';

import { AMP_PARK } from '../../../../web/src/data/parking';
import { campusPlaces } from '@/features/map/campus-places';
import { goToTab, openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

import { lotOf } from './parking-lots';
import { ParkingPermit } from './parking-permit';

const hour = 3_600_000;
const mondayNight = mondayNoon + 9 * hour;
const { drawn } = maplibre as unknown as { drawn: { under: GeoJSON.Feature[] } };

async function openLot(name: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), name);
  await settle();
  await tapText(name);
}
const labelOnMap = (id: string) =>
  (screen.getByTestId('source-parking', { includeHiddenElements: true }).props.data as GeoJSON.FeatureCollection).features.find((f) => f.properties!.id === id)!
    .properties!.name as string;
const heading = (name: string) => screen.queryByRole('header', { name });

afterEach(() => {
  jest.restoreAllMocks();
  drawn.under = [];
});

it('knows the rules of each lot on the map', () => {
  const onMap = campusPlaces.filter((p) => p.kind === 'parking');
  expect(onMap.length).toBeGreaterThan(80);
  for (const { id, lat, lon } of onMap) expect(lotOf(id)).toMatchObject({ lat, lng: lon });
});

it('tells how to pay, opens AMP Park, and gives the ways there', async () => {
  const rig = new TestRig({ now: mondayNoon });
  await openApp(rig, 'map');
  await openLot('Lot 104 East Remote');
  expect(heading('Pay with AMP Park')).toBeOnTheScreen();
  expect(screen.getByText(/visitors .* Free after 5 PM\.$/)).toBeOnTheScreen();
  expect(screen.getByText(/^UCSC's rules, read \w{3} \d+, 20\d\d\. The sign at the lot decides\.$/)).toBeOnTheScreen();
  expect(screen.getByText('Enforced')).toBeOnTheScreen();
  expect(screen.getByText('UCSC Transportation and Parking Services')).toBeOnTheScreen();
  expect(screen.getByText('Walk there')).toBeOnTheScreen();
  await tapText('Open AMP Park');
  jest.replaceProperty(Platform, 'OS', 'android');
  await tapText('Open AMP Park');
  expect(rig.urls.opened).toEqual([AMP_PARK.ios, AMP_PARK.android]);
  rig.urls.succeeds = false;
  await tapText('Open AMP Park');
  expect(screen.getByText("Couldn't open AMP Park.")).toBeOnTheScreen();
});

it('is free at night, without a way to pay', async () => {
  await openApp(new TestRig({ now: mondayNight }), 'map');
  await openLot('Lot 104 East Remote');
  expect(heading('Free now')).toBeOnTheScreen();
  expect(screen.getByText('Until Tue 7 AM.')).toBeOnTheScreen();
  expect(screen.queryByText('Open AMP Park')).toBeNull();
});

it('uses the saved permit on the card, in the list and on the map', async () => {
  const rig = new TestRig({ now: mondayNoon });
  await openApp(rig, 'map');
  expect(labelOnMap('lot-127')).toBe('Lot 127\nPermit needed');
  await goToTab('Settings');
  await tapLabel('Parking permit, None');
  await tapText('R (remote)');
  expect(screen.getByLabelText('Parking permit, R (remote)')).toBeOnTheScreen();
  expect(rig.prefs.getString('parking_permit')).toBe('R');
  await goToTab('Map');
  expect(labelOnMap('lot-127')).toBe('Lot 127\nYour permit works here');
  await tap(screen.getByRole('button', { name: 'Parking' }));
  expect(screen.getAllByText('Your permit works here').length).toBeGreaterThan(1);
  await openLot('Lot 127 West Remote');
  expect(heading('Your permit works here')).toBeOnTheScreen();
});

it('shows a lot that is tapped on the map', async () => {
  await openApp(new TestRig({ now: mondayNoon }), 'map');
  drawn.under = [{ type: 'Feature', properties: { id: 'lot-142' }, geometry: { type: 'Point', coordinates: [-122.06, 37] } }];
  await fireEvent(screen.getByTestId('maplibre-map', { includeHiddenElements: true }), 'press', { nativeEvent: { point: [1, 1], lngLat: [-122.06, 37] } });
  await settle();
  expect(heading('Check the sign')).toBeOnTheScreen();
});

it('says nothing about parking at another place', async () => {
  await openApp(new TestRig({ now: mondayNoon }), 'map');
  await openLot('Science Hill');
  expect(screen.queryByText(/The sign at the lot decides/)).toBeNull();
});

it('still offers a missing room at a college with lots', async () => {
  await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
  const search = async (text: string) => {
    await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), text);
    await settle();
    return screen.queryByText(/Can't find your room/) !== null;
  };
  expect(await search('kresge 999')).toBe(true);
  expect(await search('kresge 143')).toBe(true);
  expect(await search('lot 143')).toBe(false);
  expect(await search('143')).toBe(false);
});

it.each([['Q'], [7], [null]])('takes %p in storage for no permit', (saved) => {
  expect(new ParkingPermit(new TestRig({ prefs: saved === null ? {} : { parking_permit: saved } }).prefs).state).toBeNull();
});

it('goes back to the saved permit when the phone cannot store it', async () => {
  const { prefs } = new TestRig({ prefs: { parking_permit: 'A' } });
  const permit = new ParkingPermit(prefs);
  jest.spyOn(prefs, 'setString').mockRejectedValueOnce(new Error('disk full'));
  await expect(permit.set('R')).rejects.toThrow('disk full');
  expect(permit.state).toBe('A');
  await permit.set(null);
  expect(new ParkingPermit(prefs).state).toBeNull();
});
