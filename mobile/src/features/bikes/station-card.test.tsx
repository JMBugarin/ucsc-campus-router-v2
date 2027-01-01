import { act, fireEvent, screen } from 'expo-router/testing-library';

import { openApp, settle, tapLabel, tapText } from '@/test/app';
import { TestRig } from '@/test/rig';

import { bikePlaces } from '../map/campus-places';
import { stationStatus } from './stations';

const station = bikePlaces.find(({ kind }) => kind === 'ebike')!;
const reply = (bikes: number, renting = 1, age = 0) => ({
  ok: true,
  json: async () => ({ last_updated: Date.now() / 1000 - age, data: { stations: [{ station_id: station.id, num_bikes_available: bikes, num_docks_available: 1, is_renting: renting }] } }),
}) as Response;
const answer = jest.fn<Promise<Response>, []>();
const before = global.fetch;
beforeEach(() => {
  jest.useFakeTimers();
  answer.mockReset();
  global.fetch = answer as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = before;
});

async function open() {
  const rig = new TestRig();
  const services = await openApp(rig, 'map');
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), station.name);
  await settle();
  await tapText(station.name);
  await settle();
  const minute = async () => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
      services.now.refresh();
    });
    await settle();
  };
  return { rig, minute };
}

test('says how many e-bikes are there, and opens BCycle', async () => {
  answer.mockResolvedValue(reply(4));
  const { rig } = await open();
  expect(screen.getByText('4 e-bikes to rent')).toBeOnTheScreen();
  expect(screen.getByText('1 free dock to return one')).toBeOnTheScreen();
  expect(screen.getByText(/E-bike rental/)).toBeOnTheScreen();
  await tapText('Rent with BCycle');
  expect(rig.urls.opened).toEqual([expect.stringContaining(`station_id=${station.id}&`)]);
});

test('asks again each minute, and not after the page closes', async () => {
  answer.mockResolvedValue(reply(4));
  const { minute } = await open();
  answer.mockResolvedValue(reply(1));
  await minute();
  expect(screen.getByText('1 e-bike to rent')).toBeOnTheScreen();
  await tapLabel('Clear search');
  const asked = answer.mock.calls.length;
  await minute();
  expect(answer).toHaveBeenCalledTimes(asked);
});

test('says when a station does not rent and when the numbers do not come', async () => {
  answer.mockResolvedValue(reply(4, 0));
  const { minute } = await open();
  expect(screen.getByText('Not renting now')).toBeOnTheScreen();
  answer.mockRejectedValue(new Error('offline'));
  await minute();
  expect(screen.getByText('Live numbers are not available')).toBeOnTheScreen();
});

test('an answer that does not come in time takes the old count away', async () => {
  answer.mockResolvedValue(reply(4));
  const { minute } = await open();
  answer.mockImplementation((...args: unknown[]) => new Promise((_, reject) => {
    (args[1] as RequestInit).signal!.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  await minute();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(11_000);
  });
  await settle();
  expect(screen.queryByText('4 e-bikes to rent')).toBeNull();
  expect(screen.getByText('Live numbers are not available')).toBeOnTheScreen();
});

test.each([[reply(-1), null], [reply(1.5), null], [reply(4, 1, 3600), null], [reply(4, 1, 60), 4]])('takes only recent whole numbers', async (given, bikes) => {
  answer.mockResolvedValue(given);
  expect((await stationStatus(station.id))?.bikes ?? null).toBe(bikes);
});

test('takes no answer without numbers', async () => {
  answer.mockResolvedValue({ ok: true, json: async () => ({ data: {} }) } as Response);
  await expect(stationStatus(station.id)).resolves.toBeNull();
  answer.mockResolvedValue({ ok: false, status: 503 } as Response);
  await expect(stationStatus(station.id)).rejects.toThrow('503');
});
