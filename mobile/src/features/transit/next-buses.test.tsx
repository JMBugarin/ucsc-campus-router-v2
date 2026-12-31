import { act, fireEvent, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import type { Departure, Departures, Freshness } from '@/lib/transit/transit-client';
import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

import { keepMs, pollMs } from './use-departures';

type Bus = {
  minutes: number;
  kind?: Departure['kind'];
  route?: string | null;
  sign?: string | null;
  /** Seconds since METRO's update. */
  age?: number;
};

/** Half a minute more than [minutes], so the time a test takes changes no text. */
const platform = (buses: Bus[], freshness: Freshness = 'fresh'): Departures => ({
  status: { generation: 1, source_time: Math.floor(Date.now() / 1000), fetched_at: null, processed_at: null, freshness },
  departures: buses.map(({ minutes, kind = 'fresh', route = '18', sign = 'Downtown via Bay', age }) => ({
    trip: `${minutes}`,
    route,
    headsign: sign,
    stop: '1118',
    time: Math.floor(Date.now() / 1000) + minutes * 60 + 30,
    event_time: age === undefined ? null : Math.floor(Date.now() / 1000) - age,
    kind,
  })),
});

/** Kresge has a METRO stop on each side of the road: 1118 and 1600. */
async function openKresge(...platforms: [Departures, Departures]) {
  const transit = new FakeTransit();
  transit.answers.set('1118', platforms[0]).set('1600', platforms[1]);
  const rig = new TestRig({ transit });
  const services = await openApp(rig, 'map');
  await tapText('Bus stops');
  await tapText('Kresge College stop');
  return { transit, rig, services };
}
const rows = () => screen.queryAllByLabelText(/^Route /).map((row) => String(row.props.accessibilityLabel));
/** What a row says, with its clock time left out. */
const said = () => rows().map((row) => row.replace(/\d+:\d+ [AP]M, /, ''));

afterEach(() => jest.restoreAllMocks());

describe('a bus stop on the map', () => {
  it('is found from the Bus stops row and shows the next buses of both sides of the road', async () => {
    const { transit, rig } = await openKresge(
      platform([{ minutes: 4 }, { minutes: 25, kind: 'scheduled' }]),
      platform([{ minutes: 11, route: '20', sign: 'UCSC via Coolidge' }]),
    );
    expect(transit.asked).toEqual(['1118', '1600']);
    expect(said()).toEqual([
      'Route 18, Downtown via Bay, 4 min, Live',
      'Route 20, UCSC via Coolidge, 11 min, Live',
      'Route 18, Downtown via Bay, 25 min, Scheduled',
    ]);
    expect(rows()[0]).toMatch(/, \d+:\d\d [AP]M, Live$/);
    expect(screen.getByText('Transit stop · Santa Cruz METRO')).toBeOnTheScreen();

    expect(screen.queryByLabelText('Bus there')).toBeNull();
    await tapText('Directions');
    expect(rig.urls.opened).toHaveLength(0);
    await tapText('Open in Apple Maps');
    expect(rig.urls.opened).toHaveLength(1);
    expect(new URL(rig.urls.opened[0]!).searchParams.get('daddr')).toBe('36.999247,-122.064445');
  });

  it('is found by name, under the buildings', async () => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    const type = async (text: string) => {
      await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), text);
      await settle();
    };
    await type('kresge');
    const found = screen.getAllByText(/^Kresge College/).map((t) => String(t.props.children));
    const last = found.findLastIndex((name) => name.startsWith('Kresge College Academic Building'));
    expect(found.indexOf('Kresge College stop')).toBeGreaterThan(last);
    expect(last).toBeGreaterThanOrEqual(0);
    await type('kr');
    expect(screen.queryByText(/ stop$/)).toBeNull();
  });

  it('is only a place on the map in a build without the transit service', async () => {
    await openApp(new TestRig(), 'map');
    expect(screen.queryByText('Bus stops')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), 'kresge');
    await settle();
    expect(screen.queryByText(/ stop$/)).toBeNull();

    await tapLabel('Clear search');
    await tapLabel('Transit');
    await tapText('Kresge College stop');
    expect(screen.getByText('Directions')).toBeOnTheScreen();
    expect(screen.queryByText('Next buses')).toBeNull();
    expect(screen.queryByText('Did this get you there?')).toBeNull();
  });

  it('does not count toward the weekly count of rooms', async () => {
    const { services } = await openKresge(platform([]), platform([]));
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    await tapLabel('Clear search');
    await tapText('Bus stops');
    await tapText('Kerr Hall stop');
    expect(counted).not.toHaveBeenCalled();
  });

  it('shows a bus without a route or sign', async () => {
    await openKresge(platform([{ minutes: 3, route: null, sign: null }]), platform([]));
    expect(said()).toEqual(['Route unknown, Destination unknown, 3 min, Live']);
  });
});

describe('what the service says about its times', () => {
  it('says when no bus is tracked yet', async () => {
    await openKresge(platform([{ minutes: 100, kind: 'scheduled' }]), platform([]));
    expect(said()).toEqual(['Route 18, Downtown via Bay, 1 h 40 min, Scheduled']);
    expect(screen.getByText("METRO isn't tracking these buses yet.")).toBeOnTheScreen();
  });

  it('says when no more buses come', async () => {
    await openKresge(platform([]), platform([]));
    expect(screen.getByText('No more buses are scheduled from this stop today.')).toBeOnTheScreen();
    expect(screen.queryByText("METRO isn't tracking these buses yet.")).toBeNull();
  });

  it.each([
    ['stale', "Live times aren't updating"],
    ['unavailable', 'No live times right now'],
  ] as const)('says when the feed is %s, also on one platform', async (freshness, title) => {
    await openKresge(platform([{ minutes: 6, kind: 'scheduled' }], freshness), platform([]));
    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(said()).toEqual(['Route 18, Downtown via Bay, 6 min, Scheduled']);
  });

  it('does not deny the live times it shows when only one platform has them', async () => {
    await openKresge(platform([{ minutes: 5 }]), platform([], 'unavailable'));
    expect(said()).toEqual(['Route 18, Downtown via Bay, 5 min, Live']);
    expect(screen.getByText('Some live times are missing')).toBeOnTheScreen();
    expect(screen.queryByText('No live times right now')).toBeNull();
  });

  it('marks a prediction METRO has not renewed', async () => {
    await openKresge(platform([{ minutes: 6, kind: 'stale' }]), platform([]));
    expect(said()).toEqual(['Route 18, Downtown via Bay, 6 min, Not updated lately']);
  });
});

describe('asking again', () => {
  it('happens every 20 s, and minutes count down', async () => {
    const { transit } = await openKresge(platform([{ minutes: 2 }]), platform([]));
    expect(said()[0]).toContain('2 min');
    await settle(pollMs * 3);
    expect(transit.asked).toHaveLength(8);
    expect(said()[0]).toContain('1 min');
  });

  it('stops when the place closes or another tab opens', async () => {
    const { transit } = await openKresge(platform([{ minutes: 9 }]), platform([]));
    await goToTab('Schedule');
    const asked = transit.asked.length;
    await settle(pollMs * 3);
    expect(transit.asked).toHaveLength(asked);
    await goToTab('Map');
    expect(transit.asked).toHaveLength(asked + 2);
    expect(rows()).toHaveLength(1);
    await tapLabel('Clear search');
    await settle(pollMs * 3);
    expect(transit.asked).toHaveLength(asked + 2);
  });

  it('stops in the background, and an old answer is gone on return', async () => {
    const listeners = new Set<(state: AppStateStatus) => void>();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
      if (event === 'change') listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    });
    const change = (state: AppStateStatus) => act(async () => listeners.forEach((listener) => listener(state)));
    const { transit } = await openKresge(platform([{ minutes: 9 }]), platform([]));
    await change('background');
    await settle(keepMs);
    expect(transit.asked).toHaveLength(2);

    let answer = () => {};
    jest.spyOn(transit, 'departures').mockImplementation(
      () => new Promise((resolve) => (answer = () => resolve(platform([{ minutes: 1 }])))),
    );
    await change('active');
    expect(rows()).toHaveLength(0);
    expect(screen.getByLabelText('Loading the next buses')).toBeOnTheScreen();
    jest.mocked(transit.departures).mockImplementation(async () => platform([{ minutes: 1 }]));
    await act(async () => answer());
    await settle(pollMs);
    expect(said()[0]).toContain('1 min');
  });

  it('keeps the last answer through a short failure, then says so and tries again', async () => {
    const { transit } = await openKresge(platform([{ minutes: 9 }]), platform([]));
    const kept = new Map(transit.answers);
    transit.answers.clear();
    await settle(pollMs);
    expect(said()[0]).toContain('Live');
    expect(screen.getByText("Bus times aren't updating")).toBeOnTheScreen();
    expect(screen.getByText(/^The bus service didn't answer\. These times are from \d+:\d\d [AP]M\.$/)).toBeOnTheScreen();
    await settle(keepMs - pollMs - 2000);
    expect(rows()).toHaveLength(1);
    await settle(2000);
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("Can't load bus times")).toBeOnTheScreen();
    expect(announced()).toBe("Can't load bus times. The bus service didn't answer. The app keeps trying.");

    for (const [stop, answer] of kept) transit.answers.set(stop, answer);
    await tapText('Try again');
    expect(screen.queryByText("Can't load bus times")).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it('ages a prediction between two answers', async () => {
    const { transit } = await openKresge(platform([{ minutes: 9, age: 70 }]), platform([]));
    transit.answers.clear();
    await settle(19_000);
    expect(said()[0]).toContain('Live');
    await settle(2000);
    expect(said()[0]).toContain('Not updated lately');
  });

  it('does not take a list that ran out for the end of the service', async () => {
    const { transit } = await openKresge(platform([{ minutes: 0 }]), platform([]));
    const end = 'No more buses are scheduled from this stop today.';
    transit.hold = new Promise(() => {});
    await settle(31_000);
    expect(rows()).toHaveLength(0);
    expect(screen.queryByText(end)).toBeNull();
    expect(screen.getByLabelText('Loading the next buses')).toBeOnTheScreen();

    transit.hold = null;
    transit.answers.clear();
    await settle(pollMs);
    expect(screen.queryByText(end)).toBeNull();
    expect(screen.getByText("Can't load bus times")).toBeOnTheScreen();

    transit.answers.set('1118', platform([])).set('1600', platform([]));
    await settle(pollMs);
    expect(screen.getByText(end)).toBeOnTheScreen();
  });

  it('comes back by itself after a failure at the start', async () => {
    const transit = new FakeTransit();
    await openApp(new TestRig({ transit }), 'map');
    await tapText('Bus stops');
    await tapText('Kerr Hall stop');
    expect(screen.getByText("Can't load bus times")).toBeOnTheScreen();
    transit.answers.set('1599', platform([{ minutes: 3 }]));
    await settle(pollMs);
    expect(said()).toEqual(['Route 18, Downtown via Bay, 3 min, Live']);
  });
});
