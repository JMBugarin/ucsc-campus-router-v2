/** A day or a stretch of days on the registrar's calendar, `YYYY-MM-DD`. */
export type AcademicDate = {
  readonly kind: 'classes' | 'holiday' | 'finals' | 'break' | 'enrollment' | 'deadline';
  readonly name: string;
  readonly start: string;
  readonly end: string;
  readonly note?: string;
};

/** Exam times by the time a class starts, each `YYYY-MM-DD HH:MM HH:MM`. `other` is for a start that is not listed. */
type ExamTimes = Readonly<Record<string, string>>;

export type FinalsWeek = {
  readonly term: string;
  readonly lastClass: string;
  readonly start: string;
  readonly end: string;
  readonly mwf: ExamTimes;
  readonly tuth: ExamTimes;
};

export type AcademicCalendar = { readonly dates: readonly AcademicDate[]; readonly finals: readonly FinalsWeek[] };

export const bundledCalendar = (): AcademicCalendar => require('../../../assets/data/academic_calendar.json') as AcademicCalendar;

/** The dates that touch the days from [from] to [to]. */
export const datesIn = ({ dates }: AcademicCalendar, from: string, to: string) => dates.filter((d) => d.start <= to && d.end >= from);

/** The break or the finals week that [iso] is in. */
export const periodOf = (calendar: AcademicCalendar, iso: string) => datesIn(calendar, iso, iso).find((d) => d.kind === 'break' || d.kind === 'finals') ?? null;
