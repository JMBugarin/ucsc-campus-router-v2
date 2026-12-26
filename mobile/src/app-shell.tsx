import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useServices } from '@/app-services';
import { OverlayHost } from '@/components/overlay';
import { SnackbarHost } from '@/components/snackbar';
import { type } from '@/theme/typography';
import { usePageStyle } from '@/theme/use-page-style';
import { useTheme } from '@/theme/use-theme';

/** The app once its saved data is open: the tabs, the week page, and the hosts for messages and dialogs. */
export function AppShell() {
  const { colors: c } = useTheme();
  const page = usePageStyle();
  const services = useServices();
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
    <SnackbarHost>
      <OverlayHost>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: page,
            headerStyle: { backgroundColor: c.bgCanvas },
            headerTintColor: c.labelPrimary,
            headerTitleStyle: { fontSize: type.headline.fontSize, fontWeight: '600', color: c.labelPrimary },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: 'minimal',
          }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="week" options={{ headerShown: true, title: 'Week' }} />
        </Stack>
        <StatusBar style="auto" />
      </OverlayHost>
    </SnackbarHost>
  );
}
