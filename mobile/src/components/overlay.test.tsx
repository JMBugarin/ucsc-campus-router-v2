import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, Keyboard, Platform, TextInput, type KeyboardEvent } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BottomSheet, Dialog } from '@/components/overlay';
import { Text } from '@/components/text';
import { pullDown } from '@/test/pull-down';

const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
const show = (overlay: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}>{overlay}</SafeAreaProvider>);

it('closes a sheet pulled down past half its height or with a fling, not with a short pull', async () => {
  const onDismiss = jest.fn();
  await show(
    <BottomSheet label="Sheet" onDismiss={onDismiss}>
      <Text>Edit class</Text>
    </BottomSheet>,
  );
  const sheet = screen.getByLabelText('Sheet');
  await fireEvent(sheet, 'layout', { nativeEvent: { layout: { height: 300 } } });

  await pullDown(screen.getByText('Edit class'), 140, 1000);
  expect(onDismiss).not.toHaveBeenCalled();
  await pullDown(screen.getByText('Edit class'), 160, 1000);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  await pullDown(screen.getByText('Edit class'), 40, 40);
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

const overlays = [
  ['dialog', <Dialog key="dialog" title="Paste" actions={null} onDismiss={() => {}}><Text>Content</Text></Dialog>],
  ['sheet', <BottomSheet key="sheet" onDismiss={() => {}}><Text>Content</Text></BottomSheet>],
] as const;
const host = () => screen.container.queryAll((n) => n.type === 'Modal')[0]!;

it.each(overlays)('leaves an iPhone in landscape when a %s opens', async (_, overlay) => {
  await show(overlay);
  expect(host().props.supportedOrientations).toContain('landscape');
});

it("drops a dialog's title while a keyboard in landscape leaves room for one field", async () => {
  const [window, size] = [Dimensions.get('window'), Dimensions.get('screen')];
  const landscape = { width: 667, height: 375, scale: 2, fontScale: 1 };
  Dimensions.set({ window: landscape, screen: landscape });
  const listen = jest.spyOn(Keyboard, 'addListener');
  await show(overlays[0][1]);
  expect(screen.getByText('Paste')).toBeVisible();
  const opened = { endCoordinates: { screenX: 0, screenY: 169, width: 667, height: 206 } } as KeyboardEvent;
  await act(async () => listen.mock.calls.filter(([name]) => name === 'keyboardWillShow').forEach(([, shown]) => shown(opened)));
  expect(screen.queryByText('Paste')).toBeNull();
  expect(screen.getByText('Content')).toBeVisible();
  listen.mockRestore();
  await act(async () => Dimensions.set({ window, screen: size }));
});

it.each(overlays)('gives a field its focus again once its %s is up, so that Android opens the keyboard', async (_, overlay) => {
  jest.useFakeTimers();
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const field = { blur: jest.fn(), focus: jest.fn() };
  const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
  await show(overlay);
  await fireEvent(host(), 'show');
  jest.advanceTimersByTime(200);
  expect(field.blur).toHaveBeenCalledTimes(1);
  expect(field.focus).toHaveBeenCalledTimes(1);
  focused.mockRestore();
  os.restore();
  jest.useRealTimers();
});
