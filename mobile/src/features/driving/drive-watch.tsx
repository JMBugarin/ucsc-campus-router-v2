import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { foregroundWatch } from '@/features/directions/location';

const tag = 'drive';

/** Follows the car and keeps the screen on during a drive, on every tab and only while the app is in front. */
export function DriveWatch() {
  const s = useServices();
  const drive = useStore(s.driving);
  const driving = drive !== null && !drive.stopped;
  useEffect(() => {
    if (!driving) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const rest = () => {
      if (timer === undefined) return;
      clearInterval(timer);
      timer = undefined;
      s.driving.pause();
      deactivateKeepAwake(tag).catch(() => {});
    };
    const change = (state: AppStateStatus) => {
      if (state !== 'active') return rest();
      if (timer !== undefined) return;
      s.driving.resume();
      activateKeepAwakeAsync(tag).catch(() => {});
      timer = setInterval(() => s.driving.tick(Date.now()), 2000);
    };
    const listener = AppState.addEventListener('change', change);
    if (AppState.currentState === 'active') change('active');
    const stop = foregroundWatch(true, (fix) => s.driving.update(fix), () => s.driving.lose());
    return () => {
      stop();
      listener.remove();
      rest();
    };
  }, [driving, s]);
  return null;
}
