import * as pickers from '@/components/pickers';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { place, placeFor, type Place } from '@/features/search/place';
import type { RoomResolution } from '@/features/search/search-repository';
import { addBy, doubleTap, goToTab, openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { meeting, mondayNoon, testCampus } from '@/test/helpers';
import { classRow, course, myUcscPage, OcrPage, sampleCourses } from '@/test/ocr-pages';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

import { Meeting } from './meeting';
import { PictureException } from './ocr/picture-reader';
import { RecognizedText } from './ocr/recognized-text';

const page = myUcscPage(sampleCourses).build();
const dropped = course('DEF 30', 'Sample Dropped', [
  classRow('20009', '01', 'Lecture', 'Tu', '9:00AM', '9:55AM', 'Soc Sci 2 075', 'Pat Example'),
], { status: 'Dropped' });
const cards = (days = 'MWF', room = 'Baskin Engineering 152') =>
  new OcrPage().line(60, 100, 'BME 160 Lecture').line(60, 150, 'Cell Biology').line(60, 200, days + ' 1:20 PM - 2:25 PM')
    .line(60, 250, room).line(60, 400, 'ART 20 Discussion').line(60, 450, 'Th 8:30 AM - 9:35 AM').line(60, 500, 'Thimann 101').build();
const buildingName = 'Jack Baskin Engineering';
const label = buildingName + ' 152';
const baskin = place({ buildingName, label, query: label, buildingId: 'baskin-engineering', room: '152', roomKnown: true });
const path = '/fake/schedule.png';

function setup(reading = page, transit: FakeTransit | null = null) {
  const rig = new TestRig({ now: mondayNoon, transit });
  const picker = {
    pick: jest.fn(async (): Promise<string | null> => path),
    recognize: jest.fn(async (_path: string) => reading),
    release: jest.fn(async (_path: string) => {}),
  };
  const search = {
    search: jest.fn(async (_q: string): Promise<Place[]> => []),
    resolve: jest.fn(async (_q: string): Promise<RoomResolution> => ({ kind: 'building', roomKnown: true })),
  };
  rig.pictures = picker;
  rig.search = search;
  const read = async () => {
    await openApp(rig, 'schedule');
    await addBy('Read a picture');
  };
  return { rig, picker, search, read };
}

const shows = (message: string | RegExp) => expect(screen.getByText(message)).toBeOnTheScreen();
const absent = (message: string | RegExp) => expect(screen.queryByText(message)).toBeNull();

it('keeps all other imports when the phone cannot read a photo', async () => {
  await openApp(new TestRig(), 'schedule');
  await tapText('Add schedule');
  absent('Read a picture');
  ['Paste from MyUCSC', 'Calendar file', 'Add a class'].forEach(shows);
});

it('does nothing when the picker is cancelled', async () => {
  const { picker, read } = setup();
  picker.pick.mockResolvedValue(null);
  await read();
  expect(picker.pick).toHaveBeenCalledTimes(1);
  expect(picker.recognize).not.toHaveBeenCalled();
  absent('Check your classes');
});

it('disables import while reading and opens the review when done', async () => {
  const { picker, read } = setup();
  const hold = Promise.withResolvers<RecognizedText>();
  picker.recognize.mockReturnValue(hold.promise);
  await read();
  shows('Reading your picture…');
  expect(screen.getByRole('button', { name: 'Add schedule' })).toBeDisabled();
  hold.resolve(page);
  await settle();
  absent('Reading your picture…');
  shows('Check your classes');
});

it('keeps reading while a class is changed, and opens one review', async () => {
  const { rig, picker } = setup();
  rig.schedule.stored = [meeting()];
  const hold = Promise.withResolvers<RecognizedText>();
  picker.recognize.mockReturnValue(hold.promise);
  await openApp(rig, 'week');
  await addBy('Read a picture');
  await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
  await fireEvent.changeText(screen.getByLabelText('Title (optional)'), 'Sample Title');
  await tapText('Save');
  shows('Saved XYZ 10 Lecture.');
  shows('Reading your picture…');
  expect(screen.getByRole('button', { name: 'Add schedule' })).toBeDisabled();
  hold.resolve(page);
  await settle();
  absent('Reading your picture…');
  shows('Check your classes');
});

it.each(['cancelled', 'saved'])('opens the card of the picture, not that of a class that changed meanwhile (%s)', async (end) => {
  const { rig, picker } = setup();
  rig.schedule.stored = [meeting().copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' })];
  const hold = Promise.withResolvers<RecognizedText>();
  picker.recognize.mockReturnValue(hold.promise);
  const { schedulePage } = await openApp(rig, 'week');
  await addBy('Read a picture');
  await tap(screen.getAllByRole('button', { name: /^XYZ 10 Lecture, / })[0]!);
  await fireEvent.changeText(screen.getByLabelText('Title (optional)'), 'Sample Title');
  await tapText('Save');
  await tap(screen.getByRole('button', { name: /^Winter 2027, / }));
  expect(schedulePage.state.open).toBeNull();
  hold.resolve(page);
  await settle();
  await tapText(end === 'saved' ? /^Save \d class/ : 'Cancel');
  expect(schedulePage.state.open).toBe(end === 'saved' ? 'Fall 2026' : null);
});

it('opens the library once after a double tap', async () => {
  const { picker, rig } = setup();
  const hold = Promise.withResolvers<string | null>();
  picker.pick.mockReturnValue(hold.promise);
  await openApp(rig, 'week');
  await tapText('Add schedule');
  await doubleTap(screen.getByText('Read a picture'));
  expect(picker.pick).toHaveBeenCalledTimes(1);
  hold.resolve(null);
  await settle();
  await addBy('Read a picture');
  expect(picker.pick).toHaveBeenCalledTimes(2);
});

it('reports failure to open the library', async () => {
  const { picker, read } = setup();
  picker.pick.mockRejectedValue(new PictureException("Couldn't open your photos. Try again."));
  await read();
  shows(/Couldn't open your photos/);
  expect(picker.recognize).not.toHaveBeenCalled();
});

it.each([
  [new PictureException("That file isn't a picture I can read."), /isn't a picture/],
  [new Error('boom'), /Something went wrong reading that picture/],
] as const)('releases the copy and enables another try after %s', async (error, message) => {
  const { picker, read } = setup();
  picker.recognize.mockRejectedValue(error);
  await read();
  shows(message);
  absent('Reading your picture…');
  expect(picker.release).toHaveBeenCalledWith(path);
  expect(screen.getByRole('button', { name: 'Add schedule' })).toBeEnabled();
});

it.each([
  [new RecognizedText(100, 100, []), /couldn't find any text/],
  [new OcrPage().line(40, 40, 'Corner Cafe - Lunch Menu').cells(100, { 40: 'Margherita Pizza', 700: '$12.50' }).build(), /couldn't find any classes.*paste the text instead/],
] as const)('explains an empty result %s', async (reading, message) => {
  const { read, picker } = setup(reading);
  await read();
  shows(message);
  absent('Check your classes');
  expect(picker.release).toHaveBeenCalledTimes(1);
});

it('shows both notes when both readers report the same dropped course', async () => {
  const { read, picker } = setup(myUcscPage([dropped]).build());
  await read();
  shows('No classes found');
  expect(screen.getAllByText('Skipped DEF 30 (dropped).')).toHaveLength(2);
  absent('Check your classes');
  expect(picker.release).toHaveBeenCalledTimes(1);
});

it('shows the classes without saving and releases the temporary image', async () => {
  const { read, rig, picker } = setup();
  await read();
  shows('Found 4 classes.');
  shows(/Read on this phone/);
  shows('MATH 10 Lecture');
  shows('MoWeFr · 2:40 PM–\u200B3:45 PM');
  shows('Kresge Acad 3201');
  shows('On the map: Kresge College Academic Building 3201');
  shows('Save 4 classes');
  expect(picker.recognize).toHaveBeenCalledWith(path);
  expect(picker.release).toHaveBeenCalledTimes(1);
  expect(rig.schedule.stored).toHaveLength(0);
});

it('saves the checked rows and reports the result', async () => {
  const { read, rig } = setup();
  await read();
  await tapText('Save 4 classes');
  absent('Check your classes');
  shows(/Added 4 classes/);
  expect(rig.schedule.stored).toHaveLength(4);
  expect(rig.schedule.stored[1]).toMatchObject({
    days: [0, 2, 4], start: '14:40', end: '15:45', location: 'Kresge Acad 3201',
    startDate: '2026-09-24', endDate: '2026-12-04', course: 'MATH 10', component: 'Lecture',
  });
});

it('keeps the review after a failed save and retries', async () => {
  const { read, rig } = setup();
  rig.schedule.saveFails = new Error('disk');
  await read();
  await tapText('Save 4 classes');
  shows(/Couldn't save your classes/);
  expect(rig.schedule.stored).toHaveLength(0);
  rig.schedule.saveFails = null;
  await tapText('Save 4 classes');
  expect(rig.schedule.stored).toHaveLength(4);
});

it('cannot cancel an in-flight save', async () => {
  const { read, rig } = setup();
  const hold = Promise.withResolvers<void>();
  rig.schedule.saveHold = hold.promise;
  await read();
  await tapText('Save 4 classes');
  for (const name of ['Cancel import', 'Cancel']) expect(screen.getByRole('button', { name })).toBeDisabled();
  hold.resolve();
  await settle();
  absent('Check your classes');
  expect(rig.schedule.stored).toHaveLength(4);
});

it('does not add an already saved lecture twice', async () => {
  const { read, rig } = setup();
  rig.schedule.stored = [new Meeting({
    course: 'MATH 10', title: 'Sample Calculus', section: '01', component: 'Lecture', days: [0, 2, 4],
    start: '14:40', end: '15:45', location: 'Kresge Acad 3201', startDate: '2026-09-24', endDate: '2026-12-04',
  })];
  await read();
  await tapText('Save 4 classes');
  shows(/1 already there/);
  expect(rig.schedule.stored).toHaveLength(4);
});

it('shows notes both before and after saving', async () => {
  await setup(myUcscPage([sampleCourses[0]!, dropped]).build()).read();
  shows('Skipped DEF 30 (dropped).');
  await tapText('Save 2 classes');
  shows(/Added 2 classes.*Skipped DEF 30/);
});

it.each(['Cancel', 'Cancel import', 'back'])('asks before discarding with %s', async (where) => {
  const { read, rig } = setup();
  await read();
  if (where === 'back') {
    const modal = screen.container.queryAll((node) => typeof node.type === 'string' && !!node.props.onRequestClose)[0]!;
    await fireEvent(modal, 'requestClose');
  } else await tap(screen.getByRole('button', { name: where }));
  shows('Nothing has been saved.');
  await tapText('Keep checking');
  shows('Check your classes');
  await tapText('Cancel');
  await tapText('Discard');
  absent('Check your classes');
  expect(rig.schedule.stored).toHaveLength(0);
});

it('opens one form and one question after a double tap', async () => {
  await setup().read();
  for (const [button, title, back] of [[/^MATH 10 Lecture/, 'Edit class', 'Cancel'], ['Cancel import', 'Discard this import?', 'Keep checking']] as const) {
    await doubleTap(screen.getByRole('button', { name: button }));
    expect(screen.getAllByText(title)).toHaveLength(1);
    await tap(screen.getAllByRole('button', { name: back }).at(-1)!);
    absent(title);
  }
});

it('marks uncertain days without preventing save', async () => {
  await setup(cards('MoWer')).read();
  shows('Found 2 classes, 1 needs a look.');
  shows('Tap a class to fix its room, time or days.');
  shows('The days may be wrong.');
  expect(screen.getByRole('button', { name: 'Save 2 classes' })).toBeEnabled();
});

it('keeps the count in one live region for TalkBack when the class that needs a look goes', async () => {
  await setup(cards('MoWer')).read();
  const region = (text: string) => {
    let at: TestInstance | null = screen.getByText(text);
    while (at !== null && at.props.accessibilityLiveRegion !== 'polite') at = at.parent;
    return at;
  };
  const before = region('Found 2 classes, 1 needs a look.');
  expect(before).not.toBeNull();
  await tapLabel('Remove BME 160 Lecture');
  expect(region('Found 1 class.')).toBe(before);
});

it('accepts an edited class and clears the uncertainty', async () => {
  const { read, rig } = setup(cards('MoWer'));
  await read();
  await tapText('BME 160 Lecture');
  shows('Edit class');
  shows('Check this one: The days may be wrong.');
  await tapText('Fr');
  absent(/Check this one/);
  await tapText('Done');
  absent('The days may be wrong.');
  shows('Found 2 classes.');
  await tapText('Save 2 classes');
  expect(rig.schedule.stored[0]?.days).toEqual([0, 2]);
});

it('blocks saving a missing time until the class is removed', async () => {
  const bad = new OcrPage().line(60, 100, 'BME 160 Lecture').line(60, 150, 'MWF 1:20 PM -').line(60, 175, ':25 PM')
    .line(60, 230, 'Thimann 101').line(60, 400, 'ART 20 Discussion').line(60, 450, 'Th 8:30 AM - 9:35 AM').line(60, 500, 'Thimann 101');
  const { read, rig } = setup(bad.build());
  await read();
  shows('Pick a start and end time.');
  expect(screen.getByRole('button', { name: 'Save 2 classes' })).toBeDisabled();
  await tapLabel('Remove BME 160 Lecture');
  await tapText('Save 1 class');
  expect(rig.schedule.stored.map((m) => m.course)).toEqual(['ART 20']);
});

it('can undo a removal', async () => {
  await setup().read();
  await tapLabel('Remove MATH 10 Lecture');
  shows('Found 3 classes.');
  expect(announced()).toBe('Removed MATH 10 Lecture.');
  absent('MATH 10 Lecture');
  await tapText('Undo');
  shows('Found 4 classes.');
  expect(announced()).toBe('Found 4 classes.');
  shows('MATH 10 Lecture');
});

it('leaves an empty review without asking', async () => {
  await setup(cards()).read();
  await tapLabel('Remove BME 160 Lecture');
  await tapLabel('Remove ART 20 Discussion');
  shows('No classes left.');
  expect(screen.getByRole('button', { name: 'Save 0 classes' })).toBeDisabled();
  await tapText('Cancel');
  absent('Discard this import?');
  absent('Check your classes');
});

it('validates the editor and lets the student remove a class', async () => {
  await setup(cards()).read();
  await tapText('BME 160 Lecture');
  await fireEvent.changeText(screen.getByLabelText('Course'), '');
  await tapText('Done');
  shows('Enter the course, like CSE 130.');
  expect(announced()).toBe('Enter the course, like CSE 130.');
  await tapText('Remove');
  shows('Found 1 class.');
});

const wrong = 'Baskin Engr 15Z';
function unknownRoom() {
  const result = setup(cards('MWF', wrong));
  result.search.resolve.mockImplementation(async (q) => ({ kind: q === wrong ? 'unknown' : 'building', roomKnown: null }));
  result.search.search.mockResolvedValue([baskin]);
  return result;
}

it('a double tap in the review opens one search for a room and one picker for the dates', async () => {
  const picked = Promise.withResolvers<null>();
  const pickDate = jest.fn(() => picked.promise);
  const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
  try {
    await unknownRoom().read();
    await doubleTap(screen.getByText('Change dates'));
    expect(pickDate).toHaveBeenCalledTimes(1);
    picked.resolve(null);
    await settle();
    await doubleTap(screen.getByText('Find the room'));
    expect(screen.getAllByLabelText('Building and room')).toHaveLength(1);
  } finally { spy.mockRestore(); }
});

it.each(['finder', 'suggestion'])('checks and saves the corrected room via %s', async (how) => {
  const { read, search, rig } = unknownRoom();
  await read();
  shows("Not a campus room the map knows.");
  shows('Use ' + label);
  if (how === 'finder') {
    await tapText('Find the room');
    expect(screen.getByDisplayValue(wrong)).toBeOnTheScreen();
    expect(search.search.mock.calls).toEqual([[wrong], [wrong]]);
    await tapText(label);
  } else await tapText('Use ' + label);
  absent("Not a campus room the map knows.");
  absent('Use ' + label);
  shows(label);
  shows('Found 2 classes.');
  expect(search.resolve).toHaveBeenLastCalledWith(label);
  await tapText('Save 2 classes');
  expect(rig.schedule.stored[0]?.location).toBe(label);
});

it.each([[], [{ ...baskin, roomKnown: false }], [{ ...baskin, room: null }], new Error('lookup failed')].map((answer) => ({ answer })))(
  'keeps the finder without an eligible suggestion %#', async ({ answer }) => {
    const { search, read } = unknownRoom();
    if (answer instanceof Error) search.search.mockRejectedValue(answer);
    else search.search.mockResolvedValue(answer);
    await read();
    absent(/^Use /);
    shows('Find the room');
  },
);

it('marks an unlisted room in a known building', async () => {
  const { read, search } = setup(cards());
  search.resolve.mockResolvedValueOnce({ kind: 'building', roomKnown: false });
  await read();
  shows("This building doesn't list that room. Check the number.");
  shows('Find the room');
});

it('does not offer a finder for online or TBA', async () => {
  const { read, search } = setup(cards('MWF', 'Online'));
  search.resolve.mockResolvedValueOnce({ kind: 'online', roomKnown: null }).mockResolvedValueOnce({ kind: 'tba', roomKnown: null });
  await read();
  shows('Found 2 classes.');
  absent('Find the room');
  expect(search.search).not.toHaveBeenCalled();
});

it('checks each distinct room once and checks edits', async () => {
  const { read, search } = setup();
  await read();
  expect(new Set(search.resolve.mock.calls.flat()).size).toBe(4);
  await tapText('MATH 10 Lecture');
  await fireEvent.changeText(screen.getByDisplayValue('Kresge Acad 3201'), 'Kresge Acad 3105');
  await tapText('Done');
  expect(search.resolve).toHaveBeenCalledTimes(5);
  expect(search.resolve).toHaveBeenLastCalledWith('Kresge Acad 3105');
});

it('reports failed room checks and saves the rooms as read', async () => {
  const { read, search, rig } = setup();
  search.resolve.mockRejectedValue(new Error('lookup failed'));
  await read();
  shows(/Couldn't check the rooms/);
  shows('Found 4 classes.');
  await tapText('Save 4 classes');
  expect(rig.schedule.stored).toHaveLength(4);
});

it('fills absent dates from the current term', async () => {
  const { read, rig } = setup(cards());
  await read();
  shows(/run Sep 24, 2026 to Dec 4, 2026/);
  await tapText('Save 2 classes');
  expect(rig.schedule.stored.map((m) => [m.startDate, m.endDate])).toEqual(Array(2).fill(['2026-09-24', '2026-12-04']));
});

it('preserves individual dates when shared dates change', async () => {
  const pickDate = jest.fn().mockResolvedValueOnce(new Date(2026, 8, 28)).mockResolvedValueOnce(new Date(2026, 9, 5)).mockResolvedValueOnce(new Date(2026, 11, 11));
  const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
  try {
    const { read, rig } = setup(cards());
    await read();
    await tapText('BME 160 Lecture');
    await tapText('Sep 24, 2026');
    await tapText('Done');
    await tapText('Change dates');
    await tapText('Save 2 classes');
    expect(rig.schedule.stored.map((m) => [m.startDate, m.endDate])).toEqual([['2026-09-28', '2026-12-04'], ['2026-10-05', '2026-12-11']]);
  } finally { spy.mockRestore(); }
});

it('gives a class that comes back with Undo the shared dates of now', async () => {
  const pickDate = jest.fn().mockResolvedValueOnce(new Date(2026, 9, 5)).mockResolvedValueOnce(new Date(2026, 10, 20));
  const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
  try {
    const { read, rig } = setup(cards());
    await read();
    await tapLabel('Remove BME 160 Lecture');
    await tapText('Change dates');
    await tapText('Undo');
    shows(/run Oct 5, 2026 to Nov 20, 2026/);
    await tapText('Save 2 classes');
    expect(rig.schedule.stored.map((m) => [m.course, m.startDate, m.endDate])).toEqual([
      ['BME 160', '2026-10-05', '2026-11-20'], ['ART 20', '2026-10-05', '2026-11-20'],
    ]);
  } finally { spy.mockRestore(); }
});

it('gives a class with its own dates those dates again with Undo', async () => {
  const pickDate = jest.fn().mockResolvedValueOnce(new Date(2026, 8, 28)).mockResolvedValueOnce(new Date(2026, 9, 5)).mockResolvedValueOnce(new Date(2026, 10, 20));
  const spy = jest.spyOn(pickers, 'usePickers').mockReturnValue({ pickDate, pickTime: jest.fn() });
  try {
    const { read, rig } = setup(cards());
    await read();
    await tapText('BME 160 Lecture');
    await tapText('Sep 24, 2026');
    await tapText('Done');
    await tapLabel('Remove BME 160 Lecture');
    await tapText('Change dates');
    await tapText('Undo');
    await tapText('Save 2 classes');
    expect(rig.schedule.stored.map((m) => [m.startDate, m.endDate])).toEqual([['2026-09-28', '2026-12-04'], ['2026-10-05', '2026-11-20']]);
  } finally { spy.mockRestore(); }
});

it('requires dates when neither the reading nor a term provides them', async () => {
  const { read, rig } = setup(cards());
  rig.terms = [];
  await read();
  shows(/Choose when they run/);
  shows('Choose dates');
  expect(screen.getAllByText('Pick the first and last dates.')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Save 2 classes' })).toBeDisabled();
});

it('needs no term when the page shows dates', async () => {
  const { read, rig } = setup();
  rig.terms = [];
  await read();
  absent(/The picture shows no dates/);
});

it.each([1, 2, 3])('opens the review and editor at %ix text', async (fontScale) => {
  const window = Dimensions.get('window');
  const size = Dimensions.get('screen');
  const metrics = { width: 900, height: 2400, scale: 1, fontScale };
  try {
    Dimensions.set({ window: metrics, screen: metrics });
    const { read, search } = setup(cards('MoWer'));
    search.resolve.mockResolvedValueOnce({ kind: 'unknown', roomKnown: null });
    await read();
    const close = screen.getByRole('button', { name: 'Cancel import' });
    expect(close).toBeEnabled();
    expect(close.parent!.parent).toHaveStyle({ position: 'absolute', top: 8, end: 12 });
    expect(screen.getByText('Check your classes').parent).toHaveStyle({ paddingTop: 20, paddingStart: 12, paddingEnd: 60 });
    await tapText('BME 160 Lecture');
    shows('Edit class');
  } finally { await act(async () => { Dimensions.set({ window, screen: size }); }); }
});

it('keeps what the student corrected when a note under the review is sent', async () => {
  const transit = new FakeTransit();
  const { rig, picker } = setup(page, transit);
  const reading = Promise.withResolvers<RecognizedText>();
  picker.recognize.mockReturnValue(reading.promise);
  const { focusedPlace } = await openApp(rig, 'schedule');
  await addBy('Read a picture');
  await goToTab('Map');
  await act(async () => focusedPlace.focus(placeFor(testCampus, 'Kresge Acad 3201')!));
  await tapText('Add a tip');
  await fireEvent.changeText(screen.getByLabelText('How to find the room'), 'Behind the stairs');
  const sent = Promise.withResolvers<void>();
  transit.hold = sent.promise;
  await tapText('Send');
  reading.resolve(page);
  await settle();
  await tapLabel('Remove MATH 10 Lecture');
  shows('Save 3 classes');
  sent.resolve();
  await settle();
  shows('Save 3 classes');
  absent('MATH 10 Lecture');
  shows('Undo');

  await tapText('Save 3 classes');
  absent('Check your classes');
  await waitFor(() => expect(screen.queryByLabelText('How to find the room')).toBeNull());
  expect(rig.schedule.stored).toHaveLength(3);
});

it('keeps the review if the temporary copy cannot be removed', async () => {
  const { picker, read, rig } = setup();
  picker.release.mockRejectedValue(new Error('cache unavailable'));
  await read();
  shows('Found 4 classes.');
  expect(rig.schedule.stored).toHaveLength(0);
});

it('keeps the recognition error when cleanup also fails', async () => {
  const { picker, read } = setup();
  picker.recognize.mockRejectedValue(new PictureException('Picture unavailable.'));
  picker.release.mockRejectedValue(new Error('cache unavailable'));
  await read();
  shows('Picture unavailable.');
  absent('Reading your picture…');
});

it.each([false, true])('locks the reviewed classes during Save (failure %s)', async (fails) => {
  const { read, rig } = unknownRoom();
  const hold = Promise.withResolvers<void>();
  rig.schedule.saveHold = hold.promise;
  await read();
  if (!fails) {
    await tapLabel('Remove ART 20 Discussion');
    shows('Undo');
  }
  const controls = () => [/^BME 160 Lecture/, 'Edit', 'Remove BME 160 Lecture', 'Use ' + label, 'Find the room', 'Change dates']
    .flatMap((name) => screen.getAllByRole('button', { name }));
  await tapText(fails ? 'Save 2 classes' : 'Save 1 class');
  for (const control of controls()) expect(control).toBeDisabled();
  absent('Undo');
  if (fails) rig.schedule.saveFails = new Error('disk');
  hold.resolve();
  await settle();
  if (fails) {
    shows(/Couldn't save your classes/);
    for (const control of controls()) expect(control).toBeEnabled();
    expect(rig.schedule.stored).toEqual([]);
    rig.schedule.saveFails = null;
    await tapLabel('Remove ART 20 Discussion');
    await tapText('Save 1 class');
  }
  expect(rig.schedule.stored.map((m) => [m.label, m.location])).toEqual([['BME 160 Lecture', wrong]]);
});
