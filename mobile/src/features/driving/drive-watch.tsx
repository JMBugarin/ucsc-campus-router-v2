import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

import { useServices, useStore } from '@/app-services';
import { foregroundWatch } from '@/features/directions/location';

const tag = 'drive';

/** Follows the car and keeps the screen on during a drive, on every tab and only while the app is in front. */
export function DriveWatch() {
  const s = useServices();
  const driving = useStore(s.driving) !== null;
  useEffect(() => {
    if (!driving) return;
    activateKeepAwakeAsync(tag).catch(() => {});
    const stop = foregroundWatch(true, (fix) => s.driving.update(fix), () => s.driving.lose());
    return () => {
      stop();
      deactivateKeepAwake(tag).catch(() => {});
    };
  }, [driving, s]);
  return null;
}
