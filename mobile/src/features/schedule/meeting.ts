import { asBoolOrNull, asListOrNull, asMap, asNum, asStringOrNull, stringList, type JsonMap } from '@/lib/dart/json';
import { dartToInt } from '@/lib/dart/num';
import { dayCodes, clockFromHhmm } from '@/lib/format';
import { compareStr, dartSort } from '@/lib/dart/sort';

/** The `component` of an event that is not a class. */
export const eventType = 'Event';

export type MeetingJson = {
  course: string;
  title: string;
  section: string;
  component: string;
  class_nbr: string;
  days: number[];
  start: string;
  end: string;
  location: string;
  start_date: string;
  end_date: string;
  skip_dates?: string[];
  no_final?: true;
};

type MeetingFields = {
  course: string;
  title?: string;
  section?: string;
  component?: string;
  classNbr?: string;
  days: readonly number[];
  start: string;
  end: string;
  location?: string;
  startDate: string;
  endDate: string;
  skipDates?: readonly string[];
  noFinal?: boolean;
};

/**
 * One weekly class meeting (or a one-off event). `days` are weekday numbers with 0 = Monday. A meeting with no days
 * is a one-off event on [startDate]. Times are 24-hour `HH:MM`, dates are `YYYY-MM-DD`, all Pacific time.
 */
export class Meeting {
  /** At most this many skipped dates are kept for one class. */
  static readonly maxSkipDates = 60;

  readonly course: string;
  readonly title: string;
  readonly section: string;
  readonly component: string;
  readonly classNbr: string;
  readonly days: readonly number[];
  readonly start: string;
  readonly end: string;
  readonly location: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly skipDates: readonly string[];
  /** The student said that this class has no final exam. */
  readonly noFinal: boolean;

  constructor(f: MeetingFields) {
    this.course = f.course;
    this.title = f.title ?? '';
    this.section = f.section ?? '';
    this.component = f.component ?? '';
    this.classNbr = f.classNbr ?? '';
    this.days = f.days;
    this.start = f.start;
    this.end = f.end;
    this.location = f.location ?? '';
    this.startDate = f.startDate;
    this.endDate = f.endDate;
    this.skipDates = f.skipDates ?? [];
    this.noFinal = f.noFinal ?? false;
  }

  /** Throws a TypeError for a value of the wrong type, as the Dart casts do. */
  static fromJson(json: JsonMap): Meeting {
    const text = (key: string) => asStringOrNull(json[key], key) ?? '';
    return new Meeting({
      course: text('course'),
      title: text('title'),
      section: text('section'),
      component: text('component'),
      classNbr: text('class_nbr'),
      days: (asListOrNull(json.days, 'days') ?? []).map((d) => dartToInt(asNum(d, 'days'))),
      start: text('start'),
      end: text('end'),
      location: text('location'),
      startDate: text('start_date'),
      endDate: text('end_date'),
      skipDates: stringList(json.skip_dates, 'skip_dates'),
      noFinal: asBoolOrNull(json.no_final, 'no_final') ?? false,
    });
  }

  toJson(): MeetingJson {
    return {
      course: this.course,
      title: this.title,
      section: this.section,
      component: this.component,
      class_nbr: this.classNbr,
      days: [...this.days],
      start: this.start,
      end: this.end,
      location: this.location,
      start_date: this.startDate,
      end_date: this.endDate,
      ...(this.skipDates.length > 0 ? { skip_dates: [...this.skipDates] } : {}),
      ...(this.noFinal ? { no_final: true } : {}),
    };
  }

  copyWith(f: Partial<MeetingFields>): Meeting {
    return new Meeting({ ...this.fields(), ...f });
  }

  private fields(): MeetingFields {
    return {
      course: this.course,
      title: this.title,
      section: this.section,
      component: this.component,
      classNbr: this.classNbr,
      days: this.days,
      start: this.start,
      end: this.end,
      location: this.location,
      startDate: this.startDate,
      endDate: this.endDate,
      skipDates: this.skipDates,
      noFinal: this.noFinal,
    };
  }

  /** A meeting or an appointment of the student's own, not a class. */
  get isEvent(): boolean {
    return this.component === eventType;
  }

  /** `XYZ 10 Lecture`, or the name of an event. */
  get label(): string {
    return (this.isEvent ? [this.course] : [this.course, this.component]).filter((s) => s !== '').join(' ');
  }

  /** `MoWeFr`, or the date for a one-off event. */
  get whenLabel(): string {
    return this.days.length === 0
      ? this.startDate
      : this.days
          .map((d) => {
            const code = dayCodes[d];
            if (code === undefined) throw new RangeError(`Invalid value: Not in inclusive range 0..6: ${d}`);
            return code;
          })
          .join('');
  }

  /** `2:40 PM–3:45 PM`. */
  get timeLabel(): string {
    return `${clockFromHhmm(this.start)}–${clockFromHhmm(this.end)}`;
  }

  /** True if [other] is the same class (so importing the same schedule twice adds nothing). */
  sameClassAs(other: Meeting): boolean {
    return (
      this.course === other.course &&
      this.component === other.component &&
      this.section === other.section &&
      this.days.length === other.days.length &&
      this.days.every((d, i) => d === other.days[i]) &&
      this.start === other.start &&
      this.end === other.end &&
      this.location === other.location &&
      this.startDate === other.startDate
    );
  }

  /**
   * This class again, not meeting on [iso] either. Dates before [today] no longer matter and are dropped. Null when
   * there is no room left for another skipped date.
   */
  skipping(iso: string, today: string): Meeting | null {
    const dates = dartSort([...new Set([...this.skipDates.filter((d) => compareStr(d, today) >= 0), iso])], compareStr);
    return dates.length > Meeting.maxSkipDates ? null : this.copyWith({ skipDates: dates });
  }

  /** This class again, meeting on [iso] after all. */
  meetingOn(iso: string): Meeting {
    return this.copyWith({ skipDates: this.skipDates.filter((d) => d !== iso) });
  }

  /** True if it does not meet on [iso] because the student skipped that day. */
  skips(iso: string): boolean {
    return this.skipDates.includes(iso);
  }
}

/** What the campus data made of a meeting's location text. */
export type LocationInfo = {
  /** `building`, `online`, `tba` or `unknown`. */
  readonly kind: string;
  readonly buildingName: string | null;
  readonly roomKnown: boolean | null;
};

export function locationInfoFromJson(json: JsonMap): LocationInfo {
  return {
    kind: asStringOrNull(json.kind, 'kind') ?? 'unknown',
    buildingName: asStringOrNull(json.building_name, 'building_name'),
    roomKnown: asBoolOrNull(json.room_known, 'room_known'),
  };
}

export const isUnknownLocation = (l: LocationInfo) => l.kind === 'unknown';

/** The result of reading a schedule from text or a calendar file. */
export type ImportResult = {
  readonly meetings: readonly Meeting[];
  readonly notes: readonly string[];
  readonly locations: readonly LocationInfo[];
};

export function importResultFromJson(json: JsonMap): ImportResult {
  return {
    meetings: (asListOrNull(json.meetings, 'meetings') ?? []).map((m) => Meeting.fromJson(asMap(m, 'meetings'))),
    notes: stringList(json.notes, 'notes'),
    locations: (asListOrNull(json.locations, 'locations') ?? []).map((l) => locationInfoFromJson(asMap(l, 'locations'))),
  };
}
