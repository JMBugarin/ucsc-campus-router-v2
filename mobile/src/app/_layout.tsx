import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppShell } from '@/app-shell';
import { createAppServices, ServicesProvider, type AppServices } from '@/app-services';
import { FilledButton } from '@/components/buttons';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { campusHours } from '@/features/map/refresh-hours';
import { ExpoReminderScheduler, showRemindersInForeground } from '@/features/reminders/expo-scheduler';
import { devicePictureReader } from '@/features/schedule/ocr/device-picture-reader';
import { loadDevicePrefs } from '@/lib/storage/device-prefs';
import { PrefTypeError } from '@/lib/storage/prefs';
import { deviceAccessibility, LookProvider, glassSupportedOnThisPhone } from '@/theme/accessibility';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

void SplashScreen.preventAutoHideAsync();
showRemindersInForeground();

type Start = { kind: 'opening' } | { kind: 'failed'; invalidSetting: boolean } | { kind: 'ready'; services: AppServices; hasClasses: boolean };

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <LookProvider supported={glassSupportedOnThisPhone()} environment={deviceAccessibility}>
        <Starting />
      </LookProvider>
    </GestureHandlerRootView>
  );
}

/** The splash screen stays up until the saved data is open. Nothing can be edited before that. */
function Starting() {
  const [start, setStart] = useState<Start>({ kind: 'opening' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    async function startApp() {
      try {
        const prefs = await loadDevicePrefs();
        if (live) {
          const services = createAppServices({ prefs, scheduler: new ExpoReminderScheduler(), pictures: devicePictureReader() });
          const classes = await services.schedule.meetings().catch(() => []);
          if (live) setStart({ kind: 'ready', services, hasClasses: classes.length > 0 });
        }
      } catch (error) {
        if (!live) return;
        const invalidSetting = error instanceof PrefTypeError;
        // Native errors can include file paths or preference values.
        console.warn('Classmap startup failed', invalidSetting ? 'invalid stored setting' : 'could not open saved data');
        setStart({ kind: 'failed', invalidSetting });
      }
    }
    void startApp();
    return () => {
      live = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (start.kind !== 'ready') return;
    const refresh = () => void campusHours.refresh(start.services.prefs);
    refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => listener.remove();
  }, [start]);
  const retry = () => {
    setStart({ kind: 'opening' });
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    if (start.kind !== 'opening') void SplashScreen.hideAsync();
  }, [start.kind]);
  if (start.kind === 'opening') return null;
  if (start.kind === 'failed') return <OpenFailed invalidSetting={start.invalidSetting} onRetry={retry} />;
  return (
    <ServicesProvider services={start.services}>
      <AppShell openToday={start.hasClasses} />
    </ServicesProvider>
  );
}

function OpenFailed({ invalidSetting, onRetry }: { invalidSetting: boolean; onRetry: () => void }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.failed, { backgroundColor: c.bgCanvas }]}>
      <Icon name="warn" size={32} color={c.accentFill} />
      <Text variant="titleLarge">Couldn&apos;t open your saved classes</Text>
      <Text style={type.body} color="labelSecondary">
        {invalidSetting
          ? 'Classmap couldn’t read a saved setting. Your classes are still on this phone.'
          : 'Classmap couldn’t open the data saved on this phone. Try again in a moment.'}
      </Text>
      <FilledButton label="Try again" onPress={onRetry} />
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  failed: { flex: 1, justifyContent: 'center', padding: space.xl, gap: space.sm },
});
