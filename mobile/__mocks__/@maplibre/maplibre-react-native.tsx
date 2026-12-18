import { useImperativeHandle, type ReactNode, type Ref } from 'react';
import { View, type ViewProps } from 'react-native';

/** Camera moves the map screen asked for, newest last. Tests read and clear it. */
export const cameraCalls: { method: string; options: unknown }[] = [];

export function Map({ children, mapStyle, ...props }: ViewProps & { children?: ReactNode; mapStyle: unknown }) {
  return (
    <View testID="maplibre-map" {...props} accessibilityHint={typeof mapStyle === 'string' ? mapStyle : undefined}>
      {children}
    </View>
  );
}

type CameraHandle = Record<'jumpTo' | 'easeTo' | 'flyTo' | 'fitBounds' | 'zoomTo' | 'setStop', (options: unknown) => void>;

export function Camera({ ref }: { ref?: Ref<CameraHandle> }) {
  useImperativeHandle(ref, () => {
    const record = (method: string) => (options: unknown) => void cameraCalls.push({ method, options });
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
