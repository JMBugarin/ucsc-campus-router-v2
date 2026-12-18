import type { LngLat } from '@maplibre/maplibre-react-native';

import type { GeoPoint } from '@/lib/campus/geo';

/**
 * OpenFreeMap's Liberty style: free vector tiles with no key and no request limit. The style carries its own
 * OpenStreetMap and OpenMapTiles credit, which MapLibre's attribution button shows.
 */
export const mapStyleUrl = 'https://tiles.openfreemap.org/styles/liberty';

export const campusCenter: LngLat = [-122.0585, 36.9951];
export const campusZoom = 15;
export const placeZoom = 18;

export const lngLatOf = (p: GeoPoint): LngLat => [p.lon, p.lat];
