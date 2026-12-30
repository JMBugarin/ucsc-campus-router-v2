import { screen } from 'expo-router/testing-library';
import { Dimensions, Platform } from 'react-native';

import { nameInset } from '@/components/surfaces';
import { transitDirectionsUri, walkingDirectionsUri, walkTarget } from '@/features/directions/directions';
import { Meeting } from '@/features/schedule/meeting';
import { doubleTap, goToTab, openApp, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon, testCampus, testHousing } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { utcMs } from '@/lib/time/tz-date-time';

const everyDay = ({ course = 'XYZ 10', start = '14:40', end = '15:45', location = 'Kresge Acad 3201' } = {}) =>
  new Meeting({
    course,
    component: 'Lecture',
    days: [0, 1, 2, 3, 4, 5, 6],
    start,
    end,
    location,
    startDate: '2000-01-01',
    endDate: '2100-01-01',
  });

const onPlatform = (os: 'ios' | 'android') => jest.replaceProperty(Platform, 'OS', os);

const mapTabShowing = () => expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();

const kresge = () => {
  const target = walkTarget(testCampus, 'Kresge Acad 3201');
  if (target === null) throw new Error('Kresge Acad 3201 is not on the test campus');
  return target;
};

afterEach(() => jest.restoreAllMocks());

describe('Today', () => {
  it('with no classes it points to the schedule', async () => {
    await openApp(new TestRig({ now: mondayNoon }));
    expect(screen.getByText('Add your classes')).toBeOnTheScreen();

    await tapText('Go to Schedule');
    expect(screen.getByRole('header', { name: 'Schedule' })).toBeOnTheScreen();
    expect(screen.queryByText('Add your classes')).toBeNull();
  });

  it('with no classes it still offers the map', async () => {
    await openApp(new TestRig({ now: mondayNoon }));
    await tapText('Find a room');
    mapTabShowing();
  });

  it('shows what is on today: the headline, each class, its room, and the break between them', async () => {
    const rig = new TestRig({
      stored: [
        meeting({ start: '09:00', end: '09:50', days: [0] }),
        meeting({ course: 'ABC 20', start: '14:40', end: '15:45', days: [0], location: 'Cowell Acad 113' }),
      ],
      now: mondayNoon,
    });
    await openApp(rig);

    expect(screen.getByText('Next: ABC 20 Lecture at 2:40 PM in 2 h 40 min.')).toBeOnTheScreen();
    expect(screen.getByText("Today's classes")).toBeOnTheScreen();
    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.getByText('ABC 20 Lecture')).toBeOnTheScreen();
    expect(screen.getByLabelText('Show ABC 20 Lecture on the map')).toHaveAccessibilityValue({ text: 'Cowell Acad 113 · Cowell College Academic Building' });
    expect(screen.getAllByText(/^4 h 50 min break$/)).toHaveLength(1);
    expect(screen.getAllByText('Next')).toHaveLength(1);
  });

  it('offers the walk home after the last class once a home is saved', async () => {
    onPlatform('android');
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon, prefs: { home_place: 'crown-college-galileo-house' } });
    await openApp(rig);
    expect(screen.getByText('Head home after XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.getByText('Galileo House · Crown College')).toBeOnTheScreen();

    await tapText('Walk home');
    const home = testHousing.byId('crown-college-galileo-house');
    if (home === null) throw new Error('no Galileo House in the test housing');
    expect(rig.urls.opened).toHaveLength(1);
    expect([...new URL(rig.urls.opened[0]!).searchParams.values()]).toContain(`${home.point.lat},${home.point.lon}`);

    await tapLabel('Bus home');
    expect(rig.urls.opened.at(-1)).toBe(transitDirectionsUri({ label: home.name, point: home.point }, true));
  });

  it('Walk there opens walking directions in Apple Maps on an iPhone', async () => {
    onPlatform('ios');
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig);
    await tapText('Walk there');
    expect(rig.urls.opened).toEqual([walkingDirectionsUri(kresge(), false)]);
    const url = new URL(rig.urls.opened[0]!);
    expect(url.host).toBe('maps.apple.com');
    expect(url.searchParams.get('dirflg')).toBe('w');
  });

  it('and in Google Maps on Android', async () => {
    onPlatform('android');
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig);
    await tapText('Walk there');
    expect(rig.urls.opened).toHaveLength(1);
    const url = new URL(rig.urls.opened[0]!);
    expect(url.host).toBe('www.google.com');
    expect(url.searchParams.get('travelmode')).toBe('walking');
  });

  it('Bus opens bus directions instead, for anyone who would rather ride', async () => {
    onPlatform('ios');
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig);
    await tapText('Bus');
    expect(rig.urls.opened).toEqual([transitDirectionsUri(kresge(), false)]);
  });

  it('when the maps app cannot be opened it says so', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    rig.urls.succeeds = false;
    await openApp(rig);
    await tapText('Walk there');
    expect(screen.getByText("Couldn't open your maps app.")).toBeOnTheScreen();
  });

  it('the class that is on now, and one later in the week, have a small button for the way and the bus in their menu', async () => {
    onPlatform('ios');
    const rig = new TestRig({ stored: [everyDay()], now: utcMs(2026, 10, 12, 22) });
    await openApp(rig);
    expect(screen.getByText('Now')).toBeOnTheScreen();
    expect(screen.queryByText('Walk there')).toBeNull();
    await tapLabel('Walk to XYZ 10 Lecture');
    await tapLabel('More for XYZ 10 Lecture');
    await tapText('Bus there');
    await tapLabel('Next day');
    await tapLabel('Walk to XYZ 10 Lecture');
    const walk = walkingDirectionsUri(kresge(), false);
    expect(rig.urls.opened).toEqual([walk, transitDirectionsUri(kresge(), false), walk]);
  });

  it('a class that is over has no way to it, but its room still opens on the map', async () => {
    await openApp(new TestRig({ stored: [meeting({ start: '08:00', end: '09:00' })], now: mondayNoon }));
    expect(screen.queryByLabelText('Walk to XYZ 10 Lecture')).toBeNull();
    await tapLabel('Show XYZ 10 Lecture on the map');
    mapTabShowing();
  });

  it('without a home it offers to set one, on the map', async () => {
    await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }));
    await tapText('Set your home');
    mapTabShowing();
  });

  it('a tap on the date opens the calendar, and a double tap opens one', async () => {
    onPlatform('ios');
    await openApp(new TestRig({ stored: [everyDay()], now: mondayNoon }));
    await doubleTap(screen.getByLabelText('Today, Mon, Oct 12'));
    expect(screen.getAllByText('Select date')).toHaveLength(1);
  });

  it('an online class has nothing to walk to', async () => {
    await openApp(new TestRig({ stored: [meeting({ location: 'Online' })], now: mondayNoon }));
    expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
    expect(screen.queryByText('Walk there')).toBeNull();
    expect(screen.queryByLabelText('Show XYZ 10 Lecture on the map')).toBeNull();
  });

  it('a room that is not on the campus map is flagged and sends you to the search', async () => {
    const rig = new TestRig({ stored: [meeting({ location: 'Mystery Hall 9' })], now: mondayNoon });
    const services = await openApp(rig);
    expect(screen.getByText("We can't find this room on the campus map.")).toBeOnTheScreen();
    expect(screen.queryByText('Walk there')).toBeNull();

    await tapText('Search the map');
    mapTabShowing();
    expect(services.focusedPlace.getSnapshot()).toBeNull();
  });

  it('a class can be shown on the map', async () => {
    const services = await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }));

    await tapLabel('Show XYZ 10 Lecture on the map');
    mapTabShowing();
    expect(services.focusedPlace.getSnapshot()?.label).toBe('Kresge College Academic Building 3201');
    expect(screen.getByRole('header', { name: 'Kresge College Academic Building 3201' })).toBeOnTheScreen();
  });

  it('the day picker shows another day and goes back to today', async () => {
    await openApp(new TestRig({ stored: [everyDay()], now: mondayNoon }));
    expect(screen.getAllByLabelText('Today, Mon, Oct 12')).toHaveLength(1);
    expect(screen.getByText('Walk there')).toBeOnTheScreen();

    await tapLabel('Next day');
    expect(screen.queryByLabelText(/Today, /)).toBeNull();
    expect(screen.getByRole('button', { name: 'Tue, Oct 13' })).toBeOnTheScreen();
    expect(screen.queryByText('Walk there')).toBeNull();
    expect(screen.getByText('1 class, 2:40 PM to 3:45 PM.')).toBeOnTheScreen();
    expect(screen.getByText('Classes on Tue, Oct 13')).toBeOnTheScreen();

    await tapText('Back to today');
    expect(screen.getAllByLabelText('Today, Mon, Oct 12')).toHaveLength(1);
    expect(screen.getByText("Today's classes")).toBeOnTheScreen();
  });

  it('after the last class it says so and names the next one', async () => {
    await openApp(new TestRig({ stored: [meeting({ days: [0] })], now: utcMs(2026, 10, 13, 2) }));
    expect(screen.getByText('Done for today. Next class: Mon, Oct 19 at 2:40 PM, XYZ 10 Lecture.')).toBeOnTheScreen();
  });

  it('on a day with no class it says so and names the next one', async () => {
    await openApp(new TestRig({ stored: [meeting({ days: [0] })], now: utcMs(2026, 10, 13, 19) }));
    expect(screen.getByText('No classes today. Next class: Mon 2:40 PM, XYZ 10 Lecture.')).toBeOnTheScreen();
  });

  it('keeps its place when another tab is opened and closed', async () => {
    await openApp(new TestRig({ stored: [everyDay()], now: mondayNoon }));
    await tapLabel('Next day');
    await goToTab('Schedule');
    await goToTab('Today');
    expect(screen.getByText('Classes on Tue, Oct 13')).toBeOnTheScreen();
  });

  it('puts the buttons of a class under it on a narrow phone, and the name under the time with large text', async () => {
    const window = Dimensions.get('window');
    const size = (width: number, fontScale: number) => Dimensions.set({ window: { ...window, width, height: 800, fontScale }, screen: Dimensions.get('screen') });
    const time = () => screen.getByLabelText('2:40 PM–3:45 PM').parent!;
    const has = (label: string) => time().queryAll((n) => n.props.accessibilityLabel === label).length > 0;
    for (const [width, scale, beside, row] of [[402, 1, true, true], [360, 1, true, true], [320, 1, false, true], [402, 3, false, false]] as const) {
      size(width, scale);
      await openApp(new TestRig({ stored: [everyDay()], now: utcMs(2026, 10, 12, 22) }));
      expect([width, scale, has('Walk to XYZ 10 Lecture')]).toEqual([width, scale, beside]);
      if (row) expect(time()).toHaveStyle({ flexDirection: 'row' });
      else expect(time()).not.toHaveStyle({ flexDirection: 'row' });
      await screen.unmount();
    }
    Dimensions.set({ window, screen: Dimensions.get('screen') });
  });

  it.each([[320, 1, 84], [360, 1, 84], [320, 1.6, 10], [402, 3, 10]])('at %i dp and text size %f, a break starts where the names of the classes start', (width, fontScale, inset) => {
    expect(nameInset({ width, height: 800, scale: 2, fontScale })).toBe(inset);
  });

  it('gives the spoken headings a color that Android does not draw in black', async () => {
    await openApp(new TestRig({ stored: [everyDay()], now: mondayNoon }));
    expect(screen.getByText("Today's classes")).toHaveStyle({ color: '#00000001' });
  });
});
