import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoRoot, testCampus } from '@/test/helpers';

import { Building, Campus, RoomFloor, roomGuideFromOverride } from './campus';
import { GeoPoint } from './geo';

describe('floors', () => {
  it('come from a walk or a published source, never the room number or map level', () => {
    // The campus map puts McHenry 1340 on level L3; the library's floor plan says floor 1.
    expect(testCampus.roomFloor('mchenry-library', '1340')?.text).toBe('Floor 1 · one floor below the main entrance');
    expect(testCampus.roomFloor('merrill-academic', '102')?.text).toBe('Floor 2 · upstairs');
    expect(testCampus.roomFloor('merrill-academic', '002')?.text).toBe('Floor 1 · entrance level');
    expect(testCampus.roomFloor('engineering-2', '192')?.text).toBe('Floor 1');
    expect(testCampus.roomFloor('baskin-engineering', '372')).toBeNull();
    expect(testCampus.roomFloor('social-sciences-2', '071')).toBeNull();
    expect(testCampus.roomFloor('mchenry-library', null)).toBeNull();
  });

  it('every published floor names its source and a real room', () => {
    expect(testCampus.floors.size).toBeGreaterThan(0);
    testCampus.floors.forEach((f, key) => {
      const [b, room] = key.split(':');
      expect([key, testCampus.buildings.get(b!)?.roomPoints.has(room!)]).toEqual([key, true]);
      expect([key, f.sourceUrl?.startsWith('https://')]).toEqual([key, true]);
      expect(f.label).toMatch(/^(\d{1,2}|G)$/);
    });
  });

  it('a walked floor wins over a published one', () => {
    const campus = new Campus(
      [new Building({ id: 'b', name: 'Test Hall', aliases: ['Test Hall'] })],
      { 'b:101': { floor: '2', checked: '2026-11-20' } },
      new Map([['b:101', new RoomFloor('1', 'entrance', 'Map', 'https://x')]]),
    );
    expect(campus.roomFloor('b', '101')?.text).toBe('Floor 2');
    expect(campus.roomFloor('b', '101')?.checked).toBe(true);
  });
});

describe('room guides', () => {
  it('need a checked date', () => {
    expect(roomGuideFromOverride({ note: 'x' })).toBeNull();
    expect(roomGuideFromOverride(null)).toBeNull();
  });

  it('carry what was checked', () => {
    const g = roomGuideFromOverride({
      access: 'outside',
      entrance: { lat: 37.0, lon: -122.0, label: 'Courtyard door' },
      wing: 'North wing',
      note: 'Corner room facing the trees',
      steps: ['Through the glass doors', 'Second door on the left'],
      step_free: true,
      elevator: 'By the main lobby',
      checked: '2026-11-20',
      source: 'student-tip',
    })!;
    expect(g.access).toBe('outside');
    expect(g.doorLabel).toBe('Courtyard door');
    expect(g.steps).toHaveLength(2);
    expect(g.stepFree).toBe(true);
    expect(g.source).toBe('student-tip');
  });

  it('come through resolve for the room they name', () => {
    const campus = new Campus([new Building({ id: 'b', name: 'Test Hall', aliases: ['Test Hall'], knownRooms: ['101'] })], {
      'b:101': { access: 'library', note: 'Past the help desk', checked: '2026-11-20' },
    });
    expect(campus.resolve('Test Hall 101').guide?.note).toBe('Past the help desk');
    expect(campus.resolve('Test Hall 102').guide).toBeNull();
  });
});

it('distances and directions between points', () => {
  const a = new GeoPoint(37.0, -122.06);
  const b = new GeoPoint(37.0002, -122.06);
  expect(Math.abs(a.metresTo(b) - 22.2)).toBeLessThanOrEqual(0.5);
  expect(a.compassTo(b)).toBe('north');
  expect(b.compassTo(a)).toBe('south');
});

it('every official classroom name resolves to its building and room', () => {
  const rooms = (
    JSON.parse(readFileSync(join(repoRoot, 'data/classrooms.json'), 'utf8')) as {
      rooms: { ais_display_name: string; facility_id: string }[];
    }
  ).rooms;
  expect(rooms.length).toBeGreaterThan(80);
  for (const room of rooms) {
    const r = testCampus.resolve(room.ais_display_name);
    expect([room.ais_display_name, r.kind, r.room, r.roomKnown]).toEqual([
      room.ais_display_name,
      'building',
      room.facility_id.split(' ').at(-1)!.toUpperCase(),
      true,
    ]);
    expect(testCampus.buildings.get(r.buildingId!)!.centroid).not.toBeNull();
  }
});

it('the bundled data loads the same campus', () => {
  const { bundledCampus, bundledHousing, bundledTerms } = jest.requireActual<typeof import('./campus-data')>('./campus-data');
  expect([...bundledCampus().buildings.keys()]).toEqual([...testCampus.buildings.keys()]);
  expect(bundledHousing().all.length).toBeGreaterThan(150);
  expect(bundledTerms().length).toBeGreaterThan(0);
});
