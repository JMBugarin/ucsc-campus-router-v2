import { LiveTraffic } from './live-traffic';

/** 7:45 AM in Santa Cruz. */
const measured = Date.parse('2027-01-14T07:45:00-08:00');
const minute = 60_000;
const file = (mph: number, time = '01/14/2027 07:45:00') => `${time}\n500010011,100,.1,${mph},50,0,${mph},,0,100,100`;
const answer = (body: string, ok = true) => Promise.resolve({ ok, text: () => Promise.resolve(body) } as Response);

let now = 0;
let shift = 0;
beforeEach(() => {
  jest.useFakeTimers();
  now = measured + 14 * minute;
  shift = 0;
});
afterEach(() => jest.useRealTimers());
const reader = (request: jest.Mock) => new LiveTraffic(request, () => now + shift, () => now);

test('the first plan waits for the speeds, and the next one has them at once', async () => {
  const request = jest.fn(() => answer(file(20)));
  const live = reader(request);
  await live.refresh();
  expect(live.now()).toEqual({ now: new Date(now), feeds: [{ measured: new Date(measured), speeds: { 500010011: 20 } }] });
  expect(live.refresh()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  now += 5 * minute;
  expect(live.refresh()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});

test('nothing about the person is in the request', async () => {
  const request = jest.fn((..._: unknown[]) => answer(file(20)));
  await reader(request).refresh();
  expect(request.mock.calls[0]).toEqual([
    'https://pems.dot.ca.gov/feeds/D5/Data/5min/5minagg_latest.txt',
    { cache: 'no-store', credentials: 'omit', signal: expect.any(AbortSignal) },
  ]);
});

test('a slow service holds a plan for 1.5 seconds, and its answer still counts later', async () => {
  let reply = (_: Response) => {};
  const live = reader(jest.fn(() => new Promise<Response>((resolve) => (reply = resolve))));
  let ready = false;
  void live.refresh()!.then(() => (ready = true));
  await jest.advanceTimersByTimeAsync(1400);
  expect(ready).toBe(false);
  await jest.advanceTimersByTimeAsync(200);
  expect(ready).toBe(true);
  expect(live.now().feeds).toEqual([]);
  reply(await answer(file(20)));
  await jest.advanceTimersByTimeAsync(0);
  expect(live.now().feeds).toHaveLength(1);
});

test.each([
  ['no network', () => Promise.reject(new Error('offline'))],
  ['an error page', () => answer('<html>', false)],
  ['another format', () => answer('<html>')],
])('%s leaves the usual speeds, and asks again after two minutes', async (_, reply) => {
  const request = jest.fn(reply);
  const live = reader(request);
  await live.refresh();
  expect(live.now().feeds).toEqual([]);
  expect(live.refresh()).toBeUndefined();
  now += 2 * minute;
  await live.refresh();
  expect(request).toHaveBeenCalledTimes(2);
});

test('an older file or one of another day does not replace speeds that still count', async () => {
  const request = jest.fn().mockReturnValueOnce(answer(file(8))).mockReturnValueOnce(answer(file(60, '01/13/2027 07:50:00')))
    .mockReturnValueOnce(answer(file(60, '01/14/2027 07:40:00'))).mockReturnValueOnce(answer(file(30, '01/14/2027 07:50:00')));
  const live = reader(request);
  const speed = () => live.now().feeds[0]?.speeds[500010011];
  await live.refresh();
  for (const want of [8, 8, 30]) {
    now += 2 * minute;
    void live.refresh();
    await jest.advanceTimersByTimeAsync(0);
    expect(speed()).toBe(want);
  }
  expect(request).toHaveBeenCalledTimes(4);
});

test('a new time of day on the phone brings no request before its turn, and no old speeds as new ones', async () => {
  const request = jest.fn(() => answer(file(20)));
  const live = reader(request);
  await live.refresh();
  shift = -20 * minute;
  expect(live.refresh()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  now += 2 * minute;
  expect(live.refresh()).toBeDefined();
  expect(request).toHaveBeenCalledTimes(2);
});
