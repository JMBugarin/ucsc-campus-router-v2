import { launchImageLibraryAsync } from 'expo-image-picker';
import { screen } from 'expo-router/testing-library';

import { openApp, tapText } from '@/test/app';
import { mondayNoon } from '@/test/helpers';
import { myUcscPage, sampleCourses } from '@/test/ocr-pages';
import { TestRig } from '@/test/rig';

import { getTextRecognition } from '../../../../modules/text-recognition';
import { DevicePictureReader, devicePictureReader } from './device-picture-reader';
import { PictureException } from './picture-reader';

jest.mock('../../../../modules/text-recognition', () => ({ getTextRecognition: jest.fn() }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Current: 'current' },
}));
const mockDelete = jest.fn();
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    constructor(private uri: string) {}
    delete() { mockDelete(this.uri); }
  },
}));

const launch = jest.mocked(launchImageLibraryAsync);
const recognize = jest.fn();
const reader = new DevicePictureReader({ recognize });
const uri = 'file:///cache/ImagePicker/shot.png';
const choose = (uri: string) => launch.mockResolvedValue({ canceled: false, assets: [{ uri, width: 1290, height: 2796 }] });

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getTextRecognition).mockReturnValue({ recognize });
});

it('picks an original image without editing and returns null on cancel', async () => {
  choose(uri);
  expect(await reader.pick()).toBe(uri);
  expect(launch).toHaveBeenCalledWith({
    mediaTypes: ['images'], allowsEditing: false, quality: 1, preferredAssetRepresentationMode: 'current',
  });
  await reader.release(uri);
  launch.mockResolvedValue({ canceled: true, assets: null });
  expect(await reader.pick()).toBeNull();
});

it('deletes only the copy this picker returned, once', async () => {
  for (const path of ['file:///photos/original.jpg', 'file:///cache/ImagePicker/../other.png', uri]) {
    choose(path);
    await reader.pick();
    await reader.release(path);
    await reader.release(path);
  }
  await reader.release('file:///cache/ImagePicker/other.png');
  expect(mockDelete.mock.calls).toEqual([[uri]]);
});

it.each(['load_failed', 'ERR_FAILED_TO_READ_IMAGE'])('explains an iCloud failure (%s)', async (code) => {
  launch.mockRejectedValue({ code });
  await expect(reader.pick()).rejects.toThrow(/iCloud/);
});

it.each([{ code: 'boom', message: 'secret detail' }, new Error('unexpected')])('hides picker details %#', async (error) => {
  launch.mockRejectedValue(error);
  await expect(reader.pick()).rejects.toThrow("Couldn't open your photos. Try again.");
});

it('refuses an empty path', async () => {
  choose('');
  await expect(reader.pick()).rejects.toThrow(/another/);
});

it('passes the local path and reads the native reply', async () => {
  recognize.mockResolvedValue({
    width: 1290, height: 2796,
    lines: [{ text: 'CSE 101', confidence: 0.98, x: 0.1, y: 0.1, w: 0.2, h: 0.02, words: [] }],
  });
  const text = await reader.recognize(uri);
  expect(recognize).toHaveBeenCalledWith('/cache/ImagePicker/shot.png');
  expect(text.height).toBe(2796);
  expect(text.lines[0]?.text).toBe('CSE 101');
});

it.each([
  ['unreadable', "That file isn't a picture I can read."],
  ['too_large', 'That picture is too large to read. Try a screenshot of just your schedule.'],
  ['failed', "I couldn't read that picture. Try a clearer screenshot."],
  ['something_new', "I couldn't read that picture. Try a clearer screenshot."],
])('replaces the platform details for %s', async (code, message) => {
  recognize.mockRejectedValue({ code, message: 'raw detail' });
  await expect(reader.recognize(uri)).rejects.toEqual(new PictureException(message));
});

it('offers the reader only when the build has the module', async () => {
  expect(devicePictureReader()).toBeInstanceOf(DevicePictureReader);
  jest.mocked(getTextRecognition).mockReturnValue(null);
  expect(devicePictureReader()).toBeNull();
  await expect(new DevicePictureReader(null).recognize(uri)).rejects.toThrow(/isn't available on this device.*paste/);
});

it.each([null, { width: 0, height: 10, lines: [] }])('rejects a malformed reply %#', async (reply) => {
  recognize.mockResolvedValue(reply);
  await expect(reader.recognize(uri)).rejects.toThrow(/clearer screenshot/);
});

it('gives up after 90 seconds', async () => {
  jest.useFakeTimers();
  try {
    recognize.mockReturnValue(new Promise(() => {}));
    const reading = expect(reader.recognize(uri)).rejects.toThrow(/too long/);
    jest.advanceTimersByTime(90_000);
    await reading;
  } finally {
    jest.useRealTimers();
  }
});

it('takes the native reply through the parser into review and releases the copy', async () => {
  const rig = new TestRig({ now: mondayNoon });
  rig.pictures = devicePictureReader();
  choose(uri);
  recognize.mockResolvedValue(myUcscPage(sampleCourses).build().toJson());
  await openApp(rig, 'schedule');
  await tapText('Read a picture');
  expect(screen.getByText('Check your classes')).toBeOnTheScreen();
  expect(screen.getByText('MATH 10 Lecture')).toBeOnTheScreen();
  expect(screen.getByText('Save 4 classes')).toBeOnTheScreen();
  expect(mockDelete).toHaveBeenCalledWith(uri);
});
