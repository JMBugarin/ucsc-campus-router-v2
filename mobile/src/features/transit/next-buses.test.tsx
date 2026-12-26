import { act, fireEvent, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import type { Departure, Departures, Freshness } from '@/lib/transit/transit-client';
import { goToTab, openApp, settle, tapLabel, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { TestRig } from '@/test/rig';

import { keepMs, pollMs } from './use-departures';

type Bus = { minutes: number; kind?: Departure['kind']; route?: string | null; sign?: string | null };

/** Half a minute more than [minutes], so the time a test takes changes no text. */
const platform = (buses: Bus[], freshness: Freshness = 'fresh'): Departures => ({
  status: { generation: 1, source_time: null, fetched_at: null, processed_at: null, freshness },
  departures: buses.map(({ minutes, kind = 'fresh', route = '18', sign = 'Downtown via Bay' }) => ({
    trip: `${minutes}`,
    route,
    headsign: sign,
    stop: '1118',
    time: Math.floor(Date.now() / 1000) + minutes * 60 + 30,
    event_time: null,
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
  await tapText('Kresge College bus stop');
  return { transit, rig, services };
}
const rows = () => screen.queryAllByLabelText(/^Route /).map((row) => String(row.props.accessibilityLabel));
/** What a row says, with its clock time left out. */
const said = () => rows().map((row) => row.replace(/\d+:\d+ [AP]M, /, ''));

afterEach(() => jest.restoreAllMocks());

describe('a bus stop on the map', () => {
  it('is found from the Bus stops button and shows the next buses of both sides of the road', async () => {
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
    expect(screen.getByText('Santa Cruz METRO')).toBeOnTheScreen();

    expect(screen.queryByLabelText('Bus there')).toBeNull();
    await tapText('Walk there');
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
    expect(found.at(-1)).toBe('Kresge College bus stop');
    expect(found.length).toBeGreaterThan(1);
    await type('kr');
    expect(screen.queryByText(/bus stop$/)).toBeNull();
  });

  it('is absent from a build without the transit service', async () => {
    await openApp(new TestRig(), 'map');
    expect(screen.queryByText('Bus stops')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), 'kresge');
    await settle();
    expect(screen.queryByText(/bus stop$/)).toBeNull();
  });

  it('does not count toward the weekly count of rooms', async () => {
    const { services } = await openKresge(platform([]), platform([]));
    const counted = jest.spyOn(services.activity, 'meaningfulAction');
    await tapLabel('Clear search');
    await tapText('Bus stops');
    await tapText('Kerr Hall bus stop');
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

  it('stops when the card closes or another tab opens', async () => {
    const { transit } = await openKresge(platform([{ minutes: 9 }]), platform([]));
    await goToTab('Today');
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
    await settle(pollMs * 4);
    expect(said()[0]).toContain('Live');
    await settle(pollMs);
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("Can't load bus times")).toBeOnTheScreen();

    for (const [stop, answer] of kept) transit.answers.set(stop, answer);
    await tapText('Try again');
    expect(screen.queryByText("Can't load bus times")).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it('comes back by itself after a failure at the start', async () => {
    const transit = new FakeTransit();
    await openApp(new TestRig({ transit }), 'map');
    await tapText('Bus stops');
    await tapText('Kerr Hall bus stop');
    expect(screen.getByText("Can't load bus times")).toBeOnTheScreen();
    transit.answers.set('1599', platform([{ minutes: 3 }]));
    await settle(pollMs);
    expect(said()).toEqual(['Route 18, Downtown via Bay, 3 min, Live']);
  });
});
