import type { LngLat, StyleSpecification } from '@maplibre/maplibre-react-native';

import type { GeoPoint } from '@/lib/campus/geo';

import { buildStyle, type Theme } from '../../../../web/src/map/style';

type WebLayer = StyleSpecification['layers'][number];

const web = { light: buildStyle('light'), dark: buildStyle('dark') };
const sourceOf = (layer: WebLayer) => ('source' in layer ? layer.source : null);

/** Text of the web map that is under 4.5:1 there gets these colors on the phone. */
const parkingCount = { 'parking-cluster': { 'circle-color': '#5b687c', 'circle-opacity': 1 } };
const phonePaint: Record<Theme, Record<string, object>> = {
  light: { ...parkingCount, 'water-label': { 'text-color': '#396d9b' }, 'class-label': { 'text-color': '#0a66cc' } },
  dark: parkingCount,
};

const phoneLayer = (theme: Theme) => (l: WebLayer): WebLayer => {
  // A single number as the padding of an icon closes the app on Android, so it goes in a list.
  const padding = l.type === 'symbol' ? l.layout?.['icon-padding'] : undefined;
  const paint = phonePaint[theme][l.id];
  return {
    ...l,
    ...(paint && { paint: { ...l.paint, ...paint } }),
    ...(typeof padding === 'number' && { layout: { ...l.layout, 'icon-padding': [padding] } }),
  } as WebLayer;
};

/** The web map's style without its own data: land, terrain, water, buildings, roads, paths and their names. */
function baseStyle(theme: Theme): StyleSpecification {
  const { sources, layers } = web[theme];
  const tiles = Object.fromEntries(Object.entries(sources).filter(([, s]) => s.type !== 'geojson'));
  return {
    ...web[theme],
    sources: tiles,
    layers: layers
      .filter((l) => {
        const source = sourceOf(l);
        return source === null || source in tiles;
      })
      .map(phoneLayer(theme)),
  };
}

export const mapStyles = { light: baseStyle('light'), dark: baseStyle('dark') };

/** What the web map draws from one of its own sources, the lowest layer first. */
export const layersOf = (theme: Theme, source: string): WebLayer[] =>
  web[theme].layers.filter((l) => sourceOf(l) === source).map(phoneLayer(theme));

const parking = web.light.sources.parking;
/** How the web map groups its parking lots. */
export const parkingClusters =
  parking?.type === 'geojson'
    ? { cluster: parking.cluster, clusterRadius: parking.clusterRadius, clusterMaxZoom: parking.clusterMaxZoom }
    : {};

/** The credits of the web map, each with its link. */
export const mapCredits = Object.values(web.light.sources).flatMap((source) => {
  const html = 'attribution' in source && typeof source.attribution === 'string' ? source.attribution : '';
  return [...html.matchAll(/([^<>]*)<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(([, before = '', url = '', name = '']) => ({
    label: `${before}${name}`.trim(),
    url,
  }));
});

/** Where the web map opens, and how far it zooms. */
export const campusCenter: LngLat = [-122.0585, 36.9995];
export const campusZoom = 15.3;
export const zoomLimits = { minZoom: 11, maxZoom: 19.5 };
/** How far out the map goes for a drive over the hill. */
export const driveMinZoom = 8;
/** Behind a car, turned along its road. */
export const carView = { zoom: 16.5, pitch: 45 };
/** At least this close to a chosen place. */
export const placeZoom = 17.2;

export const lngLatOf = (p: GeoPoint): LngLat => [p.lon, p.lat];

const pinMargin = { side: 60, end: 36 };
const closestFit = 16.5;

/** The camera that shows all [spots] in the middle of a map of this size with north up, as the web map does for a day's classes. */
export function fitted(spots: readonly LngLat[], { width, height }: { width: number; height: number }, minZoom = zoomLimits.minZoom): { center: LngLat; zoom: number } {
  const lons = spots.map(([lon]) => lon);
  const lats = spots.map(([, lat]) => lat);
  const [west, east, south, north] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const center: LngLat = [(west + east) / 2, (south + north) / 2];
  // The world is 512 points wide at zoom 0, and higher than that by the Mercator scale.
  const wide = (east - west) / 360;
  const high = (north - south) / 360 / Math.cos((center[1] * Math.PI) / 180);
  const room = (side: number, margin: number) => Math.max(1, side - 2 * margin) / 512;
  const zoom = Math.log2(Math.min(room(width, pinMargin.side) / wide, room(height, pinMargin.end) / high));
  return { center, zoom: Math.min(closestFit, Math.max(minZoom, zoom)) };
}
