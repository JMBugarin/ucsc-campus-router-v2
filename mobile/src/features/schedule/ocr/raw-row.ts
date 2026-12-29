import { Token } from './layout';

export type ColumnKind =
  | 'nbr'
  | 'course'
  | 'title'
  | 'section'
  | 'component'
  | 'days'
  | 'times'
  | 'daysTimes'
  | 'start'
  | 'end'
  | 'room'
  | 'instructor'
  | 'dates';

/** How a row was found: in a table with headings, or from lines of text. */
export type Structure = 'table' | 'lines';

export const structureCertainty: Record<Structure, number> = { table: 1.0, lines: 0.92 };

export class RawRow {
  readonly cells = new Map<ColumnKind, string>();
  readonly tokens: Token[] = [];
  checkDays?: (days: readonly number[]) => boolean;
  guessedDays = false;
  displacedTime = false;
  guessedCourse = false;
  guessedRoom = false;
  withoutClass = false;

  constructor(readonly structure: Structure) {}
}
