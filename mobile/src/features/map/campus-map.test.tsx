import * as maplibre from '@maplibre/maplibre-react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { ServicesProvider } from '@/app-services';
import { placeFor, type Place } from '@/features/search/place';
import { settle } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { testCampus } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { deviceAccessibility, LookProvider } from '@/theme/accessibility';

import { CampusMap } from './campus-map';
import { campusPlaces, kindOf, markedPlaces, placeFromMarker } from './campus-places';
import { layersOf, lngLatOf, mapStyles } from './map-style';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

const { cameraCalls, drawn } = maplibre as unknown as {
  cameraCalls: { method: string; options: { center: [number, number]; zoom: number; duration?: number; padding: object } }[];
  drawn: { under: GeoJSON.Feature[] | Promise<GeoJSON.Feature[]>; near: GeoJSON.Feature[]; point: [number, number]; opensAt: number | Promise<number> };
};

const kresge = placeFor(testCampus, 'Kresge Acad 3201')!;
const cowell = placeFor(testCampus, 'Cowell Acad 113')!;
const services = new TestRig({ transit: new FakeTransit() }).appServices();
const onSelect = jest.fn<void, [Place]>();

type Props = Partial<Parameters<typeof CampusMap>[0]>;
const element = (props: Props) => (
  <ServicesProvider services={services}>
    <LookProvider supported={false} environment={deviceAccessibility}>
      <CampusMap page="/" selected={null} classPins={[]} cover={{}} onSelect={onSelect} {...props} />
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

async function moveMap(userInteraction = true) {
  await fireEvent(screen.getByTestId('maplibre-map'), 'regionWillChange', { nativeEvent: { userInteraction } });
}

beforeEach(() => {
  jest.useFakeTimers();
  cameraCalls.length = 0;
  Object.assign(drawn, { under: [], near: [], point: [200, 200], opensAt: 16 });
  onSelect.mockClear();
  colorScheme.mockReturnValue('light');
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => jest.restoreAllMocks());

describe('campus map', () => {
  it("shows the web map's places, with parking apart so that it clusters", async () => {
    await open();
    expect(features('places').length + features('parking').length).toBe(markedPlaces(null, false).length);
    expect(kinds('places')).toEqual(['academic', 'college', 'dining', 'ebike', 'housing', 'landmark', 'library', 'transit']);
    expect(kinds('parking')).toEqual(['parking']);
    expect(screen.getByTestId('source-parking').props).toMatchObject({ cluster: true, clusterRadius: 44, clusterMaxZoom: 16 });
    expect(screen.getByTestId('layer-place-pin-minor').props.minzoom).toBe(15.8);
    expect(screen.getByTestId('layer-parking-pin').props.minzoom).toBe(16.5);
  });

  it('shows one category only, also from afar', async () => {
    const update = await open({ category: 'dining' });
    expect(kinds('places')).toEqual(['dining']);
    expect(features('parking')).toEqual([]);
    expect(screen.getByTestId('layer-place-pin-minor').props.minzoom).toBe(0);
    expect(screen.getByTestId('layer-parking-pin').props.minzoom).toBe(0);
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

  it('draws the markers again on Android once the pictures of a new style are there', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await open({ selected: kresge });
    const data = () => JSON.stringify(screen.getByTestId('source-selected-name').props.data);
    const styleLoads = () => fireEvent(screen.getByTestId('maplibre-map'), 'didFinishLoadingStyle');
    let before = data();
    for (let n = 0; n < 2; n++) {
      await styleLoads();
      await settle(500);
      await styleLoads();
      await settle(900);
      expect(data()).toBe(before);
      await settle(200);
      expect(data()).not.toBe(before);
      expect(features('selected-name')).toHaveLength(1);
      before = data();
    }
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

    it.each([
      ['a class', { classPins: [{ place: cowell, label: '2:40 PM DEF 30 Lecture', next: true }] }],
      ['the chosen place', { selected: cowell }],
    ])('on the name of %s opens it, not a building beside its pin', async (_, props) => {
      await open(props);
      drawn.under = [marker('mchenry-library', -122.0601, 37), marker(cowell.label, -122.065, 37)];
      await tapMap();
      expect(onSelect.mock.calls).toEqual([[cowell]]);
    });

    it('opens up a parking cluster, which stays there when the panel makes room', async () => {
      const classPins = [{ place: cowell, label: '2:40 PM DEF 30 Lecture', next: true }];
      const update = await open({ classPins });
      drawn.under = [marker('', -122.05, 36.99, { cluster_id: 7, point_count: 3 })];
      await tapMap();
      await update({ classPins, cover: { bottom: 400 } });
      expect(cameraCalls.map((c) => c.options.center)).toEqual([lngLatOf(cowell.point!), [-122.05, 36.99]]);
    });

    it('opens up a parking cluster', async () => {
      await open();
      drawn.under = [marker('', -122.05, 36.99, { cluster_id: 7, point_count: 3 })];
      await tapMap();
      expect(onSelect).not.toHaveBeenCalled();
      expect(cameraCalls).toMatchObject([{ method: 'easeTo', options: { center: [-122.05, 36.99], zoom: 16.5, duration: 450 } }]);
    });
  });

  describe('a tap that the map answers late', () => {
    const library = marker('mchenry-library', -122.06, 37);
    const heldTap = async () => {
      const answer = Promise.withResolvers<GeoJSON.Feature[]>();
      drawn.under = answer.promise;
      await tapMap();
      return async (found: GeoJSON.Feature) => {
        answer.resolve([found]);
        await settle(0);
      };
    };

    it('gives way to a newer one', async () => {
      await open();
      const first = await heldTap();
      const second = await heldTap();
      await second(library);
      await first(marker('baskin-engineering', -122.06, 37));
      expect(onSelect.mock.calls.map(([p]) => p.label)).toEqual(['McHenry Library']);
    });

    it.each([
      ['page', { page: '/schedule' }],
      ['place', { selected: cowell }],
    ])('opens nothing once another %s is open', async (_, next) => {
      const update = await open();
      const answer = await heldTap();
      await update(next);
      cameraCalls.length = 0;
      await answer(library);
      expect(onSelect).not.toHaveBeenCalled();
      await (await heldTap())(library);
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['page', { page: '/schedule' }],
      ['place', { selected: cowell }],
    ])('opens nothing if another %s opened between the finger and the tap', async (_, next) => {
      const update = await open();
      const finger = () => fireEvent(screen.getByTestId('campus-map', { includeHiddenElements: true }), 'touchStart');
      drawn.under = [library];
      await finger();
      await update(next);
      await tapMap();
      expect(onSelect).not.toHaveBeenCalled();
      await finger();
      await tapMap();
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it('leaves the camera to a newer one when it was on a parking cluster', async () => {
      await open();
      const first = await heldTap();
      await (await heldTap())(library);
      await first(marker('', -122.05, 36.99, { cluster_id: 7, point_count: 3 }));
      expect(cameraCalls).toEqual([]);
    });

    it('leaves the camera to a newer one while the zoom of a parking cluster is not known', async () => {
      await open();
      const opensAt = Promise.withResolvers<number>();
      Object.assign(drawn, { under: [marker('', -122.05, 36.99, { cluster_id: 7, point_count: 3 })], opensAt: opensAt.promise });
      await tapMap();
      await (await heldTap())(library);
      opensAt.resolve(16);
      await settle(0);
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(cameraCalls).toEqual([]);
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

  describe('the position on a route', () => {
    const half = { top: 60, bottom: 400 };
    const route = { leave: 0, arrive: 60_000, steps: [{ text: '', line: [[-122.06, 36.99], [-122.055, 37]] as [number, number][] }] };
    const at = (lat: number) => ({ route, cover: half, position: { lat, lon: -122.058 } });
    const follow = () => screen.queryByLabelText('Follow my location');

    it('stays in the free part of the map', async () => {
      const update = await open({ route, cover: half });
      cameraCalls.length = 0;
      await update(at(36.991));
      await update(at(36.992));
      expect(cameraCalls).toMatchObject([36.991, 36.992].map((lat) => (
        { method: 'easeTo', options: { center: [-122.058, lat], zoom: 17.2, padding: { ...half, left: 0, right: 0 } } }
      )));
      await update({ ...at(36.992), cover: { top: 60, bottom: 150 } });
      expect(cameraCalls.at(-1)).toMatchObject({ options: { center: [-122.058, 36.992], padding: { bottom: 150 } } });
    });

    it('is left alone after a drag, until the student taps the button', async () => {
      const update = await open(at(36.991));
      expect(follow()).toBeNull();
      cameraCalls.length = 0;
      await moveMap();
      await update(at(36.992));
      await update({ ...at(36.992), route: { ...route, steps: [{ text: '', line: [[-122.06, 36.98], [-122.05, 37]] }] } });
      await update({ ...at(36.992), cover: { top: 60, bottom: 150 } });
      expect(cameraCalls).toEqual([]);
      await fireEvent.press(follow()!);
      await settle(0);
      expect(cameraCalls).toMatchObject([{ method: 'easeTo', options: { center: [-122.058, 36.992] } }]);
      expect(follow()).toBeNull();
      await update(at(36.993));
      expect(cameraCalls).toHaveLength(2);
    });

    it('keeps the zoom that the student chose', async () => {
      const update = await open(at(36.991));
      await fireEvent.press(screen.getByLabelText('Zoom out'));
      await settle(300);
      await update(at(36.992));
      expect(cameraCalls.at(-1)!.options).toMatchObject({ center: [-122.058, 36.992], zoom: 16.2 });
    });

    it('jumps with Reduce Motion', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      const update = await open({ route, cover: half });
      cameraCalls.length = 0;
      await update(at(36.991));
      expect(cameraCalls.map((c) => c.method)).toEqual(['jumpTo']);
    });

    it('gives the map back at the end, and follows the next route afresh', async () => {
      const update = await open(at(36.991));
      await moveMap();
      await update({ route, cover: half });
      expect(follow()).toBeNull();
      cameraCalls.length = 0;
      await update(at(36.991));
      expect(cameraCalls).toHaveLength(1);
    });
  });

  describe("the day's classes", () => {
    const pins = [kresge, cowell].map((place) => ({ place, label: place.label, next: false }));
    const half = { top: 60, bottom: 400 };

    it('are all in the visible part beside the toolbar, with north up', async () => {
      await open({ classPins: pins, cover: half });
      expect(cameraCalls).toHaveLength(1);
      const { method, options } = cameraCalls[0]!;
      expect(method).toBe('flyTo');
      expect(options).toMatchObject({ bearing: 0, pitch: 0, duration: 900, padding: { ...half, right: 40 } });
      const [a, b] = pins.map(({ place }) => lngLatOf(place.point!));
      expect(options.center[0]).toBeCloseTo((a![0] + b![0]) / 2, 9);
      const points = 512 * 2 ** options.zoom;
      const apart = (Math.abs(a![0] - b![0]) / 360) * points;
      expect(apart).toBeCloseTo(750 - 120 - 40, 0);
      expect(options.zoom).toBeLessThan(16.5);
    });

    it('come no closer than on the web, also when there is one', async () => {
      await open({ classPins: pins.slice(1) });
      expect(cameraCalls).toMatchObject([{ options: { center: lngLatOf(cowell.point!), zoom: 16.5 } }]);
    });

    it('give way to a chosen place and come back after it', async () => {
      const update = await open({ classPins: pins });
      await update({ selected: kresge });
      await update({ classPins: pins });
      expect(cameraCalls.map((c) => c.options.zoom > 17)).toEqual([false, true, false]);
    });

    it('move again when the panel changes, but not once the student moved the map', async () => {
      const update = await open({ classPins: pins });
      await update({ classPins: pins, cover: half });
      expect(cameraCalls).toHaveLength(2);
      await moveMap();
      await update({ classPins: pins });
      expect(cameraCalls).toHaveLength(2);
      await update({ classPins: pins.slice(0, 1) });
      expect(cameraCalls).toHaveLength(3);
    });
  });

  it('says when a finger moves it, and leaves the camera to the student', async () => {
    const onMove = jest.fn();
    const update = await open({ selected: kresge, cover: { bottom: 400 }, onMove });
    await moveMap(false);
    expect(onMove).not.toHaveBeenCalled();
    drawn.point = [200, 1300];
    await moveMap();
    expect(onMove).toHaveBeenCalledTimes(1);
    await update({ selected: kresge, cover: { bottom: 150 }, onMove });
    expect(cameraCalls).toHaveLength(1);
    await update({ selected: kresge, cover: { bottom: 400 }, onMove });
    expect(cameraCalls.map((c) => c.method)).toEqual(['flyTo', 'easeTo']);
  });

  describe('the toolbar', () => {
    const press = async (label: string) => {
      await fireEvent.press(screen.getByLabelText(label));
      await settle(0);
    };

    it('zooms by one step around the visible part, also twice in a row', async () => {
      await open({ cover: { top: 60, bottom: 400 } });
      await press('Zoom in');
      await press('Zoom in');
      await press('Zoom out');
      expect(cameraCalls.map((c) => c.options.zoom)).toEqual([16.3, 17.3, 16.3]);
      expect(cameraCalls[0]).toMatchObject({ method: 'easeTo', options: { center: [-122.06, 37], duration: 220, padding: { top: 60, bottom: 400 } } });
    });

    it('stops at the closest zoom', async () => {
      await open();
      for (let i = 0; i < 6; i++) await press('Zoom in');
      expect(cameraCalls.at(-1)!.options.zoom).toBe(19.5);
    });

    it('turns north up again, only when the map is turned', async () => {
      await open();
      const turn = (bearing: number) => fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', { nativeEvent: { zoom: 16, bearing } });
      await turn(359.5);
      expect(screen.queryByLabelText('Reset north')).toBeNull();
      await turn(300);
      await press('Reset north');
      expect(cameraCalls).toMatchObject([{ options: { bearing: 0, pitch: 0 } }]);
      await turn(0);
      expect(screen.queryByLabelText('Reset north')).toBeNull();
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
