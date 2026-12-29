import { useEffect, useEffectEvent, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { View, type ViewProps } from 'react-native';

/** Camera moves the map asked for after its style loaded, newest last. Tests read and clear it. */
export const cameraCalls: { method: string; options: unknown }[] = [];

/** Like the native view, the map loads a moment after it mounts, and the camera drops moves made before that. */
const state = { loaded: false };
export const mapLoad = { delayMs: 50 };

/** What the map has drawn: under a tap, near it, where a place is on the screen, and the zoom that opens a cluster. Tests set it. */
export const drawn: { under: GeoJSON.Feature[]; near: GeoJSON.Feature[]; point: [number, number]; opensAt: number | Promise<number> } = {
  under: [],
  near: [],
  point: [200, 200],
  opensAt: 16,
};

type MapHandle = {
  queryRenderedFeatures: (at: [number, number] | [[number, number], [number, number]]) => Promise<GeoJSON.Feature[]>;
  project: () => Promise<[number, number]>;
  unproject: () => Promise<[number, number]>;
};

export function Map({
  children,
  mapStyle,
  onDidFinishLoadingStyle,
  ref,
  ...props
}: ViewProps & { children?: ReactNode; mapStyle: unknown; onDidFinishLoadingStyle?: () => void; ref?: Ref<MapHandle> }) {
  // A native event reaches the handler from the latest render.
  const finish = useEffectEvent(() => {
    state.loaded = true;
    onDidFinishLoadingStyle?.();
  });
  useEffect(() => {
    const timer = setTimeout(() => finish(), mapLoad.delayMs);
    return () => {
      clearTimeout(timer);
      state.loaded = false;
    };
  }, []);
  useImperativeHandle(ref, () => ({
    queryRenderedFeatures: async ([first]) => (typeof first === 'number' ? drawn.under : drawn.near),
    project: async () => drawn.point,
    unproject: async () => [-122.06, 37],
  }));
  return (
    <View testID="maplibre-map" {...props} {...{ mapStyle }}>
      {children}
    </View>
  );
}

type CameraHandle = Record<'jumpTo' | 'easeTo' | 'flyTo' | 'fitBounds' | 'zoomTo' | 'setStop', (options: unknown) => void>;

export function Camera({ ref }: { ref?: Ref<CameraHandle> }) {
  useImperativeHandle(ref, () => {
    const record = (method: string) => (options: unknown) => {
      if (state.loaded) cameraCalls.push({ method, options });
    };
    return {
      jumpTo: record('jumpTo'),
      easeTo: record('easeTo'),
      flyTo: record('flyTo'),
      fitBounds: record('fitBounds'),
      zoomTo: record('zoomTo'),
      setStop: record('setStop'),
    };
  });
  return null;
}

export const Images = () => null;

export function GeoJSONSource({
  id,
  children,
  ref,
  ...props
}: {
  id: string;
  children?: ReactNode;
  ref?: Ref<{ getClusterExpansionZoom: (id: number) => Promise<number> }>;
}) {
  useImperativeHandle(ref, () => ({ getClusterExpansionZoom: async () => drawn.opensAt }));
  return (
    <View testID={`source-${id}`} {...props}>
      {children}
    </View>
  );
}

export const Layer = ({ id, ...props }: { id: string }) => <View testID={`layer-${id}`} {...props} />;
