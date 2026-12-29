import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TextButton } from '@/components/buttons';
import { OutlinedField } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { BottomSheet, Dialog, OverlayHost, PopupMenuButton, SheetScrollView, useOverlay } from '@/components/overlay';
import { Text } from '@/components/text';
import { answerMeasurements } from '@/test/app';
import { onItsSide } from '@/test/landscape';
import { pullDown } from '@/test/pull-down';
import { escape } from '@/test/voice-over';

const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
const show = (overlay: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}>{overlay}</SafeAreaProvider>);
const scroller = () => screen.container.queryAll((n) => n.type === 'RCTScrollView')[0]!;
const layout = (height: number) => fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height } } });

afterEach(() => jest.restoreAllMocks());

it('draws a menu on a surface of its own when its button is on glass', async () => {
  answerMeasurements();
  await show(
    <GlassSurface>
      <PopupMenuButton tooltip="More" items={[{ label: 'Skip this day', onPress: () => {} }]} />
    </GlassSurface>,
  );
  await fireEvent.press(screen.getByLabelText('More'));
  const shadows = [];
  for (let view = screen.getByText('Skip this day').parent; view; view = view.parent) {
    const { boxShadow } = StyleSheet.flatten(view.props.style as ViewStyle) ?? {};
    if (boxShadow !== undefined) shadows.push(boxShadow);
  }
  expect(shadows).toHaveLength(2);
});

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
  await pullDown(screen.getByTestId('sheet-handle'), 400, 100);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  await fireEvent(scroller(), 'contentSizeChange', 375, 300);
  await pullDown(screen.getByText('Edit class'), 400, 100);
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

it.each([
  ['dialog', (away: () => void) => <Dialog title="Paste" actions={null} onDismiss={away}><Text>Content</Text></Dialog>],
  ['sheet', (away: () => void) => <BottomSheet onDismiss={away}><Text>Content</Text></BottomSheet>],
] as const)('closes a %s with the escape gesture of VoiceOver', async (_, overlay) => {
  const onDismiss = jest.fn();
  await show(overlay(onDismiss));
  await escape();
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('gives VoiceOver a button on the handle of a sheet, and TalkBack only the one behind it', async () => {
  const onDismiss = jest.fn();
  const sheet = <BottomSheet onDismiss={onDismiss}><Text>Content</Text></BottomSheet>;
  await show(sheet);
  await fireEvent(screen.getByRole('button', { name: 'Dismiss' }), 'accessibilityTap');
  expect(onDismiss).toHaveBeenCalledTimes(1);
  jest.replaceProperty(Platform, 'OS', 'android');
  await show(sheet);
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
});

/** Opens a dialog with each title, one over the other. */
async function dialogs(...names: string[]) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SafeAreaProvider initialMetrics={metrics}><OverlayHost>{children}</OverlayHost></SafeAreaProvider>
  );
  const { result } = await renderHook(useOverlay, { wrapper });
  const closing: Record<string, () => void> = {};
  for (const title of names) {
    await act(async () => void result.current.open((close) => {
      closing[title] = close;
      return <Dialog title={title} actions={null} onDismiss={() => {}}><Text>Content</Text></Dialog>;
    }));
  }
  const titles = () => screen.queryAllByText(/Note|Review|Discard/).map((t) => t.props.children);
  return { closing, titles };
}

it('closes a dialog only after an iPhone has closed the one that was above it', async () => {
  jest.useFakeTimers();
  const { closing, titles } = await dialogs('Note', 'Review');
  await act(async () => closing.Review!());
  expect(titles()).toEqual(['Note']);
  await act(async () => jest.advanceTimersByTime(100));
  await act(async () => closing.Note!());
  await act(async () => jest.advanceTimersByTime(400));
  expect(titles()).toEqual(['Note']);
  await act(async () => jest.advanceTimersByTime(100));
  expect(titles()).toEqual([]);
  jest.useRealTimers();
});

it('closes a dialog at once when nothing leaves above it', async () => {
  jest.useFakeTimers();
  const { closing, titles } = await dialogs('Note', 'Review');
  await act(async () => closing.Review!());
  await act(async () => jest.advanceTimersByTime(600));
  await act(async () => closing.Note!());
  expect(titles()).toEqual([]);
  jest.useRealTimers();
});

it('closes a dialog under another one only after an iPhone has closed that one', async () => {
  jest.useFakeTimers();
  const { closing, titles } = await dialogs('Note', 'Review', 'Discard?');
  await act(async () => closing.Note!());
  expect(titles()).toEqual(['Note', 'Review', 'Discard?']);
  await act(async () => { closing['Discard?']!(); closing.Review!(); });
  expect(titles()).toEqual(['Note']);
  await act(async () => jest.advanceTimersByTime(500));
  expect(titles()).toEqual(['Note']);
  await act(async () => jest.advanceTimersByTime(100));
  expect(titles()).toEqual([]);
  jest.useRealTimers();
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

it('scrolls everything in a dialog but its buttons, which grow to twice their size', async () => {
  await show(
    <Dialog title="Remove all classes?" actions={<TextButton label="Cancel" onPress={() => {}} />} onDismiss={() => {}}>
      <Text>This clears the schedule.</Text>
    </Dialog>,
  );
  const content = within(scroller());
  expect(content.getByText('Remove all classes?')).toBeOnTheScreen();
  expect(content.getByText('This clears the schedule.')).toBeOnTheScreen();
  expect(content.queryByText('Cancel')).toBeNull();
  expect(screen.getByText('Cancel').props.maxFontSizeMultiplier).toBe(2);
});

it('gives up margins while a keyboard in landscape leaves room for little more than one field', async () => {
  const phone = onItsSide();
  await show(
    <>
      <Dialog title="Paste" actions={null} onDismiss={() => {}}>
        <Text>Content</Text>
      </Dialog>
      <BottomSheet label="Sheet" onDismiss={() => {}}>
        <Text>Results</Text>
      </BottomSheet>
    </>,
  );
  const card = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true)[0]!;
  const inside = scroller().parent;
  const handle = screen.getByTestId('sheet-handle');
  expect(card).toHaveStyle({ marginTop: 40 });
  expect(inside).toHaveStyle({ padding: 20 });
  expect(handle).toHaveStyle({ height: 48 });
  await phone.type();
  expect(card).toHaveStyle({ marginTop: 28 });
  expect(inside).toHaveStyle({ padding: 12 });
  expect(handle).toHaveStyle({ height: 20 });
  await phone.upright();
});

/** A dialog whose field in use has this place in its content. */
async function dialogWithField(field: { y: number; height: number }) {
  const { scrollTo, getInnerViewRef } = ScrollView.prototype;
  scrollTo.mockClear();
  getInnerViewRef.mockReturnValue({});
  const input = { measureLayout: (_content: object, done: (...frame: number[]) => void) => done(0, field.y, 300, field.height) };
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(input as never);
  await show(
    <Dialog title="Paste" actions={null} onDismiss={() => {}}>
      <OutlinedField label="Schedule" value="" onChangeText={() => {}} multiline minLines={5} maxLines={8} />
    </Dialog>,
  );
  return scrollTo;
}

it.each([
  ['the start of a field with less room than it needs', { y: 97, height: 142 }, 75, 95],
  ['the last line above the bottom outline', { y: 97, height: 80 }, 84, 95],
  ['the whole of a field with enough room', { y: 118, height: 142 }, 217, 55],
  ['a field that shows already where it is', { y: 43, height: 50 }, 217, 0],
])('scrolls a dialog to %s once the keyboard is up', async (_, field, room, y) => {
  const phone = onItsSide();
  const scrollTo = await dialogWithField(field);
  await layout(room);
  await phone.type();
  expect(scrollTo).toHaveBeenLastCalledWith({ y });
  await phone.upright();
});

it('follows a field that grows while someone types, and nothing else that grows', async () => {
  const phone = onItsSide();
  const field = { y: 60, height: 122 };
  const scrollTo = await dialogWithField(field);
  await layout(247);
  await phone.type();
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 0 });
  scrollTo.mockClear();
  await fireEvent(scroller(), 'contentSizeChange', 300, 320);
  expect(scrollTo).not.toHaveBeenCalled();
  field.height = 216;
  await fireEvent(scroller(), 'contentSizeChange', 300, 400);
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 41 });
  await phone.upright();
});

it('keeps a field of many lines within the room that a dialog has', async () => {
  const phone = onItsSide();
  await dialogWithField({ y: 0, height: 0 });
  const input = screen.getByLabelText('Schedule');
  expect(input).toHaveStyle({ minHeight: 142, maxHeight: 208 });
  await layout(180);
  expect(input).toHaveStyle({ minHeight: 142, maxHeight: 170 });
  await layout(75);
  expect(input).toHaveStyle({ minHeight: 65, maxHeight: 65 });
  await phone.upright();
});

it('leaves the field in use to Android, which shows it by itself', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const phone = onItsSide();
  const scrollTo = await dialogWithField({ y: 97, height: 142 });
  await phone.type();
  expect(scrollTo).not.toHaveBeenCalled();
  await layout(72);
  expect(screen.getByLabelText('Schedule')).toHaveStyle({ maxHeight: 62 });
  await phone.upright();
});

it.each(overlays)('gives a field its focus again once its %s is up, so that Android opens the keyboard', async (_, overlay) => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, 'OS', 'android');
  const field = { blur: jest.fn(), focus: jest.fn() };
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
  await show(overlay);
  await fireEvent(host(), 'show');
  jest.advanceTimersByTime(200);
  expect(field.blur).toHaveBeenCalledTimes(1);
  expect(field.focus).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
