import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map,
  type CameraRef,
  type GeoJSONSourceRef,
  type LngLat,
  type MapRef,
  type PixelPointBounds,
  type PressEvent,
  type ViewPadding,
} from '@maplibre/maplibre-react-native';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions, type NativeSyntheticEvent } from 'react-native';

import { useServices } from '@/app-services';
import { IconButton } from '@/components/buttons';
import { useParking } from '@/features/parking/parking-lots';
import type { Place } from '@/features/search/place';
import { GeoPoint } from '@/lib/campus/geo';
import { useReduceMotion } from '@/theme/accessibility';
import type { Category } from '@/theme/colors';
import { useTheme } from '@/theme/use-theme';

import { CameraMotion } from '../../../../web/src/design/tokens';
import { placeFeatures, type Theme } from '../../../../web/src/map/style';
import type { Route } from '../../../../web/src/routing/itinerary';
import { kindOf, markedPlaces, placeFromMarker } from './campus-places';
import { MapControls } from './map-controls';
import { campusCenter, campusZoom, carView, driveMinZoom, fitted, layersOf, lngLatOf, mapStyles, parkingClusters, placeZoom, zoomLimits } from './map-style';

/** The pictures that the layers name. `scripts/make_map_markers.mjs` draws them. */
const markers = {
  'pin-academic': require('../../../assets/images/map/pin-academic.png'),
  'pin-college': require('../../../assets/images/map/pin-college.png'),
  'pin-library': require('../../../assets/images/map/pin-library.png'),
  'pin-dining': require('../../../assets/images/map/pin-dining.png'),
  'pin-landmark': require('../../../assets/images/map/pin-landmark.png'),
  'pin-transit': require('../../../assets/images/map/pin-transit.png'),
  'pin-parking': require('../../../assets/images/map/pin-parking.png'),
  'pin-room': require('../../../assets/images/map/pin-room.png'),
  'pin-housing': require('../../../assets/images/map/pin-housing.png'),
  'pin-bike': require('../../../assets/images/map/pin-bike.png'),
  'pin-ebike': require('../../../assets/images/map/pin-ebike.png'),
} satisfies Record<`pin-${Category}`, number>;

/**
 * The app's data on the map, the lowest first. Text holds back its whole source until the font is there, which a phone
 * without a network may never have, so the dot of a class and the ring of the chosen place have their own.
 */
const sources = [
  { id: 'parking', of: 'parking', types: ['circle', 'symbol'] },
  { id: 'places', of: 'places', types: ['symbol'] },
  { id: 'classes', of: 'classes', types: ['circle'] },
  { id: 'class-names', of: 'classes', types: ['symbol'] },
  { id: 'selected', of: 'selected', types: ['circle'] },
  { id: 'selected-name', of: 'selected', types: ['symbol'] },
] as const;
const drawn = (theme: Theme, { of, types }: (typeof sources)[number]) =>
  layersOf(theme, of).filter((l) => types.some((type) => type === l.type));
/** Every layer above, from the lowest. */
const layerIds = sources.flatMap((source) => drawn('light', source).map((l) => l.id));

/** How far a finger can miss a marker. */
const reach = 22;

/** A class of the day: where it is, and what the map writes beside its pin. */
export type ClassPin = { readonly place: Place; readonly label: string; readonly next: boolean };

const pointFeature = (p: GeoPoint, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({
  type: 'Feature',
  properties,
  geometry: { type: 'Point', coordinates: lngLatOf(p) },
});

/** The marker closest to [at], of those that a tap touched. */
function closest(at: GeoPoint, found: readonly GeoJSON.Feature[]): GeoJSON.Feature<GeoJSON.Point> | null {
  let best: { feature: GeoJSON.Feature<GeoJSON.Point>; metres: number } | null = null;
  for (const { geometry, ...feature } of found) {
    if (geometry.type !== 'Point') continue;
    const [lon, lat] = geometry.coordinates;
    const metres = at.metresTo(new GeoPoint(lat!, lon!));
    if (best === null || metres < best.metres) best = { feature: { ...feature, geometry }, metres };
  }
  return best?.feature ?? null;
}

/** Android closes the map when the text or display size changes, and then the map has no answer. */
const gone = () => {};

/** What the name of a class needs beside its pin's margin to end clear of the toolbar. */
const toolbarRoom = 40;

/** How long after a style Android's marker pictures are there at the latest. */
const picturesTime = 1000;

/** How long the web map takes for one step of the zoom buttons. */
const zoomTime = 220;
/** About the time between two positions of a car, so that the map does not stop between them. */
const carStep = 900;

/** The lots stay out of the way of the places, until a closer look or the Parking chip. */
const lotsFrom = 16.5;

/**
 * The campus map of the web app: its style, markers and places in light and dark, the day's classes, and the chosen
 * place with its ring. The camera goes to [selected], or else shows all [classPins], clear of what [cover] says a panel
 * hides. Layers draw the markers, because Android passes no touches to React views on a map. [children] are more
 * buttons in the toolbar.
 */
export function CampusMap({
  page,
  route,
  position,
  selected,
  classPins,
  category = null,
  riding = false,
  cover,
  controls = { top: 0, right: 0 },
  onSelect,
  onMove,
  children,
}: {
  /** What is open over the map: the page, and what the student typed or chose there. A tap counts only until it changes. */
  page: string;
  route?: Route;
  /** Where the student is on a route. The camera keeps it in view until a finger moves the map. With [bearing] it is a car, and the map turns with it. */
  position?: { lat: number; lon: number; bearing?: number };
  selected: Place | null;
  classPins: readonly ClassPin[];
  /** Shows the places of one kind only, at every zoom. */
  category?: Category | null;
  /** Marks the bike racks too. */
  riding?: boolean;
  /** Points at each edge that something covers. */
  cover: ViewPadding;
  /** Where the toolbar is. */
  controls?: { top: number; right: number };
  onSelect: (place: Place) => void;
  /** A finger started to move the map. */
  onMove?: () => void;
  children?: ReactNode;
}) {
  const s = useServices();
  const theme = useTheme().dark ? 'dark' : 'light';
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const parkingNow = useParking();
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const parking = useRef<GeoJSONSourceRef>(null);
  const zoom = useRef(campusZoom);
  const shown = useRef<Place | null>(null);
  const landsAt = useRef(0);
  const pinsShown = useRef('');
  /** The student has the camera, so a panel that makes room does not move it. */
  const moved = useRef(false);
  const lastCover = useRef<{ top: number; right: number; bottom: number; left: number }>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [ready, setReady] = useState(false);
  const [style, setStyle] = useState(0);
  const [drawnAgain, setDrawnAgain] = useState(0);
  const [turned, setTurned] = useState(false);
  const [dragged, setDragged] = useState(false);
  if (dragged && !position) setDragged(false);
  const tracked = useRef(false);
  /** The map is still turned from a drive. */
  const behindCar = useRef(false);
  const minZoom = route && 'drive' in route ? driveMinZoom : zoomLimits.minZoom;
  const { top = 0, right = 0, bottom = 0, left = 0 } = cover;

  const move = (to: { center: LngLat; zoom?: number; bearing?: number; pitch?: number }, duration: number, clear = 0, above = 0) => {
    const stop = { ...to, padding: { top: top + above, right: right + clear, bottom, left } };
    if (reduceMotion) camera.current?.jumpTo(stop);
    else if (duration === CameraMotion.fly) camera.current?.flyTo({ ...stop, duration });
    else camera.current?.easeTo({ ...stop, duration });
  };

  const show = (place: Place, grew: boolean) => {
    if (place.point === null) return;
    const center = lngLatOf(place.point);
    if (shown.current !== place || Date.now() < landsAt.current) {
      shown.current = place;
      landsAt.current = Date.now() + CameraMotion.fly;
      moved.current = false;
      zoom.current = Math.max(zoom.current, placeZoom);
      move({ center, zoom: zoom.current, ...(behindCar.current && { bearing: 0, pitch: 0 }) }, CameraMotion.fly);
      return;
    }
    if (!grew) return;
    // A place that the student moved off the screen stays there.
    void map.current?.project(center).then(([x, y]) => {
      const onScreen = x >= 0 && x <= width && y >= 0 && y <= height;
      const clear = x >= left && x <= width - right && y >= top && y <= height - bottom;
      if (onScreen && !clear && shown.current === place) move({ center, zoom: zoom.current }, CameraMotion.ease);
    }, gone);
  };

  const spots = route?.steps.flatMap(step => step.line) ?? classPins.flatMap(({ place }) => (place.point === null ? [] : [lngLatOf(place.point)]));
  const pins = spots.join(' ');
  const showPins = () => {
    if (moved.current && pinsShown.current === pins) return;
    pinsShown.current = pins;
    moved.current = false;
    const to = fitted(spots, { width: width - left - right - toolbarRoom, height: height - top - bottom }, minZoom);
    zoom.current = to.zoom;
    behindCar.current = false;
    move({ ...to, bearing: 0, pitch: 0 }, CameraMotion.fly, toolbarRoom);
  };

  /** Changes the view around the middle of the visible part of the map. */
  const turnTo = (to: { zoom?: number; bearing?: number; pitch?: number }, duration: number) => {
    moved.current = true;
    const middle: [number, number] = [(left + width - right) / 2, (top + height - bottom) / 2];
    void map.current?.unproject(middle).then((center) => move({ center, ...to }, duration), gone);
  };

  const follow = useEffectEvent(() => {
    const last = lastCover.current;
    lastCover.current = { top, right, bottom, left };
    if (position) {
      if (dragged) return;
      const { bearing } = position;
      const car = bearing !== undefined;
      if (car && !behindCar.current) zoom.current = carView.zoom;
      else if (!car && (!tracked.current || behindCar.current)) zoom.current = Math.max(zoom.current, placeZoom);
      const turn = car ? { bearing, pitch: carView.pitch } : behindCar.current ? { bearing: 0, pitch: 0 } : {};
      behindCar.current = car;
      tracked.current = true;
      moved.current = false;
      pinsShown.current = '';
      // A driver sees more of the road ahead than behind.
      return move({ center: [position.lon, position.lat], zoom: zoom.current, ...turn }, car ? carStep : CameraMotion.ease, 0, car ? (height - top - bottom) * 0.4 : 0);
    }
    tracked.current = false;
    if (behindCar.current) shown.current = null;
    if (route && spots.length) return showPins();
    if (selected === null) shown.current = null;
    if (selected !== null || spots.length === 0) pinsShown.current = '';
    if (selected !== null) show(selected, top > last.top || right > last.right || bottom > last.bottom || left > last.left);
    else if (spots.length > 0) showPins();
    else if (behindCar.current) turnTo({ bearing: 0, pitch: 0 }, CameraMotion.ease);
    behindCar.current = false;
  });
  useEffect(() => {
    if (ready) follow();
  }, [ready, selected, pins, position, dragged, top, right, bottom, left]);

  // Android loads the pictures after each style. A marker that it draws at the same moment stays empty until its data change.
  useEffect(() => {
    if (Platform.OS !== 'android' || style === 0) return;
    const timer = setTimeout(() => setDrawnAgain(style), picturesTime);
    return () => clearTimeout(timer);
  }, [style]);

  const zoomBy = (by: 1 | -1) => {
    // The map tells its zoom only once it has stopped, and a second tap can come before that.
    zoom.current = Math.min(zoomLimits.maxZoom, Math.max(minZoom, zoom.current + by));
    turnTo({ zoom: zoom.current }, zoomTime);
  };

  /** The chosen place or the class that a marker stands for. */
  const marked = ({ properties }: GeoJSON.Feature) => [selected, ...classPins.map((pin) => pin.place)].find((p) => p?.label === properties?.id) ?? null;

  // The map answers a tap later. By then another tap, page or place can have taken its turn.
  const taps = useRef(0);
  /** The tap that a finger began. The map tells of it only after the time for a double tap. */
  const begun = useRef<number | null>(null);
  useEffect(() => {
    taps.current += 1;
  }, [page, selected]);
  const touched = () => {
    taps.current += 1;
    begun.current = taps.current;
  };

  const tapped = async ({ nativeEvent }: NativeSyntheticEvent<PressEvent>) => {
    const tap = begun.current ?? (taps.current += 1);
    begun.current = null;
    if (tap !== taps.current) return;
    const [x, y] = nativeEvent.point;
    const [lon, lat] = nativeEvent.lngLat;
    const around: PixelPointBounds = [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ];
    const at = new GeoPoint(lat, lon);
    const under = (await map.current?.queryRenderedFeatures([x, y], { layers: layerIds })) ?? [];
    const marker =
      // These are over the other markers, and their names go far from their points.
      closest(at, under.filter((found) => marked(found) !== null)) ??
      closest(at, under) ??
      closest(at, (await map.current?.queryRenderedFeatures(around, { layers: layerIds })) ?? []);
    if (marker === null || tap !== taps.current) return;
    const { id, cluster_id: cluster } = marker.properties ?? {};
    if (typeof cluster === 'number') {
      const opensAt = await parking.current?.getClusterExpansionZoom(cluster);
      const [lon, lat] = marker.geometry.coordinates;
      if (opensAt === undefined || tap !== taps.current) return;
      moved.current = true;
      move({ center: [lon!, lat!], zoom: opensAt + 0.5 }, CameraMotion.ease);
      return;
    }
    const place = marked(marker) ?? placeFromMarker(s, String(id));
    if (place !== null) onSelect(place);
  };

  const onTheMap = markedPlaces(category, riding);
  const data: Record<(typeof sources)[number]['of'], GeoJSON.FeatureCollection> = {
    parking: placeFeatures(
      onTheMap.filter((p) => p.kind === 'parking').map((p) => ({ ...p, name: [p.short ?? p.name, parkingNow(p.id)?.label].join('\n') })),
    ),
    places: placeFeatures(onTheMap.filter((p) => p.kind !== 'parking').map((p) => (p.kind === 'bike' ? { ...p, name: 'Bike rack' } : p))),
    classes: {
      type: 'FeatureCollection',
      features: classPins.flatMap(({ place, label, next }) =>
        place.point === null ? [] : [pointFeature(place.point, { id: place.label, label, next: next ? 1 : 0 })],
      ),
    },
    selected: placeFeatures(
      selected === null || selected.point === null
        ? []
        : [{ id: selected.label, name: selected.label, kind: kindOf(selected), lat: selected.point.lat, lon: selected.point.lon }],
    ),
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <View
        testID="campus-map"
        style={StyleSheet.absoluteFill}
        onTouchStart={touched}
        accessible
        accessibilityLabel="Campus map"
        // A screen reader can't reach what a layer draws.
        accessibilityActions={classPins.map(({ place }) => ({ name: place.label, label: place.label }))}
        onAccessibilityAction={({ nativeEvent }) => {
          const pin = classPins.find(({ place }) => place.label === nativeEvent.actionName);
          if (pin !== undefined) onSelect(pin.place);
        }}>
        {/* With Android's default surface view, the strip behind the gesture bar turns black on the other tabs. */}
        <Map
          ref={map}
          style={StyleSheet.absoluteFill}
          mapStyle={mapStyles[theme]}
          logo={false}
          compass={false}
          attribution={false}
          androidView="texture"
          // Unlike the map's own event, this one comes without a network too.
          onDidFinishLoadingStyle={() => {
            setReady(true);
            setStyle((n) => n + 1);
          }}
          onRegionWillChange={({ nativeEvent }) => {
            if (!nativeEvent.userInteraction) return;
            moved.current = true;
            landsAt.current = 0;
            if (position) setDragged(true);
            onMove?.();
          }}
          onRegionDidChange={({ nativeEvent: { zoom: at, bearing } }) => {
            zoom.current = at;
            setTurned(Math.min(bearing, 360 - bearing) > 1);
          }}
          onPress={(e) => void tapped(e)}>
          <Camera ref={camera} initialViewState={{ center: campusCenter, zoom: campusZoom }} {...zoomLimits} minZoom={minZoom} />
          <Images images={markers} />
          {route && (
            <GeoJSONSource id="directions" data={{ type: 'FeatureCollection', features: route.steps.map(step => ({
              type: 'Feature', geometry: { type: 'LineString', coordinates: step.line }, properties: { color: step.color ?? '' },
            })) }}>
              <Layer id="ride" type="line" filter={['!=', 'color', '']} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-width': 6, 'line-color': ['get', 'color'] }} />
              {/* Beside the ride, because a walk can go back along the same road. */}
              <Layer id="foot" type="line" filter={['==', 'color', '']} layout={{ 'line-cap': 'round' }}
                paint={{ 'line-width': 5, 'line-offset': route.steps.some(step => step.color) ? 7 : 0, 'line-dasharray': [0.1, 1.8], 'line-color': theme === 'dark' ? '#88CAFF' : '#125FC0' }} />
            </GeoJSONSource>
          )}
          {sources.map((source) => (
            <GeoJSONSource
              key={source.id}
              id={source.id}
              data={drawnAgain === 0 ? data[source.of] : Object.assign(data[source.of], { drawnAgain })}
              {...(source.id === 'parking' && { ref: parking, ...parkingClusters })}>
              {drawn(theme, source).map((l) => (
                // After a change of theme, Android adds the sources in any order.
                <Layer key={l.id} {...l} minzoom={category !== null ? 0 : l.id.startsWith('parking') ? lotsFrom : l.minzoom} afterId={layerIds[layerIds.indexOf(l.id) - 1]} />
              ))}
            </GeoJSONSource>
          ))}
          {route && (
            <GeoJSONSource id="route-ends" data={{ type: 'FeatureCollection', features: [spots[0], spots.at(-1)].flatMap((at, i) => at ? [{
              type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: at }, properties: { end: i },
            }] : []) }}>
              <Layer id="route-end" type="circle" paint={{
                'circle-radius': ['case', ['==', ['get', 'end'], 1], 8, 6], 'circle-color': ['case', ['==', ['get', 'end'], 1], '#D92D20', '#FFFFFF'],
                'circle-stroke-color': ['case', ['==', ['get', 'end'], 1], '#FFFFFF', '#1672DE'], 'circle-stroke-width': 3,
              }} />
            </GeoJSONSource>
          )}
          {position && <GeoJSONSource id="position" data={{
            type: 'Feature', geometry: { type: 'Point', coordinates: [position.lon, position.lat] }, properties: {},
          }}>
            <Layer id="position-dot" type="circle" paint={{
              'circle-radius': 8, 'circle-color': '#1672DE', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3,
            }} />
          </GeoJSONSource>}
        </Map>
      </View>
      <MapControls {...controls} onZoom={zoomBy} onNorth={turned ? () => turnTo({ bearing: 0, pitch: 0 }, CameraMotion.ease) : null}>
        {dragged ? <IconButton icon="locate" tooltip="Follow my location" onPress={() => setDragged(false)} /> : null}
        {children}
      </MapControls>
    </View>
  );
}
