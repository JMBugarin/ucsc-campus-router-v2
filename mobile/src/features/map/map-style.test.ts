import { GeoPoint } from '@/lib/campus/geo';

import { campusCenter, campusZoom, lngLatOf, mapStyleUrl, placeZoom } from './map-style';

describe('map style', () => {
  it('uses the OpenFreeMap Liberty style over https with no key in the address', () => {
    const url = new URL(mapStyleUrl);
    expect(url.protocol).toBe('https:');
    expect(url.host).toBe('tiles.openfreemap.org');
    expect(url.pathname).toBe('/styles/liberty');
    expect(url.search).toBe('');
  });

  it('opens on the campus at the Flutter zooms, longitude first', () => {
    expect(campusCenter).toEqual([-122.0585, 36.9951]);
    expect([campusZoom, placeZoom]).toEqual([14, 17]);
    expect(lngLatOf(new GeoPoint(36.99, -122.06))).toEqual([-122.06, 36.99]);
  });
});
