import { Building, Campus, RoomPoint } from '@/lib/campus/campus';
import { GeoPoint } from '@/lib/campus/geo';
import { testCampus } from '@/test/helpers';

import { transitDirectionsUri, walkingDirectionsUri, walkTarget, WalkTarget } from './directions';

const query = (uri: string) => Object.fromEntries(new URL(uri).searchParams);

describe('the door to walk to', () => {
  it('a room uses the door nearest the room, not the main entrance', () => {
    for (const place of ['Thimann Lab 101', 'J Baskin Engr 372']) {
      const r = testCampus.resolve(place);
      const room = r.roomPoint!.point;
      const target = walkTarget(testCampus, place)!;
      const closest = Math.min(...r.entrances.map((e) => e.point.metresTo(room)));
      expect([place, target.point.metresTo(room)]).toEqual([place, closest]);
      expect(target.point.metresTo(room)).toBeLessThan(10);
    }
    expect(walkTarget(testCampus, 'Kresge Acad 3201')!.label).toBe('Kresge College Academic Building 3201');
  });

  it('a building with no room uses its main entrance', () => {
    const r = testCampus.resolve('Baskin Engineering');
    const main = r.entrances.find((e) => e.kind === 'main')!;
    expect(walkTarget(testCampus, 'Baskin Engineering')!.point).toEqual(main.point);
  });

  it('a building with no room still has a place', () => {
    const target = walkTarget(testCampus, 'Baskin Engineering');
    expect(target).not.toBeNull();
    expect(target!.label).toBe('Jack Baskin Engineering');
  });

  it('online, to-be-announced and unknown places have none', () => {
    for (const place of ['Online', 'TBA', '', 'Mystery Hall 9']) expect([place, walkTarget(testCampus, place)]).toEqual([place, null]);
  });

  it('a door pinned for a room beats the main entrance', () => {
    const campus = new Campus(
      [
        new Building({
          id: 'b',
          name: 'Test Hall',
          aliases: ['Test Hall'],
          knownRooms: ['101'],
          entrances: [
            { point: new GeoPoint(1, 1), kind: 'main' },
            { point: new GeoPoint(2, 2), kind: 'osm' },
          ],
        }),
      ],
      { 'b:101': { entrance: { lat: 3.0, lon: 3.0 } } },
    );
    expect(walkTarget(campus, 'Test Hall 101')!.point).toEqual(new GeoPoint(3, 3));
    expect(walkTarget(campus, 'Test Hall 102')!.point).toEqual(new GeoPoint(1, 1));
  });

  it('with a room position the nearest door beats the main entrance', () => {
    const campus = new Campus([
      new Building({
        id: 'b',
        name: 'Test Hall',
        aliases: ['Test Hall'],
        roomPoints: new Map([['7', new RoomPoint(37.0001, -122.0601, 'L1')]]),
        entrances: [
          { point: new GeoPoint(37.001, -122.061), kind: 'main' },
          { point: new GeoPoint(37.0002, -122.0601), kind: 'door' },
          { point: new GeoPoint(37.0001, -122.0601), kind: 'approach' },
        ],
      }),
    ]);
    expect(walkTarget(campus, 'Test Hall 7')!.point).toEqual(new GeoPoint(37.0002, -122.0601));
    expect(walkTarget(campus, 'Test Hall')!.point).toEqual(new GeoPoint(37.001, -122.061));
  });

  it('with no door the room, then the middle of the building, is used', () => {
    const campus = new Campus([
      new Building({
        id: 'b',
        name: 'Test Hall',
        aliases: ['Test Hall'],
        roomPoints: new Map([['7', new RoomPoint(5, 5, 'L1')]]),
        centroid: new GeoPoint(9, 9),
      }),
    ]);
    expect(walkTarget(campus, 'Test Hall 7')!.point).toEqual(new GeoPoint(5, 5));
    expect(walkTarget(campus, 'Test Hall 8')!.point).toEqual(new GeoPoint(9, 9));
  });

  it('a building with no position at all has no target', () => {
    const campus = new Campus([new Building({ id: 'b', name: 'Test Hall', aliases: ['Test Hall'] })]);
    expect(walkTarget(campus, 'Test Hall 7')).toBeNull();
  });

  it('every classroom the university lists can be walked to', () => {
    for (const b of testCampus.buildings.values()) {
      for (const room of b.knownRooms) {
        expect([`${b.name} ${room}`, walkTarget(testCampus, `${b.name} ${room}`) !== null]).toEqual([`${b.name} ${room}`, true]);
      }
    }
  });
});

describe('the link', () => {
  const target: WalkTarget = { label: 'Test Hall 7', point: new GeoPoint(36.9998, -122.0628) };

  it('Apple Maps asks for walking directions to the point', () => {
    expect(walkingDirectionsUri(target, false)).toBe('https://maps.apple.com/?daddr=36.9998%2C-122.0628&dirflg=w');
  });

  it('Google Maps asks for walking directions to the point', () => {
    const uri = walkingDirectionsUri(target, true);
    expect(new URL(uri).host).toBe('www.google.com');
    expect(query(uri)).toEqual({ api: '1', destination: '36.9998,-122.0628', travelmode: 'walking' });
  });

  it('Apple Maps asks for transit directions for the bus', () => {
    expect(transitDirectionsUri(target, false)).toBe('https://maps.apple.com/?daddr=36.9998%2C-122.0628&dirflg=r');
  });

  it('Google Maps asks for transit directions for the bus', () => {
    const uri = transitDirectionsUri(target, true);
    expect(new URL(uri).host).toBe('www.google.com');
    expect(query(uri)).toEqual({ api: '1', destination: '36.9998,-122.0628', travelmode: 'transit' });
  });

  it('the link never carries where the phone is', () => {
    for (const uri of [walkingDirectionsUri(target, false), transitDirectionsUri(target, false)]) {
      expect(Object.keys(query(uri)).sort()).toEqual(['daddr', 'dirflg']);
    }
  });
});
