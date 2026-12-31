import { dartIndex } from '@/lib/dart/list';
import { dartTrim } from '@/lib/dart/num';
import { sortNums } from '@/lib/dart/sort';
import { clockFromHhmm, dayCodes } from '@/lib/format';

import { eventType, Meeting } from '../meeting';
import { needsReview, reasonsOf, type ParsedRow } from '../ocr/parsed-row';

const tidy = (text: string) =>
  text
    .split(/\s+/)
    .filter((w) => w !== '')
    .join(' ');

type DraftFields = {
  readonly id: number;
  readonly course?: string;
  readonly title?: string;
  readonly section?: string;
  readonly component?: string;
  readonly classNbr?: string;
  readonly days?: readonly number[];
  readonly start?: string | null;
  readonly end?: string | null;
  readonly location?: string;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly once?: boolean;
  readonly skipDates?: readonly string[];
  readonly noFinal?: boolean;
  readonly reasons?: readonly string[];
  readonly edited?: boolean;
};

type DraftChanges = Partial<Omit<DraftFields, 'id' | 'section' | 'classNbr' | 'reasons'>>;

/** The part of the form that a problem is about. */
export type FormField = 'course' | 'component' | 'title' | 'days' | 'times' | 'location' | 'dates' | 'skipDates';
export type Issue = { readonly field: FormField; readonly text: string };

const tooLong = 'Something here is too long to save. Shorten it.';

/** A class while the student adds, changes or checks it. Nothing here is saved until they say so. */
export class ClassDraft {
  readonly id: number;
  readonly course: string;
  readonly title: string;
  readonly section: string;
  readonly component: string;
  readonly classNbr: string;
  /** Weekday numbers, 0 = Monday. */
  readonly days: readonly number[];
  /** `HH:mm`. */
  readonly start: string | null;
  readonly end: string | null;
  readonly location: string;
  /** `YYYY-MM-DD`. */
  readonly startDate: string | null;
  readonly endDate: string | null;
  /** It is on `startDate` only, not every week. */
  readonly once: boolean;
  readonly skipDates: readonly string[];
  readonly noFinal: boolean;
  /** Why the picture's reading was not sure of this class, in words for the student. */
  readonly reasons: readonly string[];
  /** True once the student has looked at this class and changed it. */
  readonly edited: boolean;

  constructor(f: DraftFields) {
    this.id = f.id;
    this.course = f.course ?? '';
    this.title = f.title ?? '';
    this.section = f.section ?? '';
    this.component = f.component ?? '';
    this.classNbr = f.classNbr ?? '';
    this.days = f.days ?? [];
    this.start = f.start ?? null;
    this.end = f.end ?? null;
    this.location = f.location ?? '';
    this.startDate = f.startDate ?? null;
    this.endDate = f.endDate ?? null;
    this.once = f.once ?? false;
    this.skipDates = f.skipDates ?? [];
    this.noFinal = f.noFinal ?? false;
    this.reasons = f.reasons ?? [];
    this.edited = f.edited ?? false;
  }

  static fromRow(id: number, row: ParsedRow): ClassDraft {
    return new ClassDraft({
      id,
      course: row.course,
      title: row.title,
      section: row.section,
      component: row.component,
      days: row.days,
      start: row.start,
      end: row.end,
      location: row.location,
      startDate: row.startDate,
      endDate: row.endDate,
      reasons: needsReview(row) ? reasonsOf(row) : [],
    });
  }

  static fromMeeting(m: Meeting): ClassDraft {
    return new ClassDraft({
      id: 0,
      course: m.course,
      title: m.title,
      section: m.section,
      component: m.component,
      classNbr: m.classNbr,
      days: m.days,
      start: m.start,
      end: m.end,
      location: m.location,
      startDate: m.startDate,
      // The one day of an event is not the last day of a class that it becomes.
      endDate: m.days.length === 0 ? null : m.endDate,
      once: m.days.length === 0,
      skipDates: m.skipDates,
      noFinal: m.noFinal,
    });
  }

  /** The reading was not sure of this class and the student has not looked at it yet. */
  get flagged(): boolean {
    return this.reasons.length > 0 && !this.edited;
  }

  /** The skipped days that count: a one-time event has only its own day. */
  get skipped(): readonly string[] {
    return this.once ? this.skipDates.filter((d) => d === this.startDate) : this.skipDates;
  }

  get isEvent(): boolean {
    return this.component === eventType;
  }

  /** `XYZ 10 Lecture`, or the name of an event. */
  get label(): string {
    return (this.isEvent ? [this.course] : [this.course, this.component]).filter((s) => s !== '').join(' ');
  }

  /** `MoWeFr`. */
  get daysLabel(): string {
    return this.days.map((d) => dartIndex(dayCodes, d)).join('');
  }

  /** `2:40 PM–3:45 PM`, with a `?` for a time that was not read, or nothing if neither was. */
  get timeLabel(): string {
    if (this.start === null && this.end === null) return '';
    return `${this.start === null ? '?' : clockFromHhmm(this.start)}–${this.end === null ? '?' : clockFromHhmm(this.end)}`;
  }

  get hasDates(): boolean {
    return this.startDate !== null && this.endDate !== null;
  }

  /** What stops this class being saved, in words for the student, and where; or null if it can be saved. */
  get issue(): Issue | null {
    const issue = (field: FormField, text: string): Issue => ({ field, text });
    if (dartTrim(this.course) === '') return issue('course', this.isEvent ? 'Enter a name.' : 'Enter the course, like CSE 130.');
    if (!this.once && this.days.length === 0) return issue('days', this.isEvent ? 'Pick the days it repeats on.' : 'Pick the days it meets.');
    if (this.start === null || this.end === null) return issue('times', 'Pick a start and end time.');
    if (this.end <= this.start) return issue('times', 'The end time must be after the start time.');
    if (this.once && this.startDate === null) return issue('dates', 'Pick the date.');
    if (!this.once) {
      if (this.startDate === null || this.endDate === null) return issue('dates', 'Pick the first and last dates.');
      if (this.endDate < this.startDate) return issue('dates', 'The last date is before the first.');
    }
    if (tidy(this.course).length > 40 || tidy(this.section).length > 10) return issue('course', tooLong);
    if (tidy(this.component).length > 30) return issue('component', tooLong);
    if (tidy(this.title).length > 80) return issue('title', tooLong);
    if (tidy(this.location).length > 80) return issue('location', tooLong);
    return null;
  }

  get problem(): string | null {
    return this.issue?.text ?? null;
  }

  /** The class as it is saved. Only call this when [problem] is null. */
  toMeeting(): Meeting {
    return new Meeting({
      course: tidy(this.course),
      title: tidy(this.title),
      section: tidy(this.section),
      component: tidy(this.component),
      classNbr: tidy(this.classNbr),
      days: this.once ? [] : sortNums([...this.days]),
      start: this.start!,
      end: this.end!,
      location: tidy(this.location),
      startDate: this.startDate!,
      endDate: this.once ? this.startDate! : this.endDate!,
      skipDates: this.skipped,
      noFinal: this.noFinal,
    });
  }

  copyWith(c: DraftChanges): ClassDraft {
    return new ClassDraft({
      id: this.id,
      course: c.course ?? this.course,
      title: c.title ?? this.title,
      section: this.section,
      component: c.component ?? this.component,
      classNbr: this.classNbr,
      days: c.days ?? this.days,
      start: c.start ?? this.start,
      end: c.end ?? this.end,
      location: c.location ?? this.location,
      startDate: c.startDate ?? this.startDate,
      endDate: c.endDate ?? this.endDate,
      once: c.once ?? this.once,
      skipDates: c.skipDates ?? this.skipDates,
      noFinal: c.noFinal ?? this.noFinal,
      reasons: this.reasons,
      edited: c.edited ?? this.edited,
    });
  }
}

/** What the campus data made of a room, for showing next to the class. */
export type RoomState =
  /** The room is being looked up. */
  | 'checking'
  /** A building, and the room is on its list or it has no list. */
  | 'found'
  /** A building we know, but not this room number in it. */
  | 'unlisted'
  /** Not a place we know. */
  | 'notFound'
  /** Online or to be announced: not a room to find. */
  | 'none'
  /** The lookup failed. */
  | 'unchecked';

/** The student should look at this room. */
export const roomNeedsLook = (s: RoomState) => s === 'unlisted' || s === 'notFound';
