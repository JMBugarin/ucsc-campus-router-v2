import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { TestInstance } from 'test-renderer';

import { AppShell } from '@/app-shell';
import { ServicesProvider, type AppServices } from '@/app-services';
import * as tabsLayout from '@/app/(tabs)/_layout';
import MapRoute from '@/app/(tabs)/index';
import ScheduleRoute from '@/app/(tabs)/schedule';
import SettingsRoute from '@/app/(tabs)/settings';
import { tabPaths, type Tab } from '@/features/navigation/tabs';
import { currentSchedule, schedulesOf } from '@/features/schedule/quarter';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import { LookProvider } from '@/theme/accessibility';

import type { TestRig } from './rig';

/** Lets loads, animations and short delays finish, but not a message's display time. */
export async function settle(ms = 400): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

type MeasureInWindow = (callback: (x: number, y: number, width: number, height: number) => void) => void;

/** Jest's View answers no measurements, so menus that open beside their button would never open. */
export function answerMeasurements(x = 0, y = 0, width = 320, height = 48) {
  const methods = jest.requireActual<{ default: { measureInWindow: jest.Mock<ReturnType<MeasureInWindow>, Parameters<MeasureInWindow>> } }>(
    '@react-native/jest-preset/jest/MockNativeMethods',
  ).default;
  methods.measureInWindow.mockImplementation((callback) => callback(x, y, width, height));
}

/**
 * Opens the whole app on [tab] with the rig's fakes. `first` is where the app itself starts. `day` and `week` are the
 * Schedule page with the present quarter open.
 */
export async function openApp(rig: TestRig, tab: Tab | 'first' | 'day' | 'week' = 'day', before?: (services: AppServices) => void): Promise<AppServices> {
  answerMeasurements();
  const services = rig.appServices();
  before?.(services);
  if (tab === 'day' || tab === 'week') {
    const today = isoDate(pacificTime(services.clock()));
    const quarter = currentSchedule(schedulesOf(await services.schedule.meetings().catch(() => []), today), today);
    if (quarter !== null) services.schedulePage.open(quarter.name);
    services.schedulePage.show(tab);
  }
  const { supported, ...look } = rig.look;
  const environment = { current: async () => look, listen: () => () => {} };
  function Root() {
    return (
      <GestureHandlerRootView>
        <LookProvider supported={supported} environment={environment}>
          <ServicesProvider services={services}>
            <AppShell />
          </ServicesProvider>
        </LookProvider>
      </GestureHandlerRootView>
    );
  }
  await renderRouter(
    {
      _layout: Root,
      '(tabs)/_layout': tabsLayout,
      '(tabs)/index': MapRoute,
      '(tabs)/schedule': ScheduleRoute,
      '(tabs)/settings': SettingsRoute,
    },
    { initialUrl: tab === 'first' ? '/' : tabPaths[tab === 'day' || tab === 'week' ? 'schedule' : tab] },
  );
  await settle();
  return services;
}

export async function tap(element: TestInstance): Promise<void> {
  await fireEvent.press(element);
  await settle();
}

/** Taps a button again before the first tap shows anything. */
export async function doubleTap(element: TestInstance): Promise<void> {
  await fireEvent.press(element);
  await tap(element);
}

export const tapText = (text: string | RegExp) => tap(screen.getByText(text));

/** Taps a button by what a screen reader says for it. */
export const tapLabel = (label: string) => tap(screen.getByLabelText(label));

export const goToTab = (label: string) => tap(screen.getByRole('tab', { name: label }));

/** Starts one of the ways to add, from the Schedule page. */
export async function addBy(way: string): Promise<void> {
  await tapText('Add schedule');
  await tapText(way);
}
