import type { LngLat } from '@maplibre/maplibre-react-native';

import type { GeoPoint } from '@/lib/campus/geo';

/** OpenFreeMap's Liberty style: free vector tiles with no key and no request limit. */
export const mapStyleUrl = 'https://tiles.openfreemap.org/styles/liberty';

/** The attribution in OpenFreeMap's tile metadata (https://tiles.openfreemap.org/planet). */
export const mapCredits = [
  { label: 'OpenFreeMap', url: 'https://openfreemap.org' },
  { label: '© OpenMapTiles', url: 'https://www.openmaptiles.org/' },
  { label: '© OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
] as const;

export const campusCenter: LngLat = [-122.0585, 36.9951];
/** MapLibre draws 512-point tiles, so each zoom is one step closer than the Flutter app's 256-point tiles (15 and 18 there). */
export const campusZoom = 14;
export const placeZoom = 17;

export const lngLatOf = (p: GeoPoint): LngLat => [p.lon, p.lat];
