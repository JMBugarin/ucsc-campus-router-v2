import * as maplibre from '@maplibre/maplibre-react-native';
import { act, fireEvent, screen, within } from 'expo-router/testing-library';
import { Keyboard, ScrollView, StyleSheet, type KeyboardEvent, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { walkTarget } from '@/features/directions/directions';
import { placeFor } from '@/features/search/place';
import type { SearchRepository } from '@/features/search/search-repository';
import { GeoPoint } from '@/lib/campus/geo';
import { openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon, testCampus, testHousing } from '@/test/helpers';
import { FakeTransit } from '@/test/fakes';
import { insets, onItsSide, scales, windows } from '@/test/landscape';
import { TestRig } from '@/test/rig';

import { checkedText, fromDoor, scrollCard } from './map-screen';
import { mapCredits, mapStyles } from './map-style';

let mockSide = 0;
let mockTop = 0;
jest.mock('react-native-safe-area-context', () => {
  const real = jest.requireActual<typeof import('react-native-safe-area-context')>('react-native-safe-area-context');
  return { ...real, useSafeAreaInsets: () => ({ ...real.useSafeAreaInsets(), top: mockTop, bottom: mockTop ? 24 : 0, left: mockSide, right: mockSide }) };
});

async function type(text: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), text);
  await settle();
}

// The module mock in __mocks__ records camera moves.
const { cameraCalls, mapLoad } = maplibre as unknown as {
  cameraCalls: { method: string; options: unknown }[];
  mapLoad: { delayMs: number };
};
const pins = (source: 'classes' | 'selected') => (screen.getByTestId(`source-${source}`).props.data as GeoJSON.FeatureCollection).features;
const { drawn } = maplibre as unknown as { drawn: { under: GeoJSON.Feature[] } };
const destinations = (urls: readonly string[]) => urls.map((u) => new URL(u).searchParams.get('daddr'));

beforeEach(() => {
  mockSide = 0;
  mockTop = 0;
  cameraCalls.length = 0;
  drawn.under = [];
  mapLoad.delayMs = 50;
});
afterEach(() => jest.restoreAllMocks());

describe('Map tab', () => {
  it('is the first thing a fresh install shows, with no schedule, on the campus map', async () => {
    await openApp(new TestRig(), 'map');
    expect(screen.getByPlaceholderText('Search a room or building')).toBeOnTheScreen();
    expect(screen.queryByText('Add your classes')).toBeNull();
    expect([...pins('classes'), ...pins('selected')]).toEqual([]);
    expect(screen.getByTestId('maplibre-map').props.mapStyle).toBe(mapStyles.light);
  });

  it('puts McHenry 1340 on floor 1 with the library directions, not on floor 3', async () => {
    await openApp(new TestRig(), 'map');
    await type('mchenry 1340');
    await tapText('McHenry Library 1340');
    expect(screen.getByText('Floor 1 · one floor below the main entrance')).toBeOnTheScreen();
    expect(screen.queryByText(/Floor 3/)).toBeNull();
    expect(screen.getByText(/Take the library elevator, not the café elevator/)).toBeOnTheScreen();
    expect(screen.getByText("From UCSC Library's published directions, read Nov 19, 2026.")).toBeOnTheScreen();
  });

  it('finds a dorm, saves it as home, and walks home from the Home chip', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');
    expect(screen.getByText('Set your home')).toBeOnTheScreen();

    await type('c9 apt 2');
    await tapText('College Nine Apartment Building 2');
    expect(screen.getByText('Housing · College Nine')).toBeOnTheScreen();
    await tapText('Set as home');
    expect(screen.getByText('Remove home')).toBeOnTheScreen();
    expect(rig.prefs.getString('home_place')).toBe('college-nine-apartment-building-2');

    await tapLabel('Clear search');
    await tapText('Home · Apartment Building 2');
    await tapText('Walk home');
    const home = testHousing.byId('college-nine-apartment-building-2')!;
    expect(destinations(rig.urls.opened)).toEqual([`${home.point.lat},${home.point.lon}`]);
  });

  it('without a home the chip says how to save one', async () => {
    await openApp(new TestRig(), 'map');
    await tapText('Set your home');
    expect(screen.getByText(/Search your dorm or apartment, like "C9 Apt 2"/)).toBeOnTheScreen();
  });

  it('searches a room, shows it, moves the map to it, and offers a walk there without a schedule', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');

    await type('kresge 3201');
    await tapText('Kresge College Academic Building 3201');
    // No published plan confirms Kresge's floors yet, so none is shown rather than one guessed.
    expect(screen.queryByText(/Floor/)).toBeNull();
    expect(screen.getByText('Not checked on foot yet.')).toBeOnTheScreen();
    expect(screen.getByText(/Walk there ends at the door nearest the room/)).toBeOnTheScreen();
    expect(pins('selected')).toHaveLength(1);
    expect(cameraCalls.at(-1)).toMatchObject({ method: 'flyTo', options: { zoom: 17.2 } });

    await tapText('Walk there');
    const target = walkTarget(testCampus, 'Kresge College Academic Building 3201')!;
    const spot = `${target.point.lat},${target.point.lon}`;
    expect(destinations(rig.urls.opened)).toEqual([spot]);

    await tapText('Bus');
    const bus = new URL(rig.urls.opened.at(-1)!);
    expect(bus.searchParams.get('dirflg')).toBe('r');
    expect(bus.searchParams.get('daddr')).toBe(spot);
  });

  it('abbreviations and typos find the room', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    expect(screen.getByText('Jack Baskin Engineering 152')).toBeOnTheScreen();
    await type('thiman 101');
    expect(screen.getAllByText(/Thimann/).length).toBeGreaterThan(0);
  });

  it('says so when nothing matches', async () => {
    await openApp(new TestRig(), 'map');
    await type('zzzz');
    expect(screen.getByText(/No match/)).toBeOnTheScreen();
  });

  it('a failing search says so and offers to try again', async () => {
    const rig = new TestRig();
    let fail = true;
    const real = rig.services().search;
    rig.search = {
      search: async (q) => {
        if (fail) throw new Error('broken');
        return real.search(q);
      },
      resolve: (l) => real.resolve(l),
    } satisfies SearchRepository;
    await openApp(rig, 'map');
    await type('BE 152');
    expect(screen.getByText('Search failed. Try again.')).toBeOnTheScreen();
    fail = false;
    await tapText('Try again');
    expect(screen.getByText('Jack Baskin Engineering 152')).toBeOnTheScreen();
  });

  it('warns when a room is not on the building list', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 15');
    const flagged = screen.getAllByText("Not on the building's room list");
    expect(flagged.length).toBeGreaterThan(0);
    await tap(flagged[0]!);
    expect(screen.getByText(/the pin marks the building/)).toBeOnTheScreen();
    expect(screen.getByText('Walk there')).toBeOnTheScreen();
  });

  it('clearing the search removes the place card', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(screen.getByText('Walk there')).toBeOnTheScreen();
    await tapLabel('Clear search');
    expect(screen.queryByText('Walk there')).toBeNull();
  });

  describe("today's classes", () => {
    const openDay = () =>
      openApp(
        new TestRig({
          stored: [
            meeting({ start: '09:00', end: '09:50', days: [0] }),
            meeting({ course: 'ABC 20', start: '11:00', end: '11:50', days: [0] }),
            meeting({ course: 'DEF 30', start: '14:40', end: '15:45', days: [0], location: 'Cowell Acad 113' }),
            meeting({ course: 'GHI 40', start: '16:00', end: '16:50', days: [0], location: 'Online' }),
          ],
          now: mondayNoon,
        }),
        'map',
      );

    it('are pinned with their times, once for each place, and a tap on a pin opens its card', async () => {
      await openDay();
      expect(pins('classes').map((f) => [f.properties!.label, f.properties!.next])).toEqual([
        ['9:00 AM XYZ 10 Lecture\n11:00 AM ABC 20 Lecture', 0],
        ['2:40 PM DEF 30 Lecture', 1],
      ]);
      drawn.under = [pins('classes')[0]!];
      await fireEvent(screen.getByTestId('maplibre-map'), 'press', { nativeEvent: { point: [1, 1], lngLat: [-122.06, 37] } });
      await settle();
      expect(screen.getByDisplayValue('Kresge College Academic Building 3201')).toBeOnTheScreen();
      expect(screen.getByText('Walk there')).toBeOnTheScreen();
      expect([pins('classes'), pins('selected')]).toEqual([[], [expect.anything()]]);
    });

    it('open their card from a screen reader too', async () => {
      await openDay();
      const map = screen.getByLabelText('Campus map');
      expect(map.props.accessibilityActions).toHaveLength(2);
      await fireEvent(map, 'accessibilityAction', { nativeEvent: { actionName: 'Kresge College Academic Building 3201' } });
      await settle();
      expect(screen.getByText('Walk there')).toBeOnTheScreen();
    });
  });

  it('a café on the map opens a card with a walk there, and does not count as a room found', async () => {
    const rig = new TestRig();
    const services = await openApp(rig, 'map');
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    drawn.under = [{ type: 'Feature', properties: { id: 'banana-joe-s-n497392843' }, geometry: { type: 'Point', coordinates: [-122.05, 37] } }];
    await fireEvent(screen.getByTestId('maplibre-map'), 'press', { nativeEvent: { point: [1, 1], lngLat: [-122.05, 37] } });
    await settle();
    expect(screen.getByDisplayValue("Banana Joe's")).toBeOnTheScreen();
    expect(screen.getByText('Café')).toBeOnTheScreen();
    await tapText('Walk there');
    expect(destinations(rig.urls.opened)).toHaveLength(1);
    expect(counted).not.toHaveBeenCalled();
  });

  it('a class shown from Today opens its card on the map and is taken', async () => {
    const services = await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }));
    await tapLabel('Show XYZ 10 Lecture on the map');
    expect(services.focusedPlace.getSnapshot()).toBeNull();
    expect(screen.getByDisplayValue('Kresge College Academic Building 3201')).toBeOnTheScreen();
    expect(screen.getByText('Walk there')).toBeOnTheScreen();
    expect(cameraCalls.at(-1)).toMatchObject({ method: 'flyTo', options: { zoom: 17.2 } });
  });

  it('a place focused before the map has loaded moves the camera once it loads', async () => {
    const focus = placeFor(testCampus, 'Kresge Acad 3201')!;
    const services = await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(focus));
    expect(services.focusedPlace.getSnapshot()).toBeNull();
    expect(screen.getByText('Walk there')).toBeOnTheScreen();
    expect(cameraCalls).toEqual([{ method: 'flyTo', options: expect.objectContaining({ zoom: 17.2 }) }]);
  });

  it('a place cleared before the map has loaded does not move the camera', async () => {
    mapLoad.delayMs = 5000;
    await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
    await tapLabel('Clear search');
    await settle(5000);
    expect(cameraCalls).toEqual([]);
  });

  it('the chosen place moves clear of the card once the card has its height', async () => {
    await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
    const padding = () => (cameraCalls.at(-1)!.options as { padding: { bottom: number } }).padding;
    const { bottom } = padding();
    await fireEvent(screen.getByTestId('place-card'), 'layout', { nativeEvent: { layout: { height: 240 } } });
    await settle(0);
    expect(padding().bottom).toBe(bottom + 240);
  });

  it('only the last place chosen before the map has loaded moves the camera', async () => {
    mapLoad.delayMs = 5000;
    const cowell = placeFor(testCampus, 'Cowell Acad 113')!;
    const services = await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
    await act(async () => services.focusedPlace.focus(cowell));
    await settle(5000);
    expect(cameraCalls).toEqual([
      { method: 'flyTo', options: expect.objectContaining({ center: [cowell.point!.lon, cowell.point!.lat] }) },
    ]);
  });

  describe('when the map loads before React commits the selection', () => {
    async function beforeLoad(withSelection = true) {
      mapLoad.delayMs = 5000;
      const services = await openApp(new TestRig(), 'map', (s) => {
        if (withSelection) s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!);
      });
      await settle(4599); // openApp already advanced 400 ms.
      expect(cameraCalls).toHaveLength(0);
      return services;
    }

    it.each([
      ['replacement', true],
      ['first selection', false],
    ] as const)('moves once to the %s', async (_, withSelection) => {
      const services = await beforeLoad(withSelection);
      const cowell = placeFor(testCampus, 'Cowell Acad 113')!;
      await act(() => {
        services.focusedPlace.focus(cowell);
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByDisplayValue(cowell.label)).toBeOnTheScreen();
      expect(cameraCalls).toEqual([
        { method: 'flyTo', options: expect.objectContaining({ center: [cowell.point!.lon, cowell.point!.lat] }) },
      ]);
    });

    it('cancels the move for a replacement without a point', async () => {
      const services = await beforeLoad();
      const cowell = placeFor(testCampus, 'Cowell Acad 113')!;
      await act(() => {
        services.focusedPlace.focus({ ...cowell, point: null });
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByDisplayValue(cowell.label)).toBeOnTheScreen();
      expect(cameraCalls).toEqual([]);
    });

    it('cancels the move on clear', async () => {
      await beforeLoad();
      await act(async () => {
        await fireEvent.press(screen.getByLabelText('Clear search'));
        jest.advanceTimersByTime(1);
      });
      expect(screen.queryByText('Walk there')).toBeNull();
      expect(cameraCalls).toEqual([]);
    });
  });

  it('hides the place card while the student searches again', async () => {
    const listeners: { event: string; listener: (e: KeyboardEvent) => void }[] = [];
    const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation((event, listener) => {
      listeners.push({ event, listener });
      return { remove: () => {} } as ReturnType<typeof Keyboard.addListener>;
    });
    const keyboard = (event: string, height: number) =>
      act(async () => {
        for (const l of listeners) if (l.event === event) l.listener({ endCoordinates: { height } } as KeyboardEvent);
      });
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(screen.getByText('Walk there')).toBeOnTheScreen();

    await keyboard('keyboardWillShow', 300);
    expect(screen.queryByText('Walk there')).toBeNull();
    await keyboard('keyboardWillHide', 0);
    expect(screen.getByText('Walk there')).toBeOnTheScreen();

    await type('c9');
    expect(screen.queryByText('Walk there')).toBeNull();
    expect(screen.getByText('College Nine Apartment Building 1')).toBeOnTheScreen();
    listen.mockRestore();
  });

  it('credits the map data behind an info button, with links, also under results and a place card', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');
    expect(screen.getByTestId('maplibre-map').props.attribution).toBe(false);
    await tapLabel('Map credits');
    for (const { label } of mapCredits) expect(screen.getByRole('link', { name: label })).toBeOnTheScreen();
    await tapText('Terrain: Mapzen/AWS Terrain Tiles');
    expect(rig.urls.opened).toEqual(['https://registry.opendata.aws/terrain-tiles/']);
    await tapText('Close');
    expect(screen.queryByText('OpenFreeMap')).toBeNull();
    await type('BE 152');
    expect(screen.getByLabelText('Map credits')).toBeOnTheScreen();
    await tapText('Jack Baskin Engineering 152');
    expect(screen.getByLabelText('Map credits')).toBeOnTheScreen();
  });

  it('keeps the search field, the chips and the place card clear of the camera in landscape', async () => {
    mockSide = 62;
    await openApp(new TestRig(), 'map');
    const inside = (n: TestInstance | null): boolean =>
      n !== null && (StyleSheet.flatten(n.props.style as ViewStyle | undefined)?.paddingLeft === 78 || inside(n.parent));
    expect(inside(screen.getByPlaceholderText('Search a room or building'))).toBe(true);
    expect(inside(screen.getByText('Set your home'))).toBe(true);
    await type('mchenry 1340');
    await tapText('McHenry Library 1340');
    expect(inside(screen.getByText('Walk there'))).toBe(true);
  });

  it('pins actions only with room for the measured name and another line', () => {
    for (const [, height] of windows) for (const scale of scales) for (const safe of insets) {
      const room = Math.min(height * 0.6, height - safe.top - Math.max(12, safe.bottom) - 114 - 52);
      for (const buttons of [62, 110, 168]) for (const name of [25 * scale, 75 * scale]) {
        expect(scrollCard(room, name, buttons, scale)).toBe(room - 42 - buttons - name < Math.ceil(20 * scale));
      }
    }
  });

  it.each([
    [808, 360, 1, 'c9 apt 2', 'College Nine Apartment Building 2'],
    [808, 360, 1, 'kresge 3201', 'Kresge College Academic Building 3201'],
    [808, 360, 1, 'science hill', 'Science Hill bus stop'],
    [718, 320, 1, 'c9 apt 2', 'College Nine Apartment Building 2'],
    [375, 667, 3.571, 'c9 apt 2', 'College Nine Apartment Building 2'],
  ] as const)('scrolls the actions at %d × %d, %dx, %s', async (width, height, scale, query, name) => {
    const phone = onItsSide(scale, width, height);
    try {
      mockTop = height <= 360 ? 52 : 0;
      await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
      const search = screen.container.queryAll((n) => n.props.onLayout && within(n).queryByPlaceholderText('Search a room or building')).at(-1)!;
      await fireEvent(search, 'layout', { nativeEvent: { layout: { height: 52 } } });
      await type(query);
      await tapText(name);
      await settle();
      ScrollView.prototype.flashScrollIndicators.mockClear();
      await measureCard(name, scale > 1 ? 360 : 25, scale > 1 ? 300 : query === 'c9 apt 2' ? 110 : 62);
      const card = screen.container.queryAll((n) => n.type === 'RCTScrollView' && within(n).queryByText(name) !== null).at(-1)!;
      expect(within(card).getByText('Walk there')).toBeOnTheScreen();
      expect(card.props.persistentScrollbar).toBe(true);
      expect(ScrollView.prototype.flashScrollIndicators).toHaveBeenCalledTimes(1);
      if (query === 'c9 apt 2') expect(within(card).getByText('Set as home')).toBeOnTheScreen();
      if (query === 'science hill') {
        expect(within(card).getAllByText(/Can't load bus times|Walk there/)[0]).toHaveTextContent("Can't load bus times");
      }
    } finally {
      await phone.upright();
    }
  });

  it.each([
    [1, 48, 211, false],
    [1.5, 62, 197, true],
  ])('keeps the place card below the search field in landscape, with its buttons in reach (text size %dx)', async (fontScale, field, room, scrolls) => {
    const phone = onItsSide(fontScale);
    await openApp(new TestRig(), 'map');
    const around = screen.container.queryAll((n) => n.props.onLayout !== undefined && within(n).queryByPlaceholderText('Search a room or building') !== null).at(-1)!;
    await fireEvent(around, 'layout', { nativeEvent: { layout: { height: field } } });
    await type('mchenry 1340');
    await tapText('McHenry Library 1340');
    await measureCard('McHenry Library 1340', 25 * fontScale, fontScale > 1 ? 120 : 62);
    const words = screen.container.queryAll((n) => n.type === 'RCTScrollView' && within(n).queryByText(/^Floor 1/) !== null).at(-1)!;
    expect(words.parent).toHaveStyle({ maxHeight: room });
    expect(within(words).queryByText('Walk there') !== null).toBe(scrolls);
    expect(screen.getByText('Walk there')).toBeOnTheScreen();
    await phone.upright();
  });

  it('choosing a place counts toward the weekly count', async () => {
    const services = await openApp(new TestRig(), 'map');
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(counted).toHaveBeenCalledTimes(1);
  });
});

describe('place card text', () => {
  const guide = { checked: '2026-11-19', source: 'walk', url: null, cite: null, access: null, doorLabel: null, wing: null, note: null, steps: [], stepFree: null, elevator: null };

  it('says how and when a room was checked', () => {
    expect(checkedText(guide)).toBe('Checked on foot Nov 19, 2026.');
    expect(checkedText({ ...guide, source: 'student-tip' })).toBe('From a student tip, checked Nov 19, 2026.');
    expect(checkedText({ ...guide, source: 'published' })).toBe("From UCSC's published directions, read Nov 19, 2026.");
    expect(checkedText({ ...guide, checked: 'autumn' })).toBe('Checked on foot autumn.');
  });

  it('rounds the distance from the door to 5 m and gives a direction', () => {
    const door = new GeoPoint(36.99, -122.06);
    expect(fromDoor(door, door)).toBe('Walk there ends at the door nearest the room.');
    expect(fromDoor(door, new GeoPoint(36.99006, -122.06))).toBe(
      'Walk there ends at the door nearest the room; the room is about 5 m north of it.',
    );
    expect(fromDoor(door, new GeoPoint(36.9898, -122.06))).toBe(
      'Walk there ends at the door nearest the room; the room is about 20 m south of it.',
    );
  });
});

async function measureCard(name: string, title: number, buttons: number) {
  await fireEvent(screen.getByText(name), 'layout', { nativeEvent: { layout: { height: title } } });
  const layout = (height: number, width = 300) => ({ nativeEvent: { layout: { width, height } } });
  const home = screen.queryByTestId('home-action');
  if (home) await fireEvent(home, 'layout', layout(48));
  const measure = screen.queryByTestId('side-by-side-measure', { includeHiddenElements: true });
  if (measure) {
    for (const child of measure.children) if (typeof child !== 'string') await fireEvent(child, 'layout', layout(50, 100));
    await fireEvent(measure.parent!, 'layout', layout(50));
    await fireEvent(screen.getByTestId('side-by-side'), 'layout', layout(buttons - 12 - (home ? 48 : 0)));
  } else {
    await fireEvent(screen.getByRole('button', { name: 'Walk there' }).parent!, 'layout', layout(50));
  }
}
