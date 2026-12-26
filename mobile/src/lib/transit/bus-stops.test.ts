import { bundledBusStops } from './bus-stops';

const names = (query: string) =>
  bundledBusStops()
    .search(query, 20)
    .map(([stop]) => stop.name);

describe('campus bus stops', () => {
  it.each([
    ['kresge', 'Kresge College'],
    ['Science Hill bus stop', 'Science Hill'],
    ['kerr hall metro', 'Kerr Hall'],
    ['john r lewis', 'College 9 & John R. Lewis'],
    ['bookstore', 'Bookstore, Cowell & Stevenson'],
  ])('%s finds %s', (query, name) => {
    expect(names(query)).toEqual([name]);
  });

  it.each(['bus', 'bus stops', 'metro'])('%s lists every stop', (query) => {
    expect(names(query)).toHaveLength(bundledBusStops().all.length);
  });

  it('finds nothing for a building without a stop', () => {
    expect(names('mchenry')).toEqual([]);
  });

  it('keeps the METRO stops on both sides of the road together', () => {
    expect(bundledBusStops().byId('stop-kresge-college')?.stops).toEqual(['1118', '1600']);
  });
});
