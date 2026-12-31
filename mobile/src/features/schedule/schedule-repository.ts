import type { Campus } from '@/lib/campus/campus';
import { termFor, type Dates, type Term } from '@/lib/campus/terms';
import { asList, asMap, jsonDecode } from '@/lib/dart/json';
import type { Prefs } from '@/lib/storage/prefs';
import { isoDate, pacificTime } from '@/lib/time/pacific';

import { cleanSchedule } from './import/clean';
import { parseIcs } from './import/ics';
import { parsePasted } from './import/paste';
import { Meeting, type ImportResult } from './meeting';

/**
 * Where the student's classes are stored (on the phone) and how pasted text, calendar files and hand-typed classes
 * are read and checked (also on the phone).
 */
export interface ScheduleRepository {
  load(): Promise<Meeting[]>;
  save(meetings: readonly Meeting[]): Promise<void>;
  /** Reads a schedule pasted from MyUCSC, or calendar text if that is what was pasted. Throws `ScheduleError`. */
  importText(text: string, term?: Dates): Promise<ImportResult>;
  /** Reads the text of an `.ics` calendar file. [term] is for events without an end. */
  importCalendar(text: string, term?: Dates): Promise<ImportResult>;
  /** Validates these meetings and says what each location is. */
  clean(meetings: readonly Meeting[]): Promise<ImportResult>;
}

const scheduleKey = 'schedule_v1';

export class LocalScheduleRepository implements ScheduleRepository {
  constructor(
    private readonly prefs: Prefs,
    private readonly campus: () => Promise<Campus>,
    private readonly terms: () => Promise<readonly Term[]>,
    private readonly now: () => number,
  ) {}

  async load(): Promise<Meeting[]> {
    const stored = this.prefs.getString(scheduleKey);
    if (stored === null) return [];
    try {
      return asList(jsonDecode(stored), scheduleKey).map((m) => Meeting.fromJson(asMap(m, scheduleKey)));
    } catch {
      return []; // an unreadable saved schedule is dropped rather than crashing the app
    }
  }

  save(meetings: readonly Meeting[]): Promise<void> {
    return this.prefs.setString(scheduleKey, JSON.stringify(meetings.map((m) => m.toJson())));
  }

  async importText(text: string, term?: Dates): Promise<ImportResult> {
    if (/BEGIN:VCALENDAR/i.test(text)) return this.importCalendar(text, term);
    const campus = await this.campus();
    const read = parsePasted(text, campus);
    return result(campus, read.meetings, read.notes);
  }

  async importCalendar(text: string, term?: Dates): Promise<ImportResult> {
    const campus = await this.campus();
    const terms = await this.terms();
    const chosen = term ?? termFor(terms, isoDate(pacificTime(this.now())));
    // An event that starts after the chosen term belongs to a later one.
    const read = parseIcs(text, (start) => (chosen === null || start <= chosen.end ? chosen : (terms.find((t) => start <= t.end) ?? null)));
    return result(campus, read.meetings, read.notes);
  }

  async clean(meetings: readonly Meeting[]): Promise<ImportResult> {
    return result(await this.campus(), cleanSchedule(meetings), []);
  }
}

function result(campus: Campus, meetings: readonly Meeting[], notes: readonly string[]): ImportResult {
  return {
    meetings,
    notes,
    locations: meetings.map((m) => {
      const r = campus.resolve(m.location);
      return {
        kind: r.kind,
        buildingName: r.buildingId === null ? null : campus.buildings.get(r.buildingId)!.name,
        roomKnown: r.roomKnown,
      };
    }),
  };
}
