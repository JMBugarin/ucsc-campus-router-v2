import { act } from '@testing-library/react-native';
import { Dimensions, Keyboard, type KeyboardEvent } from 'react-native';

/** An iPhone SE on its side. [type] opens its keyboard, [upright] ends it. Call it before the screen is rendered. */
export function onItsSide(fontScale = 1) {
  const [window, screen] = [Dimensions.get('window'), Dimensions.get('screen')];
  const side = { width: 667, height: 375, scale: 2, fontScale };
  Dimensions.set({ window: side, screen: side });
  const listen = jest.spyOn(Keyboard, 'addListener');
  const opened = { endCoordinates: { screenX: 0, screenY: 169, width: 667, height: 206 } } as KeyboardEvent;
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
