import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Platform, ScrollView, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TextButton } from '@/components/buttons';
import { BottomSheet, Dialog, SheetScrollView } from '@/components/overlay';
import { Text } from '@/components/text';
import { onItsSide } from '@/test/landscape';
import { pullDown } from '@/test/pull-down';

const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
const show = (overlay: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}>{overlay}</SafeAreaProvider>);
const scroller = () => screen.container.queryAll((n) => n.type === 'RCTScrollView')[0]!;
const layout = (height: number) => fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height } } });

afterEach(() => jest.restoreAllMocks());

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

it('pulls a sheet only by its handle while its content has more to scroll', async () => {
  const onDismiss = jest.fn();
  await show(
    <BottomSheet label="Sheet" onDismiss={onDismiss}>
      <SheetScrollView>
        <Text>Edit class</Text>
      </SheetScrollView>
    </BottomSheet>,
  );
  await layout(300);
  await fireEvent(scroller(), 'contentSizeChange', 375, 500);
  await pullDown(screen.getByText('Edit class'), 400, 100);
  expect(onDismiss).not.toHaveBeenCalled();
  await pullDown(screen.getByLabelText('Sheet').children[0] as never, 400, 100);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  await fireEvent(scroller(), 'contentSizeChange', 375, 300);
  await pullDown(screen.getByText('Edit class'), 400, 100);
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

it('scrolls everything in a dialog but its buttons', async () => {
  await show(
    <Dialog title="Remove all classes?" actions={<Text>Cancel</Text>} onDismiss={() => {}}>
      <Text>This clears the schedule.</Text>
    </Dialog>,
  );
  const content = within(scroller());
  expect(content.getByText('Remove all classes?')).toBeOnTheScreen();
  expect(content.getByText('This clears the schedule.')).toBeOnTheScreen();
  expect(content.queryByText('Cancel')).toBeNull();
});

it('gives up margins and large buttons while a keyboard in landscape leaves room for little more than one field', async () => {
  const phone = onItsSide();
  await show(
    <>
      <Dialog title="Paste" actions={<TextButton label="Import" onPress={() => {}} />} onDismiss={() => {}}>
        <Text>Content</Text>
      </Dialog>
      <BottomSheet label="Sheet" onDismiss={() => {}}>
        <Text>Results</Text>
      </BottomSheet>
    </>,
  );
  const card = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true)[0]!;
  const handle = screen.getByLabelText('Sheet').children[0];
  expect(card).toHaveStyle({ padding: 24, marginTop: 44 });
  expect(handle).toHaveStyle({ height: 48 });
  expect(screen.getByText('Import').props.maxFontSizeMultiplier).toBeUndefined();
  await phone.type();
  expect(card).toHaveStyle({ padding: 12, marginTop: 28 });
  expect(handle).toHaveStyle({ height: 20 });
  expect(screen.getByText('Import').props.maxFontSizeMultiplier).toBe(2);
  await phone.upright();
});

it.each([
  ['the start of a field with less room than it needs', 'ios', { y: 97, height: 142, room: 75 }, { y: 85 }],
  ['the whole of a field with enough room', 'ios', { y: 118, height: 142, room: 217 }, { y: 55 }],
  ['a field that shows already where it is', 'ios', { y: 43, height: 50, room: 217 }, { y: 0 }],
  ['nothing on Android, which does this itself', 'android', { y: 97, height: 142, room: 75 }, null],
] as const)('scrolls a dialog to %s once the keyboard is up', async (_, os, { y, height, room }, to) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  const { scrollTo, getInnerViewRef } = ScrollView.prototype;
  scrollTo.mockClear();
  getInnerViewRef.mockReturnValue({});
  const field = { measureLayout: (_content: object, done: (...frame: number[]) => void) => done(0, y, 300, height) };
  const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
  const phone = onItsSide();
  await show(
    <Dialog scrollable title="Paste" actions={null} onDismiss={() => {}}>
      <Text>Content</Text>
    </Dialog>,
  );
  const view = screen.container.queryAll((n) => n.type === 'RCTScrollView')[0]!;
  await fireEvent(view, 'layout', { nativeEvent: { layout: { height: room } } });
  await phone.type();
  if (to === null) expect(scrollTo).not.toHaveBeenCalled();
  else expect(scrollTo).toHaveBeenCalledWith(to);
  await phone.upright();
  focused.mockRestore();
  getInnerViewRef.mockReset();
  platform.restore();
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
