import { bundledCalendar } from '@/lib/campus/academic-calendar';
import { holidaysOf, termFor } from '@/lib/campus/terms';
import { cleanMeetingJson, ScheduleError } from '@/features/schedule/import/clean';
import { parseIcs } from '@/features/schedule/import/ics';
import { parsePasted } from '@/features/schedule/import/paste';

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

  it('cleaning matches', () => {
    for (const c of cases<Record<string, unknown>, { error?: string; meeting?: unknown }>('clean')) {
      const label = JSON.stringify(c.input);
      if (c.out.error !== undefined) {
        expect([label, errorOf(() => cleanMeetingJson(c.input))]).toEqual([label, c.out.error]);
      } else {
        expect([label, cleanMeetingJson(c.input).toJson()]).toEqual([label, c.out.meeting]);
      }
    }
  });

  it('pasted schedules match', () => {
    for (const c of cases<string, { meetings: unknown[]; notes: string[] }>('paste')) {
      const got = parsePasted(c.input, campus);
      expect([c.input, got.meetings.map((m) => m.toJson())]).toEqual([c.input, c.out.meetings]);
      expect([c.input, got.notes]).toEqual([c.input, c.out.notes]);
    }
  });

  it('calendar files match, with and without a term', () => {
    type Want = { error?: string; meetings?: { course: string; component: string }[]; notes?: string[] };
    for (const c of golden.ics as { input: string; with_term: Want; no_term: Want }[]) {
      for (const withTerm of [true, false]) {
        const want = withTerm ? c.with_term : c.no_term;
        const label = `${withTerm ? 'term' : 'no term'}: ${c.input.substring(0, 80)}`;
        const term = withTerm ? terms[0]! : null;
        if (want.error !== undefined) {
          expect([label, errorOf(() => parseIcs(c.input, term))]).toEqual([label, want.error]);
          continue;
        }
        const got = parseIcs(c.input, term);
        const expected = want.meetings?.map((m) => ['Midterm', 'Open ended', 'Alarm'].includes(m.course) ? { ...m, component: 'Event' } : m);
        expect([label, got.meetings.map((m) => m.toJson())]).toEqual([label, expected]);
        expect([label, got.notes]).toEqual([label, want.notes]);
      }
    }
  });

  it('terms pick the right term and holidays', () => {
    const t = (golden.term as { terms: { name: string }[] }).terms;
    expect(terms.map((x) => x.name)).toEqual(t.map((x) => x.name));
    expect(termFor(terms, '2026-10-01')!.name).toBe('Fall 2026');
    expect(termFor(terms, '2026-12-20')!.name).toBe('Winter 2027');
    expect(termFor(terms, '2030-01-01')!.name).toBe('Spring 2027');
    expect(holidaysOf(terms, bundledCalendar()).has('2026-11-26')).toBe(true);
  });

  it('a pasted row with an impossible time is named, not dropped silently', () => {
    const got = parsePasted(
      'XYZ 10 - Sample Status Units Grading Grade Deadlines Enrolled 5.00 Graded ' +
        '10008 03 Seminar Th 25:00AM - 8:00AM TBA Staff 09/24/2026 - 12/04/2026',
      campus,
    );
    expect(got.meetings).toEqual([]);
    expect(got.notes).toHaveLength(1);
    expect(got.notes[0]!.startsWith("Couldn't read XYZ 10 Seminar")).toBe(true);
  });
});

function errorOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (e) {
    if (e instanceof ScheduleError) return e.message;
    throw e;
  }
}
