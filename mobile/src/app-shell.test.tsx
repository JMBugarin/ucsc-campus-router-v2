import { act, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import { openApp, settle } from '@/test/app';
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
