import { Stack } from 'expo-router';

import { useReduceMotion } from '@/theme/accessibility';

export const unstable_settings = { anchor: 'today' };

/** Today, and the Week over it. */
export default function TodayLayout() {
  const still = useReduceMotion();
  return <Stack screenOptions={{ headerShown: false, animation: still ? 'none' : 'fade', contentStyle: { backgroundColor: 'transparent' } }} />;
}
