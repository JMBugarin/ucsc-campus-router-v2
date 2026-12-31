import * as Location from 'expo-location';
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { OutlinedButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { tabPaths } from '@/features/navigation/tabs';
import { GeoPoint } from '@/lib/campus/geo';
import type { WalkTarget } from './directions';

export type Position = { lat: number; lon: number; accuracy: number; at: number; heading: number | null };

export function foregroundWatch(following: boolean, receive: (fix: Position) => void, failed: () => void) {
  let generation = 0;
  let watch: Location.LocationSubscription | undefined;
  const pause = () => {
    generation++;
    watch?.remove();
    watch = undefined;
  };
  const change = (state: AppStateStatus) => {
    pause();
    if (state !== 'active') return;
    const current = generation;
    const error = () => {
      if (current === generation) failed();
    };
    void Location.watchPositionAsync(
      following ? { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 1000 } : { accuracy: Location.Accuracy.Balanced },
      ({ coords, timestamp }) => {
        if (current !== generation) return;
        receive({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy ?? Infinity, heading: coords.heading, at: timestamp });
      },
      error,
    ).then((sub) => {
      if (current === generation) watch = sub;
      else sub.remove();
    }, error);
  };
  const listener = AppState.addEventListener('change', change);
  if (AppState.currentState === 'active') change('active');
  return () => {
    listener.remove();
    pause();
  };
}

export function MyLocation({ onStart }: { onStart: (target: WalkTarget) => void }) {
  const [status, setStatus] = useState<'idle' | 'waiting' | 'failed'>('idle');
  const page = usePathname();
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), [page]);
  const locate = async () => {
    if (page !== tabPaths.map) return;
    setStatus('waiting');
    let live = true;
    let stop: (() => void) | undefined;
    const finish = (failed: boolean) => {
      live = false;
      stop?.();
      setStatus(failed ? 'failed' : 'idle');
    };
    cancel.current = () => finish(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!live) return;
      if (!permission.granted) return finish(true);
      stop = foregroundWatch(false, ({ lat, lon }) => {
        finish(false);
        onStart({ label: 'My location', point: new GeoPoint(lat, lon) });
      }, () => finish(true));
    } catch {
      if (live) finish(true);
    }
  };
  return <>
    <OutlinedButton label={status === 'waiting' ? 'Finding location…' : 'My location'} onPress={status === 'waiting' ? null : locate} />
    {status === 'failed' && <Text accessibilityRole="alert">Location unavailable. Choose a start below.</Text>}
  </>;
}
