import { FormatException } from './errors';

const parseFormat =
  /^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$/;

const maxMs = 8_640_000_000_000_000;

export type DartDateTime = { readonly ms: number; readonly isUtc: boolean };

/** Dart's `DateTime.tryParse`: out-of-range fields roll over, as in Dart. */
export function dartDateTimeTryParse(text: string): DartDateTime | null {
  const m = parseFormat.exec(text);
  if (m === null) return null;
  const int = (s: string | undefined) => (s === undefined ? 0 : Number(s));
  const fraction = m[7] === undefined ? 0 : Number(m[7].padEnd(6, '0').slice(0, 6));
  let minute = int(m[5]);
  const isUtc = m[8] !== undefined;
  if (m[9] !== undefined) minute -= (m[9] === '-' ? -1 : 1) * (int(m[11]) + 60 * int(m[10]));
  const fields = [Number(m[1]), Number(m[2]) - 1, Number(m[3]), int(m[4]), minute, int(m[6]), Math.trunc(fraction / 1000)] as const;
  const date = isUtc ? new Date(Date.UTC(2000, 0)) : new Date(2000, 0);
  if (isUtc) {
    date.setUTCFullYear(fields[0], fields[1], fields[2]);
    date.setUTCHours(fields[3], fields[4], fields[5], fields[6]);
  } else {
    date.setFullYear(fields[0], fields[1], fields[2]);
    date.setHours(fields[3], fields[4], fields[5], fields[6]);
  }
  const ms = date.getTime();
  return Number.isNaN(ms) || Math.abs(ms) > maxMs ? null : { ms, isUtc };
}

/** Dart's `DateTime.parse`. */
export function dartDateTimeParse(text: string): DartDateTime {
  const parsed = dartDateTimeTryParse(text);
  if (parsed === null) throw new FormatException(`Invalid date format\n${text}`);
  return parsed;
}
