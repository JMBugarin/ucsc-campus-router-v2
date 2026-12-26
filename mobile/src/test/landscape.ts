import { act } from '@testing-library/react-native';
import { Dimensions, Keyboard, type KeyboardEvent } from 'react-native';

/** Defaults to an iPhone SE on its side. [type] opens its keyboard, [upright] ends it. Call it before the screen is rendered. */
export function onItsSide(fontScale = 1, width = 667, height = 375, keyboard = 206) {
  const [window, screen] = [Dimensions.get('window'), Dimensions.get('screen')];
  const side = { width, height, scale: 2, fontScale };
  Dimensions.set({ window: side, screen: side });
  const listen = jest.spyOn(Keyboard, 'addListener');
  const opened = { endCoordinates: { screenX: 0, screenY: height - keyboard, width, height: keyboard } } as KeyboardEvent;
  return {
    type: async () => {
      for (const event of ['keyboardWillShow', 'keyboardDidShow'])
        await act(async () => listen.mock.calls.filter(([name]) => name === event).forEach(([, shown]) => shown(opened)));
    },
    upright: () => {
      listen.mockRestore();
      return act(async () => Dimensions.set({ window, screen }));
    },
  };
}

export const windows = [
  [568, 320], [718, 320], [640, 360], [808, 360], [667, 375], [844, 390], [914, 411], [932, 430],
  [320, 568], [360, 640], [375, 667], [402, 874],
] as const;

export const scales = [1, 1.5, 2, 2.143, 2.643, 3.143, 3.571];
export const insets = [
  { top: 52, bottom: 24, side: 0 },
  { top: 0, bottom: 0, side: 0 },
  { top: 0, bottom: 21, side: 62 },
];
