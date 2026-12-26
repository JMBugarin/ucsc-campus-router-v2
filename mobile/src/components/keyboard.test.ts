import { act, renderHook } from '@testing-library/react-native';
import { Dimensions, Keyboard, Platform, type KeyboardEvent, type ScaledSize } from 'react-native';

import { useKeyboardHeight } from './keyboard';

afterEach(() => jest.restoreAllMocks());

it.each([
  ['ios', 'keyboardWillShow', 336],
  // Android calls this keyboard 312 high and leaves out the 24 of the navigation bar under it.
  ['android', 'keyboardDidShow', 312],
] as const)('covers 336 of the screen on %s', async (os, event, height) => {
  jest.replaceProperty(Platform, 'OS', os);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 402, height: 874, scale: 3, fontScale: 1 } satisfies ScaledSize);
  const listen = jest.spyOn(Keyboard, 'addListener');
  const { result } = await renderHook(useKeyboardHeight);
  const show = listen.mock.calls.find(([name]) => name === event)![1];
  await act(async () => show({ endCoordinates: { screenX: 0, screenY: 538, width: 402, height } } as KeyboardEvent));
  expect(result.current).toBe(336);
});
