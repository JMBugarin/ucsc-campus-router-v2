import { HttpTransitClient, type Departures } from './transit-client';

const answer: Departures = {
  status: { generation: 7, source_time: 1798300000, fetched_at: '2026-12-26T15:46:41Z', processed_at: '2026-12-26T15:46:41Z', freshness: 'fresh' },
  departures: [
    { trip: 't1', route: '18', headsign: 'Downtown via Bay', stop: '1118', time: 1798300300, event_time: 1798299990, kind: 'fresh' },
    { trip: 't2', route: null, headsign: null, stop: '1118', time: 1798301000, event_time: null, kind: 'scheduled' },
  ],
};

function client(reply: (url: string, init: RequestInit) => Promise<Response>, base = 'https://bus.test/') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return reply(String(url), init);
  };
  return { calls, transit: new HttpTransitClient(base, fetchImpl) };
}
const says = (body: unknown, status = 200) => async () =>
  new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });

/** The answer with something else in its second bus. */
const withRow = (change: Record<string, unknown>) => says({ ...answer, departures: [answer.departures[0], { ...answer.departures[1], ...change }] });

/** A server that never answers until the app gives up. */
const silence = (_: string, init: RequestInit) =>
  new Promise<Response>((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));

describe('departures', () => {
  it('asks for one stop and sends nothing about the phone', async () => {
    const { calls, transit } = client(says(answer));
    await expect(transit.departures('1118')).resolves.toEqual(answer);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://bus.test/v1/departures?stop=1118&limit=20');
    expect(calls[0]!.init).toMatchObject({ credentials: 'omit', headers: { 'User-Agent': 'classmap' } });
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it.each([
    ['an error status', says({ error: 'database unavailable' }, 503)],
    ['a page that is not JSON', says('<html></html>')],
    ['an empty body', says('')],
    ['no status', says({ departures: [] })],
    ['an unknown freshness', says({ ...answer, status: { ...answer.status, freshness: 'soon' } })],
    ['a feed time that is text', says({ ...answer, status: { ...answer.status, source_time: '8:00' } })],
    ['an unknown kind', withRow({ kind: 'maybe' })],
    ['a time that is text', withRow({ time: '8:00' })],
    ['a time with a fraction', withRow({ time: 1798300300.5 })],
    ['a time before 1970', withRow({ time: -1 })],
    ['a time in milliseconds', withRow({ time: 1798300300000 })],
    ['an update time in milliseconds', withRow({ event_time: 1798299990000 })],
    ['a missing update time', withRow({ event_time: undefined })],
    ['a missing route', withRow({ route: undefined })],
    ["another stop's bus", withRow({ stop: '1599' })],
  ])('rejects %s', async (_, reply) => {
    await expect(client(reply).transit.departures('1118')).rejects.toThrow();
  });

  it('gives up after ten seconds', async () => {
    jest.useFakeTimers();
    try {
      const asked = expect(client(silence).transit.departures('1118')).rejects.toThrow('aborted');
      await jest.advanceTimersByTimeAsync(HttpTransitClient.timeoutMs);
      await asked;
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('room feedback', () => {
  it('sends the room, the kind and the note', async () => {
    const { calls, transit } = client(says('', 204));
    await expect(transit.sendFeedback({ place: 'kresge-3201', kind: 'tip', message: 'Up the stairs' })).resolves.toBe('ok');
    expect(calls[0]!.url).toBe('https://bus.test/v1/room-feedback');
    expect(calls[0]!.init).toMatchObject({ method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ place: 'kresge-3201', kind: 'tip', message: 'Up the stairs' });
  });

  it.each([
    [400, 'rejected'],
    [429, 'busy'],
    [503, 'failed'],
  ] as const)('turns a %i into %s, whatever its body says', async (status, result) => {
    await expect(client(says('<html></html>', status)).transit.sendFeedback({ place: 'campus', kind: 'easy' })).resolves.toBe(result);
  });

  it('fails without a connection', async () => {
    const offline = async () => Promise.reject(new TypeError('Network request failed'));
    await expect(client(offline).transit.sendFeedback({ place: 'campus', kind: 'easy' })).resolves.toBe('failed');
  });
});
