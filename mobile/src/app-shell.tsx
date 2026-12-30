import { DefaultTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OverlayHost } from '@/components/overlay';
import { SnackbarHost } from '@/components/snackbar';
import { tabPaths } from '@/features/navigation/tabs';
import { ChosenLook } from '@/theme/accessibility';

/** The pages are clear, so that the panel and the map show behind them. */
const clear = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: 'transparent' } };

/**
 * The app once its saved data is open: the tabs, and the hosts for messages and dialogs. With [openToday] it starts on
 * Today in place of the map, except from a link to another page.
 */
export function AppShell({ openToday = false }: { openToday?: boolean }) {
  const services = useServices();
  const { appearance, opaquePanels, reduceMotion } = useStore(services.settings);
  const router = useRouter();
  const path = usePathname();
  const start = useEffectEvent(() => {
    if (openToday && path === tabPaths.map) router.replace(tabPaths.today);
  });
  useEffect(() => start(), []);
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
