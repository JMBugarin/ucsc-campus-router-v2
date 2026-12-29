import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, fireEvent, screen } from 'expo-router/testing-library';

import { doubleTap, openApp, settle, tapLabel, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { repoRoot, testCampus } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { announced } from '@/test/voice-over';

import { EasyRooms, roomPlaceId } from './easy-rooms';

const search = async (text: string) => {
  await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), text);
  await settle();
};
const missing = "Can't find your room? Tell us which one";
const room = 'kresge-academic-3201';

async function openRoom(rig: TestRig) {
  await openApp(rig, 'map');
  await search('kresge 3201');
  await tapText('Kresge College Academic Building 3201');
}
const write = async (label: string, text: string) => {
  await fireEvent.changeText(screen.getByLabelText(label), text);
  await settle();
};

describe('room ids', () => {
  it('are the ones the web map files feedback under', () => {
    const { places } = JSON.parse(readFileSync(join(repoRoot, 'web/public/data/places.json'), 'utf8')) as { places: { id: string; kind: string }[] };
    const onTheWeb = places.filter((p) => p.kind === 'room').map((p) => p.id);
    const here = new Set([...testCampus.buildings.values()].flatMap((b) => b.knownRooms.map((r) => roomPlaceId(b.id, r))));
    expect(onTheWeb.length).toBeGreaterThan(80);
    expect(onTheWeb.filter((id) => !here.has(id))).toEqual([]);
  });
});

describe('feedback on a room', () => {
  it('takes one easy vote, and remembers it', async () => {
    const transit = new FakeTransit();
    const rig = new TestRig({ transit });
    await openRoom(rig);
    expect(screen.getByText('Sent without your name, schedule or location.')).toBeOnTheScreen();
    await tapText('Easy to find');
    expect(transit.sent).toEqual([{ place: room, kind: 'easy' }]);
    expect(screen.getByText('Thanks. Marked easy to find.')).toBeOnTheScreen();
    expect(screen.queryByText('Easy to find')).toBeNull();
    expect(screen.getByText('You marked this room easy to find.')).toBeOnTheScreen();
    expect(rig.services().easyRooms.state).toEqual({ marked: [room], sending: [] });
  });

  it('does not count a vote that was not sent', async () => {
    const transit = new FakeTransit();
    transit.next = 'failed';
    await openRoom(new TestRig({ transit }));
    await tapText('Easy to find');
    expect(screen.getByText("Couldn't reach the server. Try again when you're online.")).toBeOnTheScreen();
    expect(screen.getByText('Easy to find')).toBeOnTheScreen();
  });

  it('sends one vote when the room is opened again before it arrived', async () => {
    const transit = new FakeTransit();
    let arrive = () => {};
    transit.hold = new Promise((resolve) => (arrive = resolve));
    await openRoom(new TestRig({ transit }));
    await tapText('Easy to find');
    await tapLabel('Clear search');
    await search('kresge 3201');
    await tapText('Kresge College Academic Building 3201');
    expect(screen.queryByText('Easy to find')).toBeNull();
    expect(screen.getByText('Sending…')).toBeOnTheScreen();
    arrive();
    await settle();
    expect(screen.getByText('You marked this room easy to find.')).toBeOnTheScreen();
    expect(transit.sent).toHaveLength(1);
  });

  it('keeps a note as it is while it is on its way', async () => {
    const transit = new FakeTransit();
    let arrive = () => {};
    transit.hold = new Promise((resolve) => (arrive = resolve));
    transit.next = 'failed';
    await openRoom(new TestRig({ transit }));
    await tapText('Add a tip');
    await write('How to find the room', 'Left');
    await tapLabel('Send');
    const field = screen.getByLabelText('How to find the room');
    expect(field.props.editable).toBe(false);
    await act(async () => field.props.onChangeText('Right'));
    expect(screen.getByDisplayValue('Left')).toBeOnTheScreen();
    arrive();
    await settle();
    await write('How to find the room', 'Right');
    expect(screen.getByDisplayValue('Right')).toBeOnTheScreen();
  });

  it('a double tap opens one note', async () => {
    await openRoom(new TestRig({ transit: new FakeTransit() }));
    await doubleTap(screen.getByText('Add a tip'));
    expect(screen.getAllByLabelText('How to find the room')).toHaveLength(1);
  });

  it('sends a tip, trimmed, and keeps the text when sending fails', async () => {
    const transit = new FakeTransit();
    await openRoom(new TestRig({ transit }));
    await tapText('Add a tip');
    expect(screen.getByLabelText('Send')).toBeDisabled();
    await write('How to find the room', '  Up the stairs by the café ');

    transit.next = 'busy';
    await tapLabel('Send');
    expect(screen.getByText('Lots of feedback right now. Try again in a minute.')).toBeOnTheScreen();
    expect(announced()).toBe('Lots of feedback right now. Try again in a minute.');
    expect(screen.getByDisplayValue(/Up the stairs/)).toBeOnTheScreen();

    transit.next = 'ok';
    await tapLabel('Send');
    expect(transit.sent).toEqual([{ place: room, kind: 'tip', message: 'Up the stairs by the café' }]);
    expect(screen.queryByLabelText('How to find the room')).toBeNull();
    expect(screen.getByText('Thanks. Your tip will be checked before it shows up.')).toBeOnTheScreen();
  });

  it('takes a wrong pin with or without a note, and nothing when cancelled', async () => {
    const transit = new FakeTransit();
    await openRoom(new TestRig({ transit }));
    await tapText('Pin or route was off');
    await tapLabel('Cancel');
    expect(transit.sent).toEqual([]);
    await tapText('Pin or route was off');
    await tapLabel('Send');
    expect(transit.sent).toEqual([{ place: room, kind: 'unclear' }]);
  });

  it('is not asked for a building, a room off the list or a dorm, nor in a build without the service', async () => {
    const question = 'Did this get you there?';
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    for (const [query, name] of [
      ['thimann labs', /^Thimann Lab/],
      ['BE 15', 'Jack Baskin Engineering 15'],
      ['c9 apt 2', 'College Nine Apartment Building 2'],
    ] as const) {
      await search(query);
      await tapText(name);
      expect(screen.getByText('Walk there')).toBeOnTheScreen();
      expect(screen.queryByText(question)).toBeNull();
    }
    await screen.unmount();
    await openRoom(new TestRig());
    expect(screen.queryByText(question)).toBeNull();
  });
});

describe('a missing room', () => {
  it('can be named under a search that did not find it', async () => {
    const transit = new FakeTransit();
    await openApp(new TestRig({ transit }), 'map');
    await search('crown 999');
    await tapText(missing);
    expect(screen.getByLabelText('The room, or the class and building').props.value).toBe('crown 999');
    await tapLabel('Send');
    expect(transit.sent).toEqual([{ place: 'campus', kind: 'missing', message: 'crown 999' }]);
    expect(screen.getByText("Thanks. We'll look for that room.")).toBeOnTheScreen();
  });

  it.each([
    ['kresge 3201', false],
    ['kresge', false],
    ['c9 apt 2', false],
    ['college 9 bus stop', false],
    ['kresge 99', true],
    ['zzzz', true],
  ])('is asked about for %s: %s', async (query, asked) => {
    await openApp(new TestRig({ transit: new FakeTransit() }), 'map');
    await search(query);
    expect(screen.queryAllByText(missing)).toHaveLength(asked ? 1 : 0);
  });

  it('is not asked about in a build without the service', async () => {
    await openApp(new TestRig(), 'map');
    await search('zzzz');
    expect(screen.queryByText(missing)).toBeNull();
  });
});

it('sends one easy vote per room, also when tapped twice', async () => {
  const rooms = new EasyRooms(new TestRig().prefs);
  const send = jest.fn(async () => 'ok' as const);
  await expect(Promise.all([rooms.vote('a', send), rooms.vote('a', send)])).resolves.toEqual(['ok', null]);
  await expect(rooms.vote('a', send)).resolves.toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps the last 200 easy rooms, the newest first', async () => {
  const { prefs } = new TestRig();
  const rooms = new EasyRooms(prefs);
  for (let i = 0; i < 201; i++) await rooms.vote(`room-${i}`, async () => 'ok');
  expect(rooms.state.marked).toHaveLength(200);
  expect(rooms.state.marked.slice(0, 2)).toEqual(['room-200', 'room-199']);
  expect(new EasyRooms(prefs).state).toEqual(rooms.state);
});
