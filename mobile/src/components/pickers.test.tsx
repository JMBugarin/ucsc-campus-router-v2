import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { openApp, tapText } from '@/test/app';
import { mondayNoon } from '@/test/helpers';
import { onItsSide } from '@/test/landscape';
import { myUcscPage, sampleCourses } from '@/test/ocr-pages';
import { TestRig } from '@/test/rig';
import { escape } from '@/test/voice-over';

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
  ['2026-09-24', 'Select date'],
  ['Starts', 'Select time'],
])('leaves room for OK under the wheels when a phone on its side opens %s', async (button, title) => {
  const phone = onItsSide();
  await addClass();
  await tapText(button);
  expect(screen.getByText(title)).toBeOnTheScreen();
  const card = screen.container.queryAll((node) => node.props.accessibilityViewIsModal === true).at(-1);
  expect(card).toHaveStyle({ padding: 12, marginTop: 8 });
  const picker = screen.container.queryAll((node) => typeof node.type === 'string' && node.props.displayIOS)[0]!;
  expect(picker.props.displayIOS).toBe('spinner');
  await phone.upright();
  expect(card).toHaveStyle({ marginTop: 24 });
});

it('gives the found rooms the space of the title above a keyboard in landscape', async () => {
  const phone = onItsSide();
  await openApp(withPicture(), 'schedule');
  await tapText('Read a photo');
  await tapText('XYZ 10 Lecture');
  await fireEvent.press(screen.getByLabelText('Find the room'));
  const title = screen.getByRole('header', { name: 'Find the room' });
  expect(title.parent).not.toHaveStyle({ maxHeight: expect.any(Number) });
  await phone.type();
  expect(screen.queryByRole('header', { name: 'Find the room' })).toBeNull();
  expect(screen.getByText(/Kresge College Academic Building 3201/)).toBeOnTheScreen();
  await phone.upright();
});

it('opens a menu longer than the screen at its chosen item, and closes it when the phone turns', async () => {
  const phone = onItsSide();
  await openApp(withPicture(), 'schedule');
  await tapText('Read a photo');
  await tapText('XYZ 10 Lecture');
  const scrolled = async (button: string) => {
    await fireEvent.press(screen.getByLabelText(button));
    return screen.container.queryAll((node) => typeof node.type === 'string' && node.props.contentOffset)[0]!.props.contentOffset;
  };
  expect(await scrolled('Type, Lecture')).toEqual({ x: 0, y: 0 });
  await tapText('Studio');
  // Six rows of 48 and 16 of padding, on a screen with room for 279.
  expect(await scrolled('Type, Studio')).toEqual({ x: 0, y: 25 });
  await phone.upright();
  expect(screen.queryByRole('menuitem')).toBeNull();
});

it('closes one layer of the class editor for each escape gesture of VoiceOver', async () => {
  await openApp(withPicture(), 'schedule');
  await tapText('Read a photo');
  await tapText('XYZ 10 Lecture');
  await fireEvent.press(screen.getByLabelText('Type, Lecture'));
  expect(screen.getByText('Studio')).toBeOnTheScreen();
  await escape();
  expect(screen.queryByText('Studio')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Find the room'));
  expect(screen.getByLabelText('Building and room')).toBeOnTheScreen();
  await escape();
  expect(screen.queryByLabelText('Building and room')).toBeNull();
  expect(screen.getByText('Edit class')).toBeOnTheScreen();
  await escape();
  expect(screen.queryByText('Edit class')).toBeNull();
  expect(screen.getByText('XYZ 10 Lecture')).toBeOnTheScreen();
});

it('presents the iOS date picker inside Add a class and returns the chosen date', async () => {
  await addClass();
  await fireEvent.changeText(screen.getByLabelText('Course'), 'SAMPLE 2');
  await tapText('2026-09-24');
  expect(modalDepth(screen.getByText('Select date'))).toBe(2);
  const input = screen.container.queryAll((node) => typeof node.type === 'string' && node.props.mode === 'date' && node.props.onChange)[0]!;
  await fireEvent(input, 'change', { nativeEvent: { timestamp: new Date(2026, 8, 28).getTime() } });
  await tapText('OK');
  expect(screen.getByText('2026-09-28')).toBeOnTheScreen();
  expect(screen.getByDisplayValue('SAMPLE 2')).toBeOnTheScreen();
});

it('presents another sheet or a picker inside the editor and keeps its edits', async () => {
  await openApp(withPicture(), 'schedule');
  await tapText('Read a photo');
  await tapText('XYZ 10 Lecture');
  const depth = modalDepth(screen.getByText('Edit class'));
  expect(depth).toBe(2);
  await fireEvent.changeText(screen.getByLabelText('Course'), 'SAMPLE 2');
  await tapText('2:40 PM');
  expect(modalDepth(screen.getByText('Select time'))).toBe(depth + 1);
  await tapText('OK');
  await fireEvent.press(screen.getByLabelText('Find the room'));
  expect(modalDepth(screen.getByLabelText('Building and room'))).toBe(depth + 1);
  await fireEvent.press(screen.getByText(/Kresge College Academic Building 3201/));
  expect(screen.getByDisplayValue('SAMPLE 2')).toBeOnTheScreen();
});

it('keeps Android dismissal separate from choosing a value', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
  await addClass();
  await tapText('2026-09-24');
  const date = open.mock.calls[0]![0];
  expect(date.mode).toBe('date');
  await act(async () => { date.onDismiss?.(); });
  expect(screen.getByText('2026-09-24')).toBeOnTheScreen();
  await tapText('Starts');
  const time = open.mock.calls[1]![0];
  const choice = new Date(2000, 0, 1, 14, 15);
  await act(async () => {
    time.onValueChange?.({ nativeEvent: { timestamp: choice.getTime(), utcOffset: 0 } }, choice);
  });
  expect(screen.getByText('2:15 PM')).toBeOnTheScreen();
});
