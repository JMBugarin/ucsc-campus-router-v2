import { useEffect, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { View, type ViewProps } from 'react-native';

/** Camera moves the map screen asked for after the map loaded, newest last. Tests read and clear it. */
export const cameraCalls: { method: string; options: unknown }[] = [];

/** Like the native view, the map loads a moment after it mounts, and the camera drops moves made before that. */
const state = { loaded: false };
export const mapLoadDelayMs = 50;

export function Map({
  children,
  mapStyle,
  onDidFinishLoadingMap,
  ...props
}: ViewProps & { children?: ReactNode; mapStyle: unknown; onDidFinishLoadingMap?: () => void }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      state.loaded = true;
      onDidFinishLoadingMap?.();
    }, mapLoadDelayMs);
    return () => {
      clearTimeout(timer);
      state.loaded = false;
    };
    // The native view reports loading once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View testID="maplibre-map" {...props} accessibilityHint={typeof mapStyle === 'string' ? mapStyle : undefined}>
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

export function Marker({ children, lngLat }: { children?: ReactNode; lngLat: [number, number] }) {
  return (
    <View testID="maplibre-marker" accessibilityValue={{ text: lngLat.join(',') }}>
      {children}
    </View>
  );
}
