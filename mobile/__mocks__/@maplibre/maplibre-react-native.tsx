import { useEffect, useEffectEvent, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { Platform, Pressable, View, type ViewProps } from 'react-native';

/** Camera moves the map screen asked for after the map loaded, newest last. Tests read and clear it. */
export const cameraCalls: { method: string; options: unknown }[] = [];

/** Like the native view, the map loads a moment after it mounts, and the camera drops moves made before that. */
const state = { loaded: false };
export const mapLoad = { delayMs: 50 };

export function Map({
  children,
  mapStyle,
  onDidFinishLoadingMap,
  ...props
}: ViewProps & { children?: ReactNode; mapStyle: unknown; onDidFinishLoadingMap?: () => void }) {
  // A native event reaches the handler from the latest render.
  const finish = useEffectEvent(() => {
    state.loaded = true;
    onDidFinishLoadingMap?.();
  });
  useEffect(() => {
    const timer = setTimeout(() => finish(), mapLoad.delayMs);
    return () => {
      clearTimeout(timer);
      state.loaded = false;
    };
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

type MarkerProps = { children?: ReactNode; lngLat: [number, number]; onPress?: () => void };

/** On Android the native marker passes no touches to its children: it calls `onPress` itself. */
export function Marker({ children, lngLat, onPress }: MarkerProps) {
  const android = Platform.OS === 'android';
  return (
    <Pressable testID="maplibre-marker" accessible={false} accessibilityValue={{ text: lngLat.join(',') }} onPress={android ? onPress : undefined}>
      <View pointerEvents={android ? 'none' : 'auto'}>{children}</View>
    </Pressable>
  );
}
