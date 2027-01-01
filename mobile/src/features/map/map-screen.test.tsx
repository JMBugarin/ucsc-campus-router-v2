import * as maplibre from '@maplibre/maplibre-react-native';
import { act, fireEvent, screen, within } from 'expo-router/testing-library';
import { BackHandler, Dimensions, StyleSheet, type ViewStyle } from 'react-native';

import type { Tab } from '@/features/navigation/tabs';
import { placeFor } from '@/features/search/place';
import type { SearchRepository } from '@/features/search/search-repository';
import { GeoPoint } from '@/lib/campus/geo';
import { doubleTap, goToTab, openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon, testCampus } from '@/test/helpers';
import { FakeTransit } from '@/test/fakes';
import { onItsSide } from '@/test/landscape';
import { TestRig } from '@/test/rig';
import { utcMs } from '@/lib/time/tz-date-time';

import { mapCredits, mapStyles } from './map-style';
import { checkedText, fromDoor } from './place-page';
import { searchMapPlaces } from './campus-places';

async function type(text: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), text);
  await settle();
}

// The module mock in __mocks__ records camera moves.
const { cameraCalls, mapLoad } = maplibre as unknown as {
  cameraCalls: { method: string; options: unknown }[];
  mapLoad: { delayMs: number };
};
const pins = (source: 'classes' | 'selected') => (screen.getByTestId(`source-${source}`, { includeHiddenElements: true }).props.data as GeoJSON.FeatureCollection).features;
const { drawn } = maplibre as unknown as { drawn: { under: GeoJSON.Feature[] | Promise<GeoJSON.Feature[]> } };
/** The place that the page describes. */
const opened = (name: string) => screen.getByRole('header', { name });
const height = () => screen.getByLabelText('Panel height').props.accessibilityValue.text as string;
async function tapMarker(marker: GeoJSON.Feature | Promise<GeoJSON.Feature[]>) {
  drawn.under = marker instanceof Promise ? marker : [marker];
  await fireEvent(screen.getByTestId('maplibre-map', { includeHiddenElements: true }), 'press', { nativeEvent: { point: [1, 1], lngLat: [-122.06, 37] } });
  await settle();
}
const cafe: GeoJSON.Feature = { type: 'Feature', properties: { id: 'banana-joe-s-n497392843' }, geometry: { type: 'Point', coordinates: [-122.05, 37] } };

const [window, device] = [Dimensions.get('window'), Dimensions.get('screen')];
beforeEach(() => {
  Dimensions.set({ window: { width: 402, height: 874, scale: 3, fontScale: 1 }, screen: device });
  cameraCalls.length = 0;
  drawn.under = [];
  mapLoad.delayMs = 50;
});
afterEach(() => {
  jest.restoreAllMocks();
  Dimensions.set({ window, screen: device });
});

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
    expect(screen.getByText('Classroom · Floor 1 · one floor below the main entrance')).toBeOnTheScreen();
    expect(screen.queryByText(/Floor 3/)).toBeNull();
    expect(screen.getByText(/Take the library elevator, not the café elevator/)).toBeOnTheScreen();
    expect(screen.getByText("From UCSC Library's published directions, read Nov 19, 2026.")).toBeOnTheScreen();
  });

  it('finds a dorm, saves it as home, and walks home from the start list', async () => {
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
    await tapText('Apartment Building 2 · College Nine');
    await tapText('Directions');
    expect(screen.getByText('Start from')).toBeOnTheScreen();
    expect(rig.urls.opened).toEqual([]);
  });

  it.each([320, 360])('routes from home and offers a destination-only link at %i points', async (width) => {
    Dimensions.set({ window: { width, height: 680, scale: 3, fontScale: 3.57 }, screen: device });
    const rig = new TestRig({
      prefs: { home_place: 'college-nine-apartment-building-2', appearance: 'dark' },
      now: Date.parse('2027-01-11T03:00:00-08:00'),
    });
    await openApp(rig, 'map');
    await tapText('McHenry Library');
    await tapText('Directions');
    await tapText('Home');
    await settle();
    expect(screen.getByText(/^\d+ min$/)).toBeOnTheScreen();
    expect(screen.getByText(/^\d+:\d\d AM ETA$/)).toBeOnTheScreen();
    expect(screen.getByText(/No buses running/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Bus', disabled: true })).toBeOnTheScreen();
    expect(screen.getByTestId('source-directions', { includeHiddenElements: true }).props.data.features.length).toBeGreaterThan(0);
    expect(rig.urls.opened).toHaveLength(0);
    await tapText('Open in Apple Maps');
    const url = new URL(rig.urls.opened[0]!);
    expect(url.searchParams.has('daddr')).toBe(true);
    expect(url.searchParams.has('saddr')).toBe(false);
  });

  it('starts from a bus stop, also without the transit service', async () => {
    const services = await openApp(new TestRig(), 'map');
    await tapText('McHenry Library');
    await tapText('Directions');
    await type('science hill');
    await tapText('Science Hill stop');
    expect(services.directions.state?.from?.label).toMatch(/Science Hill/);
  });

  it('without a home it lists every home under its college', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');
    await tapText('Set your home');
    expect(screen.getByRole('button', { name: 'Housing', selected: true })).toBeOnTheScreen();
    expect(opened('College Nine')).toBeOnTheScreen();
    await tapText('College Nine Apartment Building 2');
    await tapText('Set as home');
    expect(rig.prefs.getString('home_place')).toBe('college-nine-apartment-building-2');
  });

  it('searches a room, shows it, moves the map to it, and offers a walk there without a schedule', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');

    await type('kresge 3201');
    await tapText('Kresge College Academic Building 3201');
    // No published plan confirms Kresge's floors yet, so none is shown rather than one guessed.
    expect(screen.queryByText(/Floor/)).toBeNull();
    expect(screen.getByText('Not checked on foot yet.')).toBeOnTheScreen();
    expect(screen.getByText(/Directions end at the door nearest the room/)).toBeOnTheScreen();
    expect(pins('selected')).toHaveLength(1);
    expect(cameraCalls.at(-1)).toMatchObject({ method: 'flyTo', options: { zoom: 17.2 } });

    await tapText('Directions');
    expect(screen.getByText('Start from')).toBeOnTheScreen();
    expect(rig.urls.opened).toEqual([]);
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
    expect(screen.getByText('Directions')).toBeOnTheScreen();
  });

  it('clearing the search closes the place', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(screen.getByText('Directions')).toBeOnTheScreen();
    await tapLabel('Clear search');
    expect(screen.queryByText('Directions')).toBeNull();
  });

  describe('class pin destinations', () => {
    const cowell = meeting({ course: 'ABC 20', location: 'Cowell Acad 113', start: '12:30', end: '13:20' });
    const later = meeting();
    const ended = meeting({ course: 'DEF 30', start: '09:00', end: '09:50' });

    async function directionsToKresge(stored: typeof later[], view: 'map' | 'day' | 'week') {
      const services = await openApp(new TestRig({ stored, now: mondayNoon }), view);
      await tapMarker(pins('classes').find((pin) => pin.properties!.label.includes('XYZ 10'))!);
      expect(opened('Kresge College Academic Building 3201')).toBeOnTheScreen();
      await tapText('Directions');
      return services.directions.state!.to.until;
    }

    it('passes the later room’s exact end from Map when another room is next', async () => {
      expect(await directionsToKresge([cowell, later], 'map')).toBe(utcMs(2026, 10, 12, 22, 45));
    });

    it.each(['map', 'day', 'week'] as const)('prefers a later class over an ended one on a shared %s pin', async (view) => {
      expect(await directionsToKresge([ended, cowell, later], view)).toBe(utcMs(2026, 10, 12, 22, 45));
    });

    it.each(['map', 'day', 'week'] as const)('prefers the next class over one in progress on a shared %s pin', async (view) => {
      const current = meeting({ course: 'DEF 30', start: '11:30', end: '12:20' });
      expect(await directionsToKresge([current, later], view)).toBe(utcMs(2026, 10, 12, 22, 45));
    });

    it.each(['map', 'week'] as const)('leaves the end unset on %s when the next meeting is tomorrow', async (view) => {
      expect(await directionsToKresge([meeting({ days: [1] })], view)).toBeUndefined();
    });
  });

  describe("the classes of a day, on the map behind it", () => {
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
      );

    it('are pinned with their times, once for each place, and a tap on a pin opens its place on the Map page', async () => {
      await openDay();
      expect(pins('classes').map((f) => [f.properties!.label, f.properties!.next])).toEqual([
        ['9:00 AM XYZ 10 Lecture\n11:00 AM ABC 20 Lecture', 0],
        ['2:40 PM DEF 30 Lecture', 1],
      ]);
      expect(cameraCalls).toMatchObject([{ method: 'flyTo', options: { bearing: 0 } }]);
      await tapMarker(pins('classes')[0]!);
      expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
      expect(opened('Kresge College Academic Building 3201')).toBeOnTheScreen();
      expect(screen.getByText('Directions')).toBeOnTheScreen();
      expect([pins('classes'), pins('selected')]).toEqual([[], [expect.anything()]]);
      expect(height()).toBe('Half');

      await goToTab('Schedule');
      expect([pins('classes').length, pins('selected')]).toEqual([2, []]);
      await goToTab('Map');
      expect(opened('Kresge College Academic Building 3201')).toBeOnTheScreen();
    });

    it('the pin of the next class knows when that class ends', async () => {
      const services = await openDay();
      await tapMarker(pins('classes')[1]!);
      await tapText('Directions');
      expect(services.directions.state!.to.until).toBe(utcMs(2026, 10, 12, 22, 45));
    });

    it('open from a screen reader too', async () => {
      await openDay();
      const map = screen.getByLabelText('Campus map');
      expect(map.props.accessibilityActions).toHaveLength(2);
      await fireEvent(map, 'accessibilityAction', { nativeEvent: { actionName: 'Kresge College Academic Building 3201' } });
      await settle();
      expect(screen.getByText('Directions')).toBeOnTheScreen();
    });
  });

  it.each(['owls nest', "owl's nest"])('finds %s with or without the apostrophe', async (query) => {
    const services = await openApp(new TestRig(), 'map');
    expect(searchMapPlaces(services, query)[0]?.label).toBe('Owl’s Nest');
  });

  it('a café on the map opens with a walk there, and does not count as a room found', async () => {
    const rig = new TestRig();
    const services = await openApp(rig, 'map');
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    await tapMarker(cafe);
    expect(opened("Banana Joe's")).toBeOnTheScreen();
    expect(screen.getByText('Dining · Café')).toBeOnTheScreen();
    await tapText('Directions');
    expect(screen.getByText('Start from')).toBeOnTheScreen();
    expect(rig.urls.opened).toEqual([]);
    expect(counted).not.toHaveBeenCalled();
  });

  it.each(['Map', 'Settings'])('a marker tapped on Schedule does not take the student back from %s', async (tab) => {
    const s = await openApp(new TestRig(), 'schedule');
    const answer = Promise.withResolvers<GeoJSON.Feature[]>();
    await tapMarker(answer.promise);
    await goToTab(tab);
    answer.resolve([cafe]);
    await settle();
    expect(screen.getByRole('tab', { name: tab })).toBeSelected();
    expect(s.focusedPlace.state).toBeNull();
  });

  it.each<[string, Tab | 'day', () => Promise<void>]>([
    ['another day', 'day', () => tapLabel('Next day')],
    ['a category', 'map', () => tapLabel('Dining')],
    ['a search', 'map', () => type('kresge')],
  ])('a marker tapped before %s does not open', async (_, tab, next) => {
    const s = await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), tab);
    const answer = Promise.withResolvers<GeoJSON.Feature[]>();
    await tapMarker(answer.promise);
    await next();
    const search = s.mapSearch.state;
    answer.resolve([cafe]);
    await settle();
    expect(s.focusedPlace.state).toBeNull();
    expect(s.mapSearch.state).toEqual(search);
  });

  it('a class shown from Today opens on the map and stays chosen', async () => {
    const services = await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }));
    await tapLabel('Show XYZ 10 Lecture on the map');
    expect(services.focusedPlace.getSnapshot()?.label).toBe('Kresge College Academic Building 3201');
    expect(opened('Kresge College Academic Building 3201')).toBeOnTheScreen();
    expect(screen.getByText('Directions')).toBeOnTheScreen();
    expect(cameraCalls.at(-1)).toMatchObject({ method: 'flyTo', options: { zoom: 17.2 } });
  });

  it('a place focused before the map has loaded moves the camera once it loads', async () => {
    const focus = placeFor(testCampus, 'Kresge Acad 3201')!;
    await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(focus));
    expect(screen.getByText('Directions')).toBeOnTheScreen();
    expect(cameraCalls).toEqual([{ method: 'flyTo', options: expect.objectContaining({ zoom: 17.2 }) }]);
  });

  it('a place cleared before the map has loaded does not move the camera', async () => {
    mapLoad.delayMs = 5000;
    await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
    await tapLabel('Back');
    await settle(5000);
    expect(cameraCalls).toEqual([]);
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
      expect(opened(cowell.label)).toBeOnTheScreen();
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
      expect(opened(cowell.label)).toBeOnTheScreen();
      expect(cameraCalls).toEqual([]);
    });

    it('cancels the move on clear', async () => {
      await beforeLoad();
      await act(async () => {
        await fireEvent.press(screen.getByLabelText('Back'));
        jest.advanceTimersByTime(1);
      });
      expect(screen.queryByText('Directions')).toBeNull();
      expect(cameraCalls).toEqual([]);
    });
  });

  it('has the height that each step needs', async () => {
    await openApp(new TestRig(), 'map');
    expect(height()).toBe('Low');
    await fireEvent(screen.getByPlaceholderText('Search a room or building'), 'focus');
    await settle();
    expect(height()).toBe('Full');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(height()).toBe('Half');
    await tapLabel('Back');
    expect(height()).toBe('Full');
    expect(screen.getByDisplayValue('BE 152')).toBeOnTheScreen();
    await tapLabel('Clear search');
    await tapText('Libraries');
    expect(height()).toBe('Half');
  });

  it('has its full height for the results of a second search', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    await tapLabel('Clear search');
    expect(height()).toBe('Low');
    await type('kresge');
    expect(height()).toBe('Full');
  });

  it('goes down when a finger moves the map, on each page', async () => {
    await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }));
    const drag = async () => {
      await fireEvent(screen.getByTestId('maplibre-map'), 'regionWillChange', { nativeEvent: { userInteraction: true } });
      await settle();
    };
    expect(height()).toBe('Half');
    await drag();
    expect(height()).toBe('Low');
    await tapLabel('Show XYZ 10 Lecture on the map');
    expect(height()).toBe('Half');
    const moves = cameraCalls.length;
    await drag();
    expect(height()).toBe('Low');
    expect(cameraCalls).toHaveLength(moves);
    expect(opened('Kresge College Academic Building 3201')).toBeOnTheScreen();
  });

  it('keeps the chosen place in the part of the map that the panel leaves free', async () => {
    await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
    const { padding } = cameraCalls.at(-1)!.options as { padding: { bottom: number } };
    expect(padding.bottom).toBe(8 + 402);
  });

  it('a new search closes the place', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    await type('c9');
    expect(screen.queryByText('Directions')).toBeNull();
    expect(screen.getByText('College Nine Apartment Building 1')).toBeOnTheScreen();
    expect(pins('selected')).toEqual([]);
  });

  it('a marker opens its place without the search before it', async () => {
    await openApp(new TestRig(), 'map');
    await type('BE 152');
    await tapMarker(cafe);
    expect(screen.queryByDisplayValue('BE 152')).toBeNull();
    await tapLabel('Back');
    expect(opened('Popular')).toBeOnTheScreen();
  });

  it('starts with home, the popular places of the web app and the bus stops', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    for (const title of ['Home', 'Popular', 'Getting around']) expect(opened(title)).toBeOnTheScreen();
    for (const name of ['McHenry Library', 'Quarry Plaza', 'Science Hill', 'Jack Baskin Engineering', 'Science & Engineering Library', 'Kresge College'])
      expect(screen.getByText(name)).toBeOnTheScreen();
    await tapText('Quarry Plaza');
    expect(screen.getByText('Landmark · Plaza')).toBeOnTheScreen();
  });

  const onTheMap = () => {
    const { features } = screen.getByTestId('source-places', { includeHiddenElements: true }).props.data as GeoJSON.FeatureCollection;
    return [...new Set(features.map((f) => f.properties!.kind as string))];
  };
  const tapChip = (name: string) => tap(screen.getByRole('button', { name }));

  it('racks are on the map only behind their chip, apart from the rentals', async () => {
    await openApp(new TestRig(), 'map');
    expect(onTheMap()).toContain('ebike');
    expect(onTheMap()).not.toContain('bike');
    await tapChip('Bike racks');
    expect(onTheMap()).toEqual(['bike']);
    await tapChip('Bike racks');
    await tapChip('E-bikes');
    expect(onTheMap()).toEqual(['ebike']);
  });

  it('a chip lists its places and hides the others from the map, until it is tapped again', async () => {
    await openApp(new TestRig(), 'map');
    const chips = ['Academic', 'Colleges', 'Libraries', 'Dining', 'Landmarks', 'Transit', 'Parking', 'Housing', 'Bike racks', 'E-bikes'];
    for (const name of chips) expect(screen.getByRole('button', { name, selected: false })).toBeOnTheScreen();
    await tapChip('Dining');
    expect(onTheMap()).toEqual(['dining']);
    for (const open of [() => tapText("Banana Joe's"), () => tapMarker(cafe)]) {
      await open();
      expect(opened("Banana Joe's")).toBeOnTheScreen();
      await tapLabel('Back');
      expect(screen.getByText('Blue Note Café')).toBeOnTheScreen();
    }
    await goToTab('Settings');
    expect(onTheMap().length).toBeGreaterThan(1);
    await goToTab('Map');
    await tapChip('Dining');
    expect(onTheMap().length).toBeGreaterThan(1);
    expect(opened('Popular')).toBeOnTheScreen();
  });

  it('a class from Today is not among the places of a category that was chosen before', async () => {
    await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'map');
    await tapChip('Dining');
    await goToTab('Schedule');
    await tapLabel('Fall 2026, XYZ 10');
    await tapText('Day');
    await tapLabel('Show XYZ 10 Lecture on the map');
    expect(onTheMap().length).toBeGreaterThan(1);
    await tapLabel('Back');
    expect(opened('Popular')).toBeOnTheScreen();
  });

  it('finds the places that only the map has, after the results of the search', async () => {
    const services = await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    await type('kresge');
    const found = await services.search.search('kresge');
    const rows = screen.getAllByRole('button', { name: /Kresge/ }).map((row) => String(row.props.accessibilityLabel ?? ''));
    expect(rows.length).toBeGreaterThan(found.length + 1);
    const titles = screen.getAllByText(/^Kresge College/).map((t) => String(t.props.children));
    expect(titles.indexOf('Kresge College')).toBeGreaterThan(titles.indexOf('Kresge College stop'));
    await type('coffee mug');
    expect(screen.getByText('No match')).toBeOnTheScreen();
    await type('cafe');
    expect(screen.getByText('Blue Note Café')).toBeOnTheScreen();
    await type('lot 139');
    expect(screen.getByText('Lot 139A Engineering 2')).toBeOnTheScreen();
    expect(screen.queryByText(/Can't find your room/)).toBeNull();
    await type('mchenry library');
    expect(screen.getAllByText('McHenry Library')).toHaveLength(1);
  });

  it('shows what is known about a place', async () => {
    await openApp(new TestRig(), 'map');
    await type('kresge 3201');
    await tapText('Kresge College Academic Building 3201');
    expect(screen.getByText('Building')).toBeOnTheScreen();
    expect(screen.getByText('UCSC classroom data + OpenStreetMap')).toBeOnTheScreen();
    await type('science hill');
    await tapText('Science Hill');
    expect(screen.getByText('Sci Hill')).toBeOnTheScreen();
    expect(screen.getByText('36.99882, -122.06117')).toBeOnTheScreen();
    expect(screen.getByText('OpenStreetMap')).toBeOnTheScreen();
  });

  it('tells the next buses of a stop before the rest about it', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    await type('kresge college');
    await tapText('Kresge College stop');
    const texts = screen.getAllByText(/^(Directions|Next buses|Coordinates)$/).map((node) => node.props.children as string);
    expect(texts).toEqual(['Directions', 'Next buses', 'Coordinates']);
  });

  describe("Android's back button", () => {
    const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    beforeEach(() => {
      handlers.length = 0;
      jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
        handlers.unshift(handler);
        return { remove: () => void handlers.splice(handlers.indexOf(handler), 1) };
      });
    });
    /** Whether the app took it. If not, Android closes the app. */
    const press = async () => {
      let taken = false;
      await act(async () => void (taken = handlers.some((handler) => handler({} as never) === true)));
      await settle();
      return taken;
    };

    it('closes the place, then the search, then the app', async () => {
      await openApp(new TestRig(), 'map');
      await type('BE 152');
      await tapText('Jack Baskin Engineering 152');
      expect(await press()).toBe(true);
      expect(screen.queryByText('Directions')).toBeNull();
      expect(screen.getByText('Jack Baskin Engineering 152')).toBeOnTheScreen();
      expect(await press()).toBe(true);
      expect(opened('Popular')).toBeOnTheScreen();
      expect(height()).toBe('Low');
      expect(await press()).toBe(false);
    });

    it('leaves the place alone on another page', async () => {
      const services = await openApp(new TestRig(), 'map', (s) => s.focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
      await goToTab('Settings');
      await press();
      expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
      expect(services.focusedPlace.getSnapshot()).not.toBeNull();
    });
  });

  it('credits the map data behind an info button, once after a double tap, with links, also beside results and a place', async () => {
    const rig = new TestRig();
    await openApp(rig, 'map');
    expect(screen.getByTestId('maplibre-map').props.attribution).toBe(false);
    await doubleTap(screen.getByLabelText('Map credits'));
    for (const { label } of mapCredits) expect(screen.getAllByRole('link', { name: label })).toHaveLength(1);
    await tapText('Terrain: Mapzen/AWS Terrain Tiles');
    expect(rig.urls.opened).toEqual(['https://registry.opendata.aws/terrain-tiles/']);
    await tapText('Close');
    expect(screen.queryByText('OpenFreeMap')).toBeNull();
    await type('BE 152');
    await tapLabel('Panel height');
    expect(screen.getByLabelText('Map credits')).toBeOnTheScreen();
    await tapText('Jack Baskin Engineering 152');
    expect(screen.getByLabelText('Map credits')).toBeOnTheScreen();
  });

  it('is beside the panel on a phone on its side, with all of a place in one list', async () => {
    const phone = onItsSide(1, 844, 390);
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    await type('mchenry 1340');
    await tapText('McHenry Library 1340');
    expect(screen.queryByLabelText('Panel height')).toBeNull();
    const { left, width } = StyleSheet.flatten(screen.getByTestId('panel').props.style as ViewStyle)!;
    expect(cameraCalls.at(-1)).toMatchObject({ options: { padding: { left: (left as number) + (width as number), bottom: 0 } } });
    const list = screen.container.queryAll((n) => n.type === 'RCTScrollView' && within(n).queryByText('McHenry Library 1340') !== null).at(-1)!;
    expect(within(list).getByText('Directions')).toBeOnTheScreen();
    expect(within(list).getByText('Easy to find')).toBeOnTheScreen();
    await phone.upright();
  });

  it.each([
    ['a phone on its side', 844, 390, 206],
    ['the half of a split screen', 411, 420, 250],
  ])('on %s, a keyboard leaves room for the results only', async (_, width, height, keyboard) => {
    const phone = onItsSide(1, width, height, keyboard);
    await openApp(new TestRig(), 'map');
    await type('mchenry');
    expect(screen.getByRole('button', { name: 'Dining' })).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('panel'), 'focus');
    await phone.type();
    expect(screen.queryByRole('button', { name: 'Dining' })).toBeNull();
    expect(screen.getAllByText(/McHenry/).length).toBeGreaterThan(0);
    await phone.upright();
  });

  it('is hidden from a screen reader only while the panel covers it', async () => {
    await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'schedule');
    expect(screen.getByLabelText('Zoom in')).toBeOnTheScreen();
    await tapLabel('Fall 2026, XYZ 10');
    expect(screen.queryByLabelText('Zoom in')).toBeNull();
    expect(screen.getByLabelText('Zoom in', { includeHiddenElements: true })).toBeTruthy();
    await goToTab('Settings');
    expect(screen.getByLabelText('Zoom in')).toBeOnTheScreen();
  });

  it('choosing a place counts toward the weekly count', async () => {
    const services = await openApp(new TestRig(), 'map');
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    await type('BE 152');
    await tapText('Jack Baskin Engineering 152');
    expect(counted).toHaveBeenCalledTimes(1);
  });
});

describe('the text of a place', () => {
  const guide = { checked: '2026-11-19', source: 'walk', url: null, cite: null, access: null, doorLabel: null, wing: null, note: null, steps: [], stepFree: null, elevator: null };

  it('says how and when a room was checked', () => {
    expect(checkedText(guide)).toBe('Checked on foot Nov 19, 2026.');
    expect(checkedText({ ...guide, source: 'student-tip' })).toBe('From a student tip, checked Nov 19, 2026.');
    expect(checkedText({ ...guide, source: 'published' })).toBe("From UCSC's published directions, read Nov 19, 2026.");
    expect(checkedText({ ...guide, checked: 'autumn' })).toBe('Checked on foot autumn.');
  });

  it('rounds the distance from the door to 5 m and gives a direction', () => {
    const door = new GeoPoint(36.99, -122.06);
    expect(fromDoor(door, door)).toBe('Directions end at the door nearest the room.');
    expect(fromDoor(door, new GeoPoint(36.99006, -122.06))).toBe(
      'Directions end at the door nearest the room; the room is about 5 m north of it.',
    );
    expect(fromDoor(door, new GeoPoint(36.9898, -122.06))).toBe(
      'Directions end at the door nearest the room; the room is about 20 m south of it.',
    );
  });
});
