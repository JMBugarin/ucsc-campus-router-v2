import { holidaysOf, termFor } from '@/lib/campus/terms';

import { fixture, testCampus as campus, testTerms as terms } from './helpers';

/** The campus, schedule and calendar code against outputs recorded from the Python code the Dart code replaced. */
type Case<I = unknown, O = unknown> = { input: I; out: O };
type Point = { lat: number; lon: number } | null;
const golden = fixture<Record<string, unknown>>('golden_port');
const cases = <I, O>(key: string) => golden[key] as Case<I, O>[];

describe('port parity', () => {
  it('room resolution matches', () => {
    type Want = {
      kind: string;
      building_id: string | null;
      room: string | null;
      room_known: boolean | null;
      floor: string | null;
      entrances: number;
      room_point: Point;
    };
    for (const c of cases<string, Want>('resolve')) {
      const r = campus.resolve(c.input);
      const want = c.out;
      expect([c.input, r.kind, r.buildingId, r.room, r.roomKnown, r.floor, r.entrances.length]).toEqual([
        c.input,
        want.kind,
        want.building_id,
        want.room,
        want.room_known,
        want.floor,
        want.entrances,
      ]);
      expect([c.input, r.roomPoint?.lat ?? null, r.roomPoint?.lon ?? null]).toEqual([
        c.input,
        want.room_point?.lat ?? null,
        want.room_point?.lon ?? null,
      ]);
    }
  });

  it('search matches', () => {
    type Want = {
      label: string;
      building_id: string;
      room: string | null;
      room_known: boolean | null;
      floor: string | null;
      query: string;
      point: Point;
    };
    for (const c of cases<string, Want[]>('search')) {
      const hits = campus.search(c.input, 6);
      expect([c.input, hits.map((h) => h.label)]).toEqual([c.input, c.out.map((w) => w.label)]);
      c.out.forEach((w, i) => {
        const h = hits[i]!;
        expect([c.input, h.buildingId, h.room, h.roomKnown, h.floor, h.query, h.point?.lat ?? null, h.point?.lon ?? null]).toEqual([
          c.input,
          w.building_id,
          w.room,
          w.room_known,
          w.floor,
          w.query,
          w.point?.lat ?? null,
          w.point?.lon ?? null,
        ]);
      });
    }
  });

  it('location splitting matches', () => {
    for (const c of cases<string, [string, string]>('split')) {
      expect([c.input, campus.splitLocation(c.input)]).toEqual([c.input, c.out]);
    }
  });

  it('terms pick the right term and holidays', () => {
    const t = (golden.term as { terms: { name: string }[] }).terms;
    expect(terms.map((x) => x.name)).toEqual(t.map((x) => x.name));
    expect(termFor(terms, '2026-10-01')!.name).toBe('Fall 2026');
    expect(termFor(terms, '2026-12-20')!.name).toBe('Winter 2027');
    expect(termFor(terms, '2030-01-01')!.name).toBe('Spring 2027');
    expect(holidaysOf(terms).has('2026-11-26')).toBe(true);
  });
});
