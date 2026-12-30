import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { renderHook } from '@testing-library/react-native';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { Dimensions, Platform } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { openApp, tapText } from '@/test/app';
import { mondayNoon } from '@/test/helpers';
import { onItsSide, windows } from '@/test/landscape';
import { myUcscPage, sampleCourses } from '@/test/ocr-pages';
import { TestRig } from '@/test/rig';
import { escape } from '@/test/voice-over';
import { lightColors } from '@/theme/colors';
import { useTheme } from '@/theme/use-theme';

import { OverlayHost } from './overlay';
import { usePickers } from './pickers';

afterEach(() => jest.restoreAllMocks());

function modalDepth(element: TestInstance) {
  let count = 0;
  for (let node = element.parent; node; node = node.parent) {
    if (typeof node.type === 'string' && node.props.onRequestClose) count++;
  }
  return count;
}

async function addClass() {
  await openApp(new TestRig({ now: mondayNoon }), 'schedule');
  await tapText('Add a class');
}

function withPicture() {
  const rig = new TestRig({ now: mondayNoon });
  rig.pictures = {
    pick: async () => '/fake/schedule.png',
    recognize: async () => myUcscPage(sampleCourses).build(),
    release: async () => {},
  };
  return rig;
}

it.each([
  ['Sep 24, 2026', 'Select date'],
  ['Starts', 'Select time'],
])('leaves room for OK under the wheels when a phone on its side opens %s', async (button, title) => {
  const phone = onItsSide();
  await addClass();
  await tapText(button);
  expect(screen.getByText(title)).toBeOnTheScreen();
  const card = screen.container.queryAll((node) => node.props.accessibilityViewIsModal === true).at(-1);
  expect(card).toHaveStyle({ marginTop: 8 });
  expect(screen.getByText(title).parent!.parent!.parent).toHaveStyle({ padding: 12 });
  const picker = screen.container.queryAll((node) => typeof node.type === 'string' && node.props.displayIOS)[0]!;
  expect(picker.props.displayIOS).toBe('spinner');
  await phone.upright();
  expect(card).toHaveStyle({ marginTop: 20 });
});

it.each([[320, 'spinner'], [375, 'inline']])('shows the date on an iPhone %i points wide as %s', async (width, display) => {
  const phone = onItsSide(1, width, 667);
  await addClass();
  await tapText('Sep 24, 2026');
  const picker = screen.container.queryAll((node) => typeof node.type === 'string' && node.props.displayIOS)[0]!;
  expect(picker.props.displayIOS).toBe(display);
  expect(picker).toHaveStyle({ maxWidth: width - 72 });
  await phone.upright();
});

it('gives the found rooms the space of the title above a keyboard in landscape', async () => {
  const phone = onItsSide();
  await openApp(withPicture(), 'schedule');
  await tapText('Read a picture');
  await tapText('MATH 10 Lecture');
  await fireEvent.press(screen.getByLabelText('Find the room'));
  const title = screen.getByRole('header', { name: 'Find the room' });
  expect(title.parent).not.toHaveStyle({ maxHeight: expect.any(Number) });
  await phone.type();
  expect(screen.queryByRole('header', { name: 'Find the room' })).toBeNull();
  expect(screen.queryByText('Building and room')).toBeNull();
  expect(screen.getByLabelText('Building and room')).toBeOnTheScreen();
  expect(screen.getByText('Kresge College Academic Building 3201')).toBeOnTheScreen();
  await phone.upright();
});

it('opens a menu longer than the screen at its chosen item, and closes it when the phone turns', async () => {
  const phone = onItsSide();
  await openApp(withPicture(), 'schedule');
  await tapText('Read a picture');
  await tapText('MATH 10 Lecture');
  const scrolled = async (button: string) => {
    await fireEvent.press(screen.getByLabelText(button));
    return screen.container.queryAll((node) => typeof node.type === 'string' && node.props.contentOffset)[0]!.props.contentOffset;
  };
  expect(await scrolled('Type, Lecture')).toEqual({ x: 0, y: 0 });
  await tapText('Studio');
  // Six rows of 48 and 8 of padding, on a screen with room for 279.
  expect(await scrolled('Type, Studio')).toEqual({ x: 0, y: 17 });
  await phone.upright();
  expect(screen.queryByRole('menuitem')).toBeNull();
});

it('closes one layer of the class editor for each escape gesture of VoiceOver', async () => {
  await openApp(withPicture(), 'schedule');
  await tapText('Read a picture');
  await tapText('MATH 10 Lecture');
  await fireEvent.press(screen.getByLabelText('Type, Lecture'));
  expect(screen.getByText('Studio')).toBeOnTheScreen();
  await escape();
  expect(screen.queryByText('Studio')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Find the room'));
  expect(screen.getByLabelText('Building and room')).toBeOnTheScreen();
  await escape();
  await waitFor(() => expect(screen.queryByLabelText('Building and room')).toBeNull());
  expect(screen.getByText('Edit class')).toBeOnTheScreen();
  await escape();
  await waitFor(() => expect(screen.queryByText('Edit class')).toBeNull());
  expect(screen.getByText('MATH 10 Lecture')).toBeOnTheScreen();
});

it('presents the iOS date picker inside Add a class and returns the chosen date', async () => {
  await addClass();
  await fireEvent.changeText(screen.getByLabelText('Course'), 'SAMPLE 2');
  await tapText('Sep 24, 2026');
  expect(modalDepth(screen.getByText('Select date'))).toBe(2);
  const input = screen.container.queryAll((node) => typeof node.type === 'string' && node.props.mode === 'date' && node.props.onChange)[0]!;
  expect(input.props.accentColor).toBe(lightColors.accentPicker);
  await fireEvent(input, 'change', { nativeEvent: { timestamp: new Date(2026, 8, 28).getTime() } });
  await tapText('OK');
  expect(screen.getByText('Sep 28, 2026')).toBeOnTheScreen();
  expect(screen.getByDisplayValue('SAMPLE 2')).toBeOnTheScreen();
});

it('presents another sheet or a picker inside the editor and keeps its edits', async () => {
  await openApp(withPicture(), 'schedule');
  await tapText('Read a picture');
  await tapText('MATH 10 Lecture');
  const depth = modalDepth(screen.getByText('Edit class'));
  expect(depth).toBe(2);
  await fireEvent.changeText(screen.getByLabelText('Course'), 'SAMPLE 2');
  await tapText('2:40 PM');
  expect(modalDepth(screen.getByText('Select time'))).toBe(depth + 1);
  await tapText('OK');
  await fireEvent.press(screen.getByLabelText('Find the room'));
  expect(modalDepth(screen.getByLabelText('Building and room'))).toBe(depth + 1);
  await fireEvent.press(screen.getByText('Kresge College Academic Building 3201'));
  expect(screen.getByDisplayValue('SAMPLE 2')).toBeOnTheScreen();
});

it('keeps Android dismissal separate from choosing a value', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
  await addClass();
  await tapText('Sep 24, 2026');
  const date = open.mock.calls[0]![0];
  expect(date.mode).toBe('date');
  await act(async () => { date.onDismiss?.(); });
  expect(screen.getByText('Sep 24, 2026')).toBeOnTheScreen();
  await tapText('Starts');
  const time = open.mock.calls[1]![0];
  const choice = new Date(2000, 0, 1, 14, 15);
  await act(async () => {
    time.onValueChange?.({ nativeEvent: { timestamp: choice.getTime(), utcOffset: 0 } }, choice);
  });
  expect(screen.getByText('2:15 PM')).toBeOnTheScreen();
});

it('opens the date again after Android could not show it', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
  await addClass();
  await tapText('Sep 24, 2026');
  await act(async () => { open.mock.calls[0]![0].onError?.(new Error('no activity')); });
  await tapText('Sep 24, 2026');
  expect(open).toHaveBeenCalledTimes(2);
});

async function androidClock() {
  jest.replaceProperty(Platform, 'OS', 'android');
  const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
  const dismiss = jest.spyOn(DateTimePickerAndroid, 'dismiss').mockResolvedValue(true);
  const { result } = await renderHook(() => ({ ...usePickers(), ...useTheme() }), { wrapper: OverlayHost });
  return { open, dismiss, pick: () => result.current.pickTime({ hour: 9, minute: 30 }), accent: result.current.colors.accentFill };
}

async function resize(width: number, height: number) {
  const size = { ...Dimensions.get('window'), width, height };
  await act(async () => Dimensions.set({ window: size, screen: size }));
}

it('uses accented wheels only for short Android windows', async () => {
  const phone = onItsSide();
  try {
    const { pick, open, dismiss, accent } = await androidClock();
    for (const [width, height] of windows) {
      await resize(width, height);
      const answer = pick();
      const picker = open.mock.calls.at(-1)![0];
      picker.onDismiss?.();
      expect(await answer).toBeNull();
      if (height < 480) {
        expect(picker).toMatchObject({ display: 'spinner', positiveButton: { textColor: accent }, negativeButton: { textColor: accent } });
      } else {
        expect(picker.display).toBeUndefined();
        expect(picker.positiveButton).toBeUndefined();
      }
    }
    expect(dismiss).not.toHaveBeenCalled();
  } finally {
    await phone.upright();
  }
});

it('closes the clock once on a turn and ignores its late answer after the wheels open', async () => {
  const phone = onItsSide(1, 360, 640);
  try {
    const { pick, open, dismiss } = await androidClock();
    const answer = pick();
    const clock = open.mock.calls[0]![0];
    await resize(360, 620);
    expect(dismiss).not.toHaveBeenCalled();
    await resize(640, 360);
    await resize(718, 320);
    expect(dismiss).toHaveBeenCalledWith('time');
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(await answer).toBeNull();

    const wheels = pick();
    clock.onDismiss?.();
    const duplicate = pick();
    expect(open).toHaveBeenCalledTimes(2);
    expect(await duplicate).toBeNull();
    const choice = new Date(2000, 0, 1, 11, 25);
    const spinner = open.mock.calls[1]![0];
    spinner.onValueChange?.({ nativeEvent: { timestamp: choice.getTime(), utcOffset: 0 } }, choice);
    spinner.onDismiss?.();
    expect(await wheels).toEqual({ hour: 11, minute: 25 });
  } finally {
    await phone.upright();
  }
});

it('allows another time after an Android picker error', async () => {
  const { pick, open } = await androidClock();
  const answer = pick();
  const picker = open.mock.calls[0]![0];
  expect(picker.onError).toBeDefined();
  picker.onError?.(new Error('no activity'));
  expect(await answer).toBeNull();
  const next = pick();
  expect(open).toHaveBeenCalledTimes(2);
  open.mock.calls[1]![0].onDismiss?.();
  expect(await next).toBeNull();
});
