import type { Departure, Departures, Freshness } from '@/lib/transit/transit-client';

import { awayText, boardOf } from './departures';

const now = 1_798_300_000;
const bus = (minutes: number, kind: Departure['kind'], trip = `${kind} ${minutes}`): Departure => ({
  trip,
  route: '18',
  headsign: 'Downtown via Bay',
  stop: '1118',
  time: now + minutes * 60,
  event_time: null,
  kind,
});
const platform = (departures: Departure[], freshness: Freshness = 'fresh'): Departures => ({
  status: { generation: 1, source_time: now, fetched_at: null, processed_at: null, freshness },
  departures,
});
const minutes = (platforms: Departures[]) => boardOf(platforms, now).buses.map((b) => (b.time - now) / 60);

describe('the list of a stop', () => {
  it('puts the buses of both sides of the road in order', () => {
    expect(minutes([platform([bus(5, 'fresh'), bus(30, 'fresh')]), platform([bus(12, 'fresh')])])).toEqual([5, 12, 30]);
  });

  it('shows eight buses at most and none that has left', () => {
    const many = Array.from({ length: 12 }, (_, i) => bus(i - 2, 'scheduled'));
    expect(minutes([platform(many)])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('says which times are live', () => {
    const { buses } = boardOf([platform([bus(1, 'fresh'), bus(2, 'stale'), bus(3, 'unavailable'), bus(4, 'scheduled')])], now);
    expect(buses.map((b) => b.state)).toEqual(['live', 'old', 'old', 'scheduled']);
  });

  it("calls a prediction old once METRO's update is more than 90 s old", () => {
    const states = (at: number, updates: (number | null)[], source: number | null = now) => {
      const p = platform(updates.map((event_time, i) => ({ ...bus(9 + i, 'fresh'), event_time })));
      return boardOf([{ ...p, status: { ...p.status, source_time: source } }], at).buses.map((b) => b.state);
    };
    expect(states(now, [now - 90, now - 91])).toEqual(['live', 'old']);
    expect(states(now + 21, [now - 70, now])).toEqual(['old', 'live']);
    expect(states(now, [null], now - 90)).toEqual(['live']);
    expect(states(now, [null], now - 91)).toEqual(['old']);
    expect(states(now, [null], null)).toEqual(['old']);
  });

  it('knows when every bus of an answer has left', () => {
    const left = (...platforms: Departures[]) => boardOf(platforms, now).allLeft;
    expect(left(platform([bus(-1, 'fresh')]), platform([]))).toBe(true);
    expect(left(platform([bus(-1, 'fresh')]), platform([bus(5, 'scheduled')]))).toBe(false);
    expect(left(platform([]), platform([]))).toBe(false);
  });

  it("cuts a platform's schedule where the other platform's predictions end", () => {
    const live = platform([bus(10, 'fresh'), bus(80, 'fresh')]);
    const planned = platform([bus(20, 'scheduled'), bus(89, 'scheduled'), bus(90, 'scheduled'), bus(200, 'scheduled')]);
    expect(minutes([live, planned])).toEqual([10, 20, 80, 89]);
    expect(minutes([platform([]), planned])).toEqual([20, 89, 90, 200]);
  });

  it('is only as fresh as its worst platform', () => {
    const of = (...all: Freshness[]) => boardOf(all.map((f) => platform([], f)), now).freshness;
    expect(of('fresh', 'fresh')).toBe('fresh');
    expect(of('stale', 'fresh')).toBe('stale');
    expect(of('fresh', 'unavailable', 'stale')).toBe('unavailable');
  });
});

it.each([
  [0, 'Now'],
  [59, 'Now'],
  [60, '1 min'],
  [359, '5 min'],
  [3600, '1 h'],
  [5700, '1 h 35 min'],
])('a bus in %i s is %s away', (seconds, text) => {
  expect(awayText(now + seconds, now)).toBe(text);
});
