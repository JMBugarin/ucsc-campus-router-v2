import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';

import RootLayout from '@/app/_layout';
import { MapPrefs, PrefTypeError } from '@/lib/storage/prefs';
import { meeting } from '@/test/helpers';
import { TestRig } from '@/test/rig';

const mockOpen = jest.fn<Promise<MapPrefs>, []>();
const mockCreate = jest.fn();
jest.mock('@/lib/storage/device-prefs', () => ({ loadDevicePrefs: () => mockOpen() }));
jest.mock('@/app-services', () => ({
  ...jest.requireActual('@/app-services'),
  createAppServices: () => mockCreate(),
}));
jest.mock('@/app-shell', () => ({
  AppShell: ({ openToday }: { openToday: boolean }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{openToday ? 'Editable tabs, Today first' : 'Editable tabs'}</Text>;
  },
}));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('@/features/reminders/expo-scheduler', () => ({ ExpoReminderScheduler: jest.fn(), showRemindersInForeground: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('waits behind the splash, blocks edits on failure and opens only after a successful retry', async () => {
  const first = Promise.withResolvers<MapPrefs>();
  const rig = new TestRig();
  mockOpen.mockReturnValueOnce(first.promise).mockResolvedValueOnce(rig.prefs);
  mockCreate.mockReturnValueOnce(rig.services());
  await render(<RootLayout />);
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  expect(screen.queryByText('Editable tabs')).toBeNull();
  await act(async () => { first.reject(new Error('copy interrupted')); });
  expect(console.warn).toHaveBeenCalledWith('Classmap startup failed', 'could not open saved data');
  expect(SplashScreen.hideAsync).toHaveBeenCalled();
  expect(screen.getByText("Couldn't open your saved classes")).toBeOnTheScreen();
  expect(mockCreate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Try again'));
  expect(mockOpen).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Editable tabs')).toBeOnTheScreen();
});

it('also offers retry when constructing the settings store throws', async () => {
  mockOpen.mockResolvedValueOnce(new MapPrefs());
  mockCreate.mockImplementationOnce(() => { throw new PrefTypeError('private_key', 'bool'); });
  await render(<RootLayout />);
  expect(console.warn).toHaveBeenCalledWith('Classmap startup failed', 'invalid stored setting');
  expect(screen.getByText(/couldn’t read a saved setting/)).toBeOnTheScreen();
  expect(screen.getByText('Try again')).toBeOnTheScreen();
  expect(screen.queryByText('Editable tabs')).toBeNull();
});

it('opens Today first once the saved classes are read', async () => {
  const rig = new TestRig({ stored: [meeting()] });
  mockOpen.mockResolvedValueOnce(rig.prefs);
  mockCreate.mockReturnValueOnce(rig.services());
  await render(<RootLayout />);
  expect(screen.getByText('Editable tabs, Today first')).toBeOnTheScreen();
});
