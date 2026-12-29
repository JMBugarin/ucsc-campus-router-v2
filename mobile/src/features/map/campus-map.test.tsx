import * as maplibre from '@maplibre/maplibre-react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { ServicesProvider } from '@/app-services';
import { placeFor, type Place } from '@/features/search/place';
import { settle } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { testCampus } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { deviceAccessibility, LookProvider } from '@/theme/accessibility';

import { CampusMap } from './campus-map';
import { campusPlaces, kindOf, placeFromMarker } from './campus-places';
import { layersOf, lngLatOf, mapStyles } from './map-style';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

const { cameraCalls, drawn } = maplibre as unknown as {
  cameraCalls: { method: string; options: { center: [number, number]; zoom: number; duration?: number; padding: object } }[];
  drawn: { under: GeoJSON.Feature[]; near: GeoJSON.Feature[]; point: [number, number] };
};

const kresge = placeFor(testCampus, 'Kresge Acad 3201')!;
const cowell = placeFor(testCampus, 'Cowell Acad 113')!;
const services = new TestRig({ transit: new FakeTransit() }).appServices();
const onSelect = jest.fn<void, [Place]>();

type Props = Partial<Parameters<typeof CampusMap>[0]>;
const element = (props: Props) => (
  <ServicesProvider services={services}>
    <LookProvider supported={false} environment={deviceAccessibility}>
      <CampusMap selected={null} classPins={[]} cover={{}} onSelect={onSelect} {...props} />
    </LookProvider>
  </ServicesProvider>
);

async function open(props: Props = {}) {
  const view = await render(element(props));
  await settle();
  return async (next: Props) => {
    await view.rerender(element(next));
    await settle(0);
  };
}

const features = (source: string) => (screen.getByTestId(`source-${source}`).props.data as GeoJSON.FeatureCollection).features;
const kinds = (source: string) => [...new Set(features(source).map((f) => f.properties!.kind as string))].sort();
const marker = (id: string, lon: number, lat: number, properties: object = {}): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { id, ...properties },
  geometry: { type: 'Point', coordinates: [lon, lat] },
});

async function tapMap() {
  await fireEvent(screen.getByTestId('maplibre-map'), 'press', { nativeEvent: { point: [100, 100], lngLat: [-122.06, 37] } });
  await settle(0);
}

beforeEach(() => {
  jest.useFakeTimers();
  cameraCalls.length = 0;
  Object.assign(drawn, { under: [], near: [], point: [200, 200] });
  onSelect.mockClear();
  colorScheme.mockReturnValue('light');
});
afterEach(() => jest.restoreAllMocks());

describe('campus map', () => {
  it("shows the web map's places, with parking apart so that it clusters", async () => {
    await open();
    expect(features('places').length + features('parking').length).toBe(campusPlaces.length);
    expect(kinds('places')).toEqual(['academic', 'college', 'dining', 'housing', 'landmark', 'library', 'transit']);
    expect(kinds('parking')).toEqual(['parking']);
    expect(screen.getByTestId('source-parking').props).toMatchObject({ cluster: true, clusterRadius: 44, clusterMaxZoom: 16 });
    expect(screen.getByTestId('layer-place-pin-minor').props.minzoom).toBe(15.8);
  });

  it('shows one category only, also from afar', async () => {
    const update = await open({ category: 'dining' });
    expect(kinds('places')).toEqual(['dining']);
    expect(features('parking')).toEqual([]);
    expect(screen.getByTestId('layer-place-pin-minor').props.minzoom).toBe(0);
    await update({ category: 'parking' });
    expect(features('places')).toEqual([]);
    expect(kinds('parking')).toEqual(['parking']);
  });

  it("draws every layer that the web map has for its own data, in its order, with the dots apart from text that needs a font", async () => {
    await open();
    for (const source of ['parking', 'places', 'classes', 'selected'])
      for (const { id } of layersOf('light', source)) expect(screen.getByTestId(`layer-${id}`)).toBeOnTheScreen();
    const above = (id: string) => screen.getByTestId(`layer-${id}`).props.afterId as string | undefined;
    expect(above('selected-pin')).toBe('selected-ring');
    expect(above('selected-ring')).toBe('class-label');
    expect(above('place-pin')).toBe('parking-pin');
    expect(above('parking-cluster')).toBeUndefined();
    expect(within(screen.getByTestId('source-classes')).queryByTestId('layer-class-label')).toBeNull();
    expect(within(screen.getByTestId('source-selected')).queryByTestId('layer-selected-pin')).toBeNull();
  });

  it('changes with the theme while it is open', async () => {
    const update = await open();
    const ring = () => (screen.getByTestId('layer-selected-ring').props.paint as { 'circle-color': string })['circle-color'];
    expect(screen.getByTestId('maplibre-map').props.mapStyle).toBe(mapStyles.light);
    expect(ring()).toBe('#0b6fe0');
    colorScheme.mockReturnValue('dark');
    await update({ cover: { top: 1 } });
    expect(screen.getByTestId('maplibre-map').props.mapStyle).toBe(mapStyles.dark);
    expect(ring()).toBe('#5ac8fa');
  });

  it('draws the chosen place with its kind, and the classes with their labels', async () => {
    await open({ selected: kresge, classPins: [{ place: cowell, label: '2:40 PM DEF 30 Lecture', next: true }] });
    expect(features('selected')).toMatchObject([{ properties: { name: kresge.label, kind: 'room' }, geometry: { coordinates: lngLatOf(kresge.point!) } }]);
    expect(features('classes')).toMatchObject([{ properties: { label: '2:40 PM DEF 30 Lecture', next: 1 } }]);
  });

  describe('a tap', () => {
    it('opens the marker under the finger before a closer one beside it', async () => {
      await open();
      drawn.under = [marker('baskin-engineering', -122.0632, 37.0004)];
      drawn.near = [marker('mchenry-library', -122.06, 37)];
      await tapMap();
      expect(onSelect.mock.calls.map(([p]) => p.label)).toEqual(['Jack Baskin Engineering']);
    });

    it('opens the closest marker in reach when it hits none', async () => {
      await open();
      drawn.near = [marker('baskin-engineering', -122.0632, 37.0004), marker('mchenry-library', -122.0601, 37)];
      await tapMap();
      expect(onSelect.mock.calls.map(([p]) => p.label)).toEqual(['McHenry Library']);
    });

    it('opens the room of a class, and nothing on the bare map', async () => {
      await open({ classPins: [{ place: cowell, label: '2:40 PM DEF 30 Lecture', next: true }] });
      await tapMap();
      expect(onSelect).not.toHaveBeenCalled();
      drawn.under = [marker(cowell.label, -122.06, 37)];
      await tapMap();
      expect(onSelect).toHaveBeenCalledWith(cowell);
    });

    it('opens up a parking cluster', async () => {
      await open();
      drawn.under = [marker('', -122.05, 36.99, { cluster_id: 7, point_count: 3 })];
      await tapMap();
      expect(onSelect).not.toHaveBeenCalled();
      expect(cameraCalls).toMatchObject([{ method: 'easeTo', options: { center: [-122.05, 36.99], zoom: 16.5, duration: 450 } }]);
    });
  });

  describe('the camera', () => {
    const half = { top: 60, bottom: 400 };

    it('flies to the chosen place in the room beside the panel, for as long as on the web', async () => {
      await open({ selected: kresge, cover: half });
      expect(cameraCalls).toMatchObject([
        { method: 'flyTo', options: { center: lngLatOf(kresge.point!), zoom: 17.2, duration: 900, padding: { top: 60, right: 0, bottom: 400, left: 0 } } },
      ]);
    });

    it('stays closer than that when the student zoomed in', async () => {
      const update = await open();
      await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', { nativeEvent: { zoom: 18.4 } });
      await update({ selected: kresge });
      expect(cameraCalls[0]!.options.zoom).toBe(18.4);
    });

    it('flies on to the new middle when the panel changes on the way', async () => {
      const update = await open({ selected: kresge });
      await update({ selected: kresge, cover: half });
      expect(cameraCalls.map((c) => c.method)).toEqual(['flyTo', 'flyTo']);
      expect(cameraCalls[1]!.options.padding).toMatchObject(half);
    });

    it.each([
      ['behind it', [200, 1200], ['flyTo', 'easeTo']],
      ['clear of it', [200, 300], ['flyTo']],
      ['off the screen', [200, -300], ['flyTo']],
    ] as const)('after the panel grows, a chosen place %s', async (_, point, methods) => {
      const update = await open({ selected: kresge });
      await settle(1000);
      drawn.point = [...point];
      await update({ selected: kresge, cover: half });
      expect(cameraCalls.map((c) => c.method)).toEqual(methods);
    });

    it('jumps with Reduce Motion', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      const update = await open();
      await update({ selected: kresge });
      expect(cameraCalls.map((c) => c.method)).toEqual(['jumpTo']);
      expect(cameraCalls[0]!.options).not.toHaveProperty('duration');
    });
  });

  it("offers each class to a screen reader, which can't reach a layer", async () => {
    await open({ classPins: [{ place: cowell, label: '2:40 PM DEF 30 Lecture', next: true }] });
    const map = screen.getByLabelText('Campus map');
    expect(map.props.accessibilityActions).toEqual([{ name: cowell.label, label: cowell.label }]);
    await act(() => fireEvent(map, 'accessibilityAction', { nativeEvent: { actionName: cowell.label } }));
    expect(onSelect).toHaveBeenCalledWith(cowell);
  });
});

describe('places on the map', () => {
  it('open the same place as search does for each building, home and METRO stop, else their own', () => {
    for (const p of campusPlaces) {
      const place = placeFromMarker(services, p.id)!;
      expect(place.buildingId).toBe(p.id);
      expect(place.point).not.toBeNull();
      expect(kindOf(place)).toBe(p.kind);
      expect(place.isHousing).toBe(p.kind === 'housing');
    }
    expect(placeFromMarker(services, 'stop-science-hill')?.stops?.length ?? 0).toBeGreaterThan(0);
    expect(placeFromMarker(services, 'banana-joe-s-n497392843')).toMatchObject({ label: "Banana Joe's", subtitle: 'Café' });
    expect(placeFromMarker(services, 'nowhere')).toBeNull();
  });
});
