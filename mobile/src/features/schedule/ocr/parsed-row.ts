import { compareNum, dartSort } from '@/lib/dart/sort';

export type IssueSeverity = 'info' | 'note' | 'check' | 'missing';

const severityIndex: Record<IssueSeverity, number> = { info: 0, note: 1, check: 2, missing: 3 };
export const severityFactor: Record<IssueSeverity, number> = { info: 1.0, note: 0.97, check: 0.8, missing: 0.6 };

export type RowIssue =
  | 'unsureText'
  | 'correctedText'
  | 'guessedDays'
  | 'guessedTime'
  | 'guessedCourse'
  | 'splitText'
  | 'noCourse'
  | 'noDays'
  | 'noTime'
  | 'noRoom'
  | 'noDates';

export const rowIssues: Record<RowIssue, { readonly message: string; readonly severity: IssueSeverity }> = {
  unsureText: { message: 'Some of this was hard to read.', severity: 'check' },
  correctedText: { message: 'Some characters were corrected.', severity: 'note' },
  guessedDays: { message: 'The days may be wrong.', severity: 'check' },
  guessedTime: { message: 'AM or PM was guessed.', severity: 'check' },
  guessedCourse: { message: 'The course may be wrong.', severity: 'check' },
  splitText: { message: 'Two columns were read as one.', severity: 'note' },
  noCourse: { message: 'No course was found.', severity: 'missing' },
  noDays: { message: 'No days were found.', severity: 'missing' },
  noTime: { message: 'No time was found.', severity: 'missing' },
  noRoom: { message: 'No room was found.', severity: 'note' },
  noDates: { message: 'No dates were found.', severity: 'info' },
};

/** A row below this confidence is marked for the student to check. */
export const reviewThreshold = 0.85;

export type ParsedRow = {
  readonly course: string;
  readonly title: string;
  readonly section: string;
  readonly component: string;
  readonly days: readonly number[];
  readonly start: string | null;
  readonly end: string | null;
  readonly location: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly confidence: number;
  readonly issues: ReadonlySet<RowIssue>;
};

export function parsedRow(r: Pick<ParsedRow, 'course' | 'days' | 'confidence'> & Partial<ParsedRow>): ParsedRow {
  return {
    title: '',
    section: '',
    component: '',
    start: null,
    end: null,
    location: '',
    startDate: null,
    endDate: null,
    issues: new Set(),
    ...r,
  };
}

export const needsReview = (r: ParsedRow) => r.confidence < reviewThreshold;

/** What to check, most serious first. */
export function reasonsOf(r: ParsedRow): string[] {
  return dartSort([...r.issues], (a, b) => compareNum(severityIndex[rowIssues[b].severity], severityIndex[rowIssues[a].severity]))
    .filter((issue) => rowIssues[issue].severity !== 'info')
    .map((issue) => rowIssues[issue].message);
}

/** Why nothing could be read from a picture. */
export type ReadProblem = 'noText' | 'noClasses';

export type ParsedSchedule = {
  readonly rows: readonly ParsedRow[];
  readonly notes: readonly string[];
  readonly problem: ReadProblem | null;
};
