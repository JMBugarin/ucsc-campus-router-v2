import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** The phone's Reduce Motion setting, also when it changes while the app is open. */
export function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((now) => live && setOn(now), () => {});
    const changes = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => {
      live = false;
      changes.remove();
    };
  }, []);
  return on;
}
