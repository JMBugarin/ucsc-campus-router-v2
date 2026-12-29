import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, Keyboard, Pressable, StyleSheet, Text, TextInput, type KeyboardEvent, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Panel, PanelBar, PanelPage } from '@/components/panel';
import { panelLayout, type Detent } from '@/components/panel-layout';
import { SnackbarHost, useSnackbar } from '@/components/snackbar';
import { LookProvider } from '@/theme/accessibility';
import { space } from '@/theme/scale';

const upright = { width: 402, height: 874, scale: 3, fontScale: 1 };
const device = Dimensions.get('screen');
const size = (window: typeof upright) => act(() => Dimensions.set({ window, screen: device }));

const heights = { peek: 150, half: 402, full: 787 };

const listeners = new Map<string, (event: KeyboardEvent) => void>();
beforeEach(async () => {
  jest.useFakeTimers();
  listeners.clear();
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    listeners.set(name, listener as (event: KeyboardEvent) => void);
    return { remove: () => listeners.delete(name) } as unknown as ReturnType<typeof Keyboard.addListener>;
  });
  await size(upright);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await size({ width: device.width, height: device.height, scale: device.scale, fontScale: 1 });
});

const pressed = jest.fn();
function Sheet({ first }: { first: Detent }) {
  const [detent, setDetent] = useState(first);
  const { show } = useSnackbar();
  return (
    <Panel detent={detent} onDetent={setDetent} behind={<Text>map</Text>}>
      <PanelPage title="Today" actions={<Pressable accessibilityLabel="Week" onPress={pressed} />}>
        <TextInput accessibilityLabel="Room" />
        <Text onPress={() => show({ message: 'Skipped', action: { label: 'Undo', onPress: () => {} } })}>Skip</Text>
      </PanelPage>
      <PanelBar>
        <Text>tabs</Text>
      </PanelBar>
    </Panel>
  );
}

async function open(first: Detent, reduceMotion = false) {
  const environment = { current: async () => ({ reduceTransparency: false, increaseContrast: false, reduceMotion }), listen: () => () => {} };
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } }}>
      <LookProvider supported={false} environment={environment}>
        <GestureHandlerRootView>
          <SnackbarHost>
            <Sheet first={first} />
          </SnackbarHost>
        </GestureHandlerRootView>
      </LookProvider>
    </SafeAreaProvider>,
  );
  await wait(0);
}

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
// The published type of this function is the one of the web, which gives nothing.
const animated = getAnimatedStyle as unknown as (view: unknown) => { height: number; bottom: number };
const frame = () => animated(screen.getByTestId('panel'));
const handle = () => screen.getByLabelText('Panel height');
const keyboard = (name: string, height: number) =>
  act(async () => listeners.get(name)?.({ endCoordinates: { height, screenY: 874 - height, screenX: 0, width: 402 } } as KeyboardEvent));
const list = () => screen.getByTestId('panel').queryAll((n) => n.type === 'RCTScrollView')[0]!;
const flat = (style: unknown) => StyleSheet.flatten(style as ViewStyle);

it('goes to the next height with each tap on the grabber', async () => {
  await open('peek');
  expect(frame()).toMatchObject({ height: heights.peek, bottom: 8 });
  for (const next of [heights.half, heights.full, heights.peek]) {
    await fireEvent.press(handle());
    await wait(400);
    expect(frame().height).toBe(next);
  }
});

it('keeps a message over the tab bar, and over the whole panel when it is low', async () => {
  const bottom = () => flat(screen.container.queryAll((n) => n.props.onAccessibilityEscape !== undefined)[0]!.props.style)!.bottom;
  const overBar = panelLayout(upright, { top: 0, right: 0, bottom: 0, left: 0 }, 0).clear + space.sm;
  await open('half');
  await fireEvent.press(screen.getByText('Skip'));
  expect(bottom()).toBe(overBar);
  await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  expect(bottom()).toBe(8 + heights.peek + space.sm);
  await size({ ...upright, width: 874, height: 402 });
  expect(bottom()).toBe(overBar);
});

it.each(['grabber', 'header'])('follows a drag on the %s and stops at the nearest height', async (part) => {
  await open('half');
  const drag = createGestureController(`panel-${part}`);
  await act(async () => {
    drag.begin();
    drag.activate();
    drag.update({ translationY: -100 } as never);
    jest.advanceTimersByTime(20);
  });
  expect(frame().height).toBe(heights.half + 100);
  await act(async () => {
    drag.update({ translationY: -250 } as never);
    drag.end({ velocityY: 0 } as never);
  });
  await wait(0);
  await wait(400);
  expect(frame().height).toBe(heights.full);
  expect(handle().props.accessibilityValue).toEqual({ text: 'Full' });
});

it('tells a screen reader its height, which changes by swipes and stops at both ends', async () => {
  await open('half');
  const swipe = async (actionName: string) => {
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName } });
    await wait(400);
    return [handle().props.accessibilityValue.text, frame().height];
  };
  expect(handle().props.accessibilityRole).toBe('adjustable');
  expect(await swipe('increment')).toEqual(['Full', heights.full]);
  expect(await swipe('increment')).toEqual(['Full', heights.full]);
  expect(await swipe('decrement')).toEqual(['Half', heights.half]);
  expect(await swipe('decrement')).toEqual(['Low', heights.peek]);
  expect(await swipe('decrement')).toEqual(['Low', heights.peek]);
});

it('moves over time, and at once with Reduce Motion', async () => {
  await open('peek');
  await fireEvent.press(handle());
  await wait(100);
  expect(frame().height).toBeGreaterThan(heights.peek);
  expect(frame().height).toBeLessThan(heights.half);
  await screen.unmount();

  await open('peek', true);
  await fireEvent.press(handle());
  await wait(17);
  expect(frame().height).toBe(heights.half);
});

it('is full above the keyboard while a field in it is in use, and as high as before after that', async () => {
  await open('half');
  await keyboard('keyboardWillShow', 336);
  await wait(400);
  expect(frame()).toMatchObject({ height: heights.half, bottom: 8 });
  await keyboard('keyboardWillHide', 0);

  await fireEvent(screen.getByTestId('panel'), 'focus');
  await keyboard('keyboardWillShow', 336);
  await wait(400);
  expect(frame()).toMatchObject({ height: 874 - 344 - 8, bottom: 344 });
  expect(screen.queryByText('tabs')).toBeNull();
  await keyboard('keyboardWillHide', 0);
  await fireEvent(screen.getByTestId('panel'), 'blur');
  await wait(400);
  expect(frame()).toMatchObject({ height: heights.half, bottom: 8 });
  expect(screen.getByText('tabs')).toBeOnTheScreen();
});

it('closes the keyboard for the grabber, or the panel would stay full', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockReturnValue();
  await open('full');
  await fireEvent(screen.getByTestId('panel'), 'focus');
  await keyboard('keyboardWillShow', 336);
  await fireEvent.press(handle());
  expect(dismiss).toHaveBeenCalledTimes(1);
  await keyboard('keyboardWillHide', 0);
  await fireEvent(screen.getByTestId('panel'), 'blur');
  await wait(400);
  expect(frame().height).toBe(heights.peek);
});

it('is a side panel with its full height and without a grabber on a phone on its side', async () => {
  await size({ width: 874, height: 402, scale: 3, fontScale: 1 });
  await open('half');
  expect(screen.queryByLabelText('Panel height')).toBeNull();
  expect(frame()).toMatchObject({ height: 386, bottom: 8 });
  expect(flat(screen.getByTestId('panel').props.style)).toMatchObject({ left: 8, width: 392 });

  // The keyboard covers its lower part, and the list ends clear of it.
  await fireEvent(screen.getByTestId('panel'), 'focus');
  await keyboard('keyboardWillShow', 224);
  await wait(400);
  expect(frame()).toMatchObject({ height: 386, bottom: 8 });
  expect(flat(list().props.contentContainerStyle)!.paddingBottom).toBe(216 + 12);
});

it('turns with the phone without an animation', async () => {
  await open('half');
  await size({ width: 874, height: 402, scale: 3, fontScale: 1 });
  await wait(17);
  expect(frame().height).toBe(386);
});

it('keeps the buttons beside the title', async () => {
  await open('half');
  await fireEvent.press(screen.getByLabelText('Week'));
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('header', { name: 'Today' })).toBeOnTheScreen();
});
