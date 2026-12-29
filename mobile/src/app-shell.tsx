import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OverlayHost } from '@/components/overlay';
import { SnackbarHost } from '@/components/snackbar';
import { ChosenLook } from '@/theme/accessibility';

/** The pages are clear, so that the panel and the map show behind them. */
const clear = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: 'transparent' } };

/** The app once its saved data is open: the tabs, and the hosts for messages and dialogs. */
export function AppShell() {
  const services = useServices();
  const { appearance, opaquePanels, reduceMotion } = useStore(services.settings);
  useEffect(() => {
    let last = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && last !== 'active') {
        services.now.refresh();
        void services.reminders.replan();
      }
      last = next;
    });
    return () => subscription.remove();
  }, [services]);
  return (
    <ChosenLook appearance={appearance} opaquePanels={opaquePanels} reduceMotion={reduceMotion}>
      <ThemeProvider value={clear}>
        <SnackbarHost>
          <OverlayHost>
            <Stack screenOptions={{ headerShown: false }} />
            <StatusBar style="auto" />
          </OverlayHost>
        </SnackbarHost>
      </ThemeProvider>
    </ChosenLook>
  );
}
