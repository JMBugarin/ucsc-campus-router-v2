import { act, screen } from 'expo-router/testing-library';
import { AppState, Dimensions, StyleSheet, type AppStateStatus, type ViewStyle } from 'react-native';

import { openApp, settle, tapLabel } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

afterEach(() => jest.restoreAllMocks());

it('opens Map at the root and refreshes the clock and reminders once per return', async () => {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    if (event === 'change') listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
  const services = await openApp(new TestRig(), 'map');
  expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
  const refresh = jest.spyOn(services.now, 'refresh');
  const replan = jest.spyOn(services.reminders, 'replan');

  async function change(state: AppStateStatus) {
    await act(() => { listeners.forEach((listener) => listener(state)); });
    await settle();
  }

  await change('inactive');
  await change('background');
  expect(refresh).not.toHaveBeenCalled();
  expect(replan).not.toHaveBeenCalled();
  await change('active');
  await change('active');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(replan).toHaveBeenCalledTimes(1);

  await screen.unmount();
  await change('background');
  await change('active');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(replan).toHaveBeenCalledTimes(1);
});

it('starts on the map, with or without classes', async () => {
  await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'first');
  expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
  expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Schedule', 'Map', 'Settings']);
  await screen.unmount();
  await openApp(new TestRig({ now: mondayNoon }), 'first');
  expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
});

it('changes a style of the open page with the text size, without which an iPhone keeps the old size', async () => {
  const [window, device] = [Dimensions.get('window'), Dimensions.get('screen')];
  const textSize = (fontScale: number) => act(() => Dimensions.set({ window: { ...window, fontScale }, screen: device }));
  const leastWidthsAround = (label: string) => {
    const found = [];
    for (let view = screen.getByLabelText(label).parent; view; view = view.parent) {
      const width = StyleSheet.flatten(view.props.style as ViewStyle)?.minWidth;
      if (width !== undefined) found.push(width);
    }
    return found;
  };
  await openApp(new TestRig({ stored: [meeting()], now: mondayNoon }), 'day');
  for (const size of [1, 1.5]) {
    await textSize(size);
    expect(leastWidthsAround('Next day')).toEqual([size, size]);
  }
  await tapLabel('Week');
  await textSize(3);
  expect(leastWidthsAround('Fall 2026, XYZ 10')).toEqual([3, 3]);
  await act(() => Dimensions.set({ window, screen: device }));
});
