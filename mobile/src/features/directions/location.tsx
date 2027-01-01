import * as Location from 'expo-location';
import { usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { OutlinedButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { tabPaths } from '@/features/navigation/tabs';
import { GeoPoint } from '@/lib/campus/geo';
import type { Start } from './planner';

export type Position = { lat: number; lon: number; accuracy: number; at: number; heading: number | null; speed?: number | null };

/** A phone can first repeat where it was hours ago. */
const oldMs = { following: 20_000, finding: 60_000 };

/** [step] is how far the phone moves before it tells again. With 0 it also tells that it stands still. */
export function foregroundWatch(following: boolean, receive: (fix: Position) => void, failed: () => void, step = 3) {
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
      following ? { accuracy: Location.Accuracy.High, distanceInterval: step, timeInterval: 1000 } : { accuracy: Location.Accuracy.Balanced },
      ({ coords, timestamp }) => {
        if (current !== generation || Date.now() - timestamp > (following ? oldMs.following : oldMs.finding)) return;
        receive({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy ?? Infinity, heading: coords.heading, speed: coords.speed, at: timestamp });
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

const goodMetres = 100;
const roughMetres = 500;

/** The best position of the first eight seconds, or the first good one. */
export function findPosition(done: (fix: Position | null) => void): () => void {
  let best: Position | null = null;
  const end = () => {
    clearTimeout(timer);
    stop();
  };
  const finish = () => {
    end();
    done(best);
  };
  const timer = setTimeout(finish, 8000);
  const stop = foregroundWatch(false, (fix) => {
    if (best === null || fix.accuracy < best.accuracy) best = fix;
    if (fix.accuracy <= goodMetres) finish();
  }, finish);
  return end;
}

const problems = {
  failed: 'Location unavailable. Choose a start below.',
  imprecise: 'Precise location is off. Choose a start below.',
};

/** A start where the phone is, or null for a position that is no help. */
export const startAt = (fix: Position | null): Start | null => fix === null || fix.accuracy > roughMetres ? null
  : { label: 'My location', point: new GeoPoint(fix.lat, fix.lon), rough: fix.accuracy > goodMetres, heading: fix.heading, speed: fix.speed, accuracy: fix.accuracy };

/** Starts from where the phone is. With [auto] it does so by itself, if the student allowed that before. */
export function MyLocation({ auto, onStart }: { auto: boolean; onStart: (start: Start) => void }) {
  const [status, setStatus] = useState<'idle' | 'waiting' | keyof typeof problems>('idle');
  const shown = usePathname() === tabPaths.map;
  const cancel = useRef<() => void>(undefined);
  /** Goes up with each tap and each hide, so that a late answer about the permission counts for nothing. */
  const turn = useRef(0);
  const locate = (permission: Promise<Location.LocationPermissionResponse>, refused: 'idle' | 'failed') => {
    const mine = ++turn.current;
    const answered = (granted: boolean) => {
      if (mine !== turn.current) return;
      if (!granted) return setStatus(refused);
      setStatus('waiting');
      cancel.current = findPosition((fix) => {
        if (fix === null) return setStatus('failed');
        const start = startAt(fix);
        if (start === null) return setStatus('imprecise');
        onStart(start);
      });
    };
    permission.then(({ granted }) => answered(granted), () => answered(false));
  };
  const begin = useEffectEvent(() => {
    if (auto) locate(Location.getForegroundPermissionsAsync(), 'idle');
  });
  const end = useEffectEvent(() => {
    turn.current++;
    cancel.current?.();
    setStatus('idle');
  });
  useEffect(() => {
    if (!shown) return;
    begin();
    return () => end();
  }, [shown]);
  const press = () => {
    setStatus('waiting');
    locate(Location.requestForegroundPermissionsAsync(), 'failed');
  };
  return <>
    <OutlinedButton label={status === 'waiting' ? 'Finding location…' : 'My location'} onPress={status === 'waiting' ? null : press} />
    {status in problems && <Text accessibilityRole="alert">{problems[status as keyof typeof problems]}</Text>}
  </>;
}
