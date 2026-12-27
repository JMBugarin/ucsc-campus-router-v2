import { participantCode } from '@/features/activity/activity';
import { ReminderSync } from '@/features/reminders/reminder-sync';
import { planReminders } from '@/features/reminders/reminder-planner';
import { parseIcs } from '@/features/schedule/import/ics';
import { importResultFromJson, locationInfoFromJson, Meeting, type LocationInfo } from '@/features/schedule/meeting';
import { needsReview, reasonsOf } from '@/features/schedule/ocr/parsed-row';
import { RecognizedText } from '@/features/schedule/ocr/recognized-text';
import { parseSchedule } from '@/features/schedule/ocr/schedule-parser';
import { ClassDraft } from '@/features/schedule/review/class-draft';
import { placeFromJson } from '@/features/search/place';
import { DayPlan, daySummary, noClassesOnOtherDayText, planDay, type NoClassesReason } from '@/features/today/day-plan';
import { Building, Campus, normalize, type RoomGuide } from '@/lib/campus/campus';
import { campusFromJson, floorsFromJson } from '@/lib/campus/campus-data';
import { HousingIndex, housingFromJson } from '@/lib/campus/housing';
import { termsFromJson } from '@/lib/campus/terms';
import { ArgumentError, FormatException, IntegerDivisionByZeroException, StateError, UnsupportedError } from '@/lib/dart/errors';
import { asMap } from '@/lib/dart/json';
import type { GeoPoint } from '@/lib/campus/geo';
import { MapPrefs } from '@/lib/storage/prefs';
import { utcDay } from '@/lib/time/pacific';
import { utcMs } from '@/lib/time/tz-date-time';

import { FakeReminderScheduler } from './fakes';
import { fixture, meeting, testCampus as campus, testHousing as housing } from './helpers';
import { OcrPage } from './ocr-pages';

/**
 * Edge inputs run through the Flutter app's own code, and this app's answer for each: the same value, or an error of
 * the same Dart type. The recorder is `scripts/dart-parity/app_parity_test.dart` at the tag `baseline/flutter-app`.
 */
type Case<I = string> = { input: I; out: unknown };
const recorded = fixture<Record<string, unknown>>('dart-app-parity');
const cases = <I = string>(key: string) => recorded[key] as Case<I>[];

/** The Dart type of [e], or what it is when it is an engine failure that Dart code would not have thrown. */
function errorName(e: unknown): string {
  if (e instanceof IntegerDivisionByZeroException) return 'IntegerDivisionByZeroException';
  if (e instanceof FormatException) return 'FormatException';
  if (e instanceof UnsupportedError) return 'UnsupportedError';
  if (e instanceof ArgumentError) return 'ArgumentError';
  if (e instanceof StateError) return 'StateError';
  if (e instanceof TypeError) return /is not a subtype of type|Null check operator/.test(e.message) ? 'TypeError' : `engine: ${e.message}`;
  if (e instanceof RangeError) return /Invalid array length|call stack|Invalid time value/.test(e.message) ? `engine: ${e.message}` : 'RangeError';
  return `unknown: ${String(e)}`;
}

/** [run]'s result as JSON would carry it, or `{throws: <Dart error type>}`. */
function outcome(run: () => unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(run() ?? null));
  } catch (e) {
    return { throws: errorName(e) };
  }
}

const json = (text: string) => asMap(JSON.parse(text), 'test');
const point = (p: GeoPoint | null) => (p === null ? null : [p.lat, p.lon]);
const info = (l: LocationInfo) => ({ kind: l.kind, building_name: l.buildingName, room_known: l.roomKnown });

function expectSame<I>(key: string, run: (input: I) => unknown) {
  const all = cases<I>(key);
  expect(all.length).toBeGreaterThan(0);
  for (const c of all) expect([c.input, outcome(() => run(c.input))]).toEqual([c.input, c.out]);
}

describe('the Flutter app and the port give the same answer', () => {
  it('reading saved classes', () => expectSame('meetings', (t: string) => Meeting.fromJson(json(t)).toJson()));

  it('reading saved locations', () => expectSame('locationInfos', (t: string) => info(locationInfoFromJson(json(t)))));

  it('reading saved import results', () =>
    expectSame('importResults', (t: string) => {
      const r = importResultFromJson(json(t));
      return { meetings: r.meetings.map((m) => m.toJson()), notes: r.notes, locations: r.locations.map(info) };
    }));

  it('reading buildings', () =>
    expectSame('buildings', (t: string) => {
      const b = Building.fromJson(json(t));
      return {
        id: b.id,
        name: b.name,
        osmName: b.osmName,
        aliases: b.aliases,
        exactNames: Object.fromEntries(b.exactNames),
        knownRooms: b.knownRooms,
        roomPoints: Object.fromEntries([...b.roomPoints].map(([k, p]) => [k, [p.lat, p.lon, p.level]])),
        centroid: point(b.centroid),
        entrances: b.entrances.map((e) => [e.point.lat, e.point.lon, e.kind]),
      };
    }));

  it('reading floors', () =>
    expectSame('floors', (t: string) =>
      Object.fromEntries([...floorsFromJson(t)].map(([k, f]) => [k, [f.label, f.where, f.sourceName, f.sourceUrl]])),
    ));

  it('reading saved places', () =>
    expectSame('places', (t: string) => {
      const p = placeFromJson(json(t));
      return [p.buildingId, p.buildingName, p.label, p.query, p.room, p.roomKnown, p.floor, point(p.point)];
    }));

  it('reading housing', () =>
    expectSame('housing', (t: string) =>
      housingFromJson(t).map((h) => [h.id, h.name, h.area, h.point.lat, h.point.lon, h.short, h.knownAs, h.aliases]),
    ));

  it('reading terms', () =>
    expectSame('terms', (t: string) => termsFromJson(json(t)).map((term) => [term.name, term.start, term.end, term.holidays])));

  describe('reading screenshots', () => {
    type Ocr = { name: string; reading: unknown; rows: unknown[]; notes: string[] };
    const pages: Record<string, [string, string]> = {
      'dotted capital I in a day name': ['FRİDAY', 'BE 152'],
      'dotted capital I in online': ['MWF', 'ONLİNE'],
      'dotless i in a day name': ['Frıday', 'BE 152'],
      'final sigma and sharp s': ['MWF', 'Σtraße 1'],
      'plain capitals': ['FRIDAY', 'ONLINE'],
      'Greek capital Mu for M': ['ΜWF', 'BE 152'],
    };
    const all = recorded.ocr as Ocr[];

    it('covers every recorded page', () => expect(all.map((o) => o.name).sort()).toEqual(Object.keys(pages).sort()));

    it.each(all.map((o) => [o.name, o] as const))('%s', (_, o) => {
      const [days, room] = pages[o.name]!;
      const page = new OcrPage().cells(100, { 40: 'ART 20', 250: days, 520: '1:20 PM - 2:25 PM', 900: room }).build();
      expect(JSON.parse(JSON.stringify(page.toJson()))).toEqual(o.reading);
      const parsed = parseSchedule(RecognizedText.fromJson(o.reading));
      const rows = parsed.rows.map((r) => ({
        course: r.course,
        component: r.component,
        days: r.days,
        start: r.start,
        end: r.end,
        location: r.location,
        confidence: r.confidence,
        reasons: reasonsOf(r),
        needsReview: needsReview(r),
      }));
      expect({ rows, notes: parsed.notes }).toEqual({ rows: o.rows, notes: o.notes });
    });
  });

  it('resolving locations', () =>
    expectSame('resolves', (t: string) => {
      const r = campus.resolve(t);
      return [r.kind, r.buildingId, r.room];
    }));

  it('normalizing names', () => expectSame('normals', normalize));

  it('reading calendar files', () =>
    expectSame('calendars', (t: string) => {
      const r = parseIcs(t);
      return { meetings: r.meetings.map((m) => m.toJson()), notes: r.notes };
    }));

  it('planning the day and reminders at millisecond boundaries', () => {
    type Boundary = { now: number; summary: string; reminders: [string, number][] };
    const mondayClass = meeting({ days: [0], start: '09:00', end: '10:00' });
    const all = recorded.boundaries as Boundary[];
    expect(all.length).toBeGreaterThan(0);
    for (const b of all) {
      const holidays = new Set<string>();
      const summary = daySummary(planDay({ meetings: [mondayClass], now: b.now, holidays }), b.now);
      const reminders = planReminders({ meetings: [mondayClass], now: b.now, holidays, leadMinutes: 10 }).map((r) => [
        r.key,
        r.inSeconds,
      ]);
      // Flutter named a class a week away by its weekday alone, and a reminder's key did not say which class it is for.
      const wanted = {
        now: b.now,
        summary: b.summary.replace('Next: Mon 9:00 AM', 'Next: Mon, Oct 19 at 9:00 AM'),
        reminders: b.reminders.map(([key, seconds]) => [`${key}|XYZ 10 Lecture|Kresge Acad 3201`, seconds]),
      };
      expect({ now: b.now, summary, reminders }).toEqual(wanted);
    }
  });

  it('describing days without classes, for any stored reason', () => {
    type DayText = { reason: string | null; otherDay: string; today: string };
    const all = recorded.dayTexts as DayText[];
    expect(all.length).toBeGreaterThan(0);
    for (const d of all) {
      const plan = new DayPlan({
        day: utcDay(2026, 10, 12),
        isToday: true,
        state: 'noClasses',
        classes: [],
        reason: d.reason as NoClassesReason | null,
      });
      expect({
        reason: d.reason,
        otherDay: noClassesOnOtherDayText(d.reason),
        today: daySummary(plan, utcMs(2026, 10, 12, 19)),
      }).toEqual(d);
    }
  });

  it('making participant codes', () => expectSame('participantCodes', (install: string) => participantCode({ install })));

  it('labelling draft days', () => expectSame('draftDays', (days: number[]) => new ClassDraft({ id: 0, days }).daysLabel));

  it('limiting search results', () => {
    const runs: Record<string, () => unknown> = {
      'campus kresge 2': () => campus.search('kresge', 2).map((h) => h.label),
      'campus kresge 0': () => campus.search('kresge', 0).map((h) => h.label),
      'campus kresge -1': () => campus.search('kresge', -1).map((h) => h.label),
      'campus empty query -1': () => campus.search('', -1).map((h) => h.label),
      'empty campus x -1': () => new Campus([]).search('x', -1).map((h) => h.label),
      'housing c9 apt 2 1': () => housing.search('c9 apt 2', 1).map(([h]) => h.id),
      'housing c9 apt 2 -1': () => housing.search('c9 apt 2', -1).map(([h]) => h.id),
      'housing empty query -1': () => housing.search(' ', -1).map(([h]) => h.id),
      'empty housing x -1': () => new HousingIndex([]).search('x', -1).map(([h]) => h.id),
    };
    expect(cases('searchLimits').map((c) => c.input).sort()).toEqual(Object.keys(runs).sort());
    expectSame('searchLimits', (what: string) => runs[what]!());
  });

  it('loading stored reminder times', () =>
    expectSame('reminderLoads', (stored: string) => {
      const sync = new ReminderSync(new FakeReminderScheduler(), new MapPrefs({ reminders_v1: stored }));
      return [sync.hasAny, sync.firedKeys(10)];
    }));

  const noEnd = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:ABC 5 Lecture\r\nLOCATION:Cowell Acad 113\r\n';
  const weekly = `${noEnd}DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

  it('ending a repeating class with the term, for any term end', () =>
    expectSame('termEnds', (end: string) => {
      const r = parseIcs(weekly, { name: 'Fall', start: '2026-09-01', end, holidays: [] });
      return { meetings: r.meetings.map((m) => m.toJson()), notes: r.notes };
    }));

  const guide = (g: RoomGuide | null) =>
    g === null ? null : [g.checked, g.source, g.url, g.cite, g.access, g.doorLabel, g.wing, g.note, g.steps, g.stepFree, g.elevator];

  it('reading the campus files and their room overrides', () =>
    expectSame('campusFiles', (t: string) => {
      const f = json(t);
      const c = campusFromJson({ buildings: f.buildings as string, rooms: f.rooms as string | null });
      return {
        resolve: outcome(() => {
          const r = c.resolve('X 1');
          return [r.kind, r.buildingId, r.room, r.floor, r.note, r.entrances.map((e) => [e.point.lat, e.point.lon, e.kind]), guide(r.guide)];
        }),
        roomFloor: outcome(() => c.roomFloor('x', '1')?.label ?? null),
      };
    }));

  it('scheduling a reminder far ahead', async () => {
    const all = cases('reminderApplies');
    expect(all.length).toBeGreaterThan(0);
    for (const c of all) {
      const scheduler = new FakeReminderScheduler();
      const prefs = new MapPrefs({});
      let applied: unknown = null;
      try {
        await new ReminderSync(scheduler, prefs).apply(
          [{ stage: 'soon', key: 'k|class', inSeconds: Number(c.input), title: 't', body: 'b' }],
          0,
        );
      } catch (e) {
        applied = { throws: errorName(e) };
      }
      const calls = [...scheduler.scheduled].map(([key, at]) => ['schedule', key, at]);
      // Flutter saved nothing when a plan failed; here what was set until then is saved.
      const wanted = { ...(c.out as Record<string, unknown>), stored: (c.out as { stored: string | null }).stored ?? '{}' };
      expect([c.input, { applied, calls, stored: prefs.getString('reminders_v1') }]).toEqual([c.input, wanted]);
    }
  });
});
