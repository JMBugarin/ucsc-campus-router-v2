import { FormatException, IntegerDivisionByZeroException, UnsupportedError } from './errors';
import { withoutLoneSurrogates } from './string';

const maxInt = 2 ** 63 - 1;
const minInt = -(2 ** 63);

/** Dart's `toInt()` on a double: truncated, held to the 64-bit range, and an error for infinity or NaN. */
export function dartToInt(x: number): number {
  if (!Number.isFinite(x)) throw new UnsupportedError('Infinity or NaN toInt');
  const t = Math.trunc(x);
  return t >= maxInt ? maxInt : t <= minInt ? minInt : t === 0 ? 0 : t;
}

/** Dart's `double.round()`: halves round away from zero, held to the 64-bit range. */
export function dartRound(x: number): number {
  if (!Number.isFinite(x)) throw new UnsupportedError('Infinity or NaN toInt');
  return dartToInt(x < 0 ? -Math.round(-x) : Math.round(x));
}

const wholeNumbers = (a: number, b: number) => Number.isInteger(a) && Number.isInteger(b);

/** Dart's `%`: never negative for a positive divisor. Whole numbers divided by zero throw, as Dart's ints do. */
export function dartMod(a: number, b: number): number {
  if (b === 0 && wholeNumbers(a, b)) throw new IntegerDivisionByZeroException();
  const r = a % b;
  if (r === 0) return 0;
  return r < 0 ? (b < 0 ? r - b : r + b) : r;
}

/** Dart's `~/`: division truncated toward zero. The smallest int divided by -1 wraps to itself, as in Dart. */
export function truncDiv(a: number, b: number): number {
  if (wholeNumbers(a, b)) {
    if (b === 0) throw new IntegerDivisionByZeroException();
    if (b === -1 && a === minInt) return minInt;
  }
  return dartToInt(a / b);
}

/** Dart's `double.toString()`: whole numbers keep `.0` (`37.0`). */
export function doubleToString(x: number): string {
  if (Number.isInteger(x) && Math.abs(x) < 1e21) return `${Object.is(x, -0) ? '-0' : x}.0`;
  return String(x);
}

const dartWhitespace = '\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff';
const leading = new RegExp(`^[${dartWhitespace}]+`);
const trailing = new RegExp(`[${dartWhitespace}]+$`);

/** Dart's `String.trim()`, whose whitespace differs from JavaScript's (it includes U+0085). */
export function dartTrim(s: string): string {
  return s.replace(leading, '').replace(trailing, '');
}

export function dartTrimLeft(s: string): string {
  return s.replace(leading, '');
}

export function dartTrimRight(s: string): string {
  return s.replace(trailing, '');
}

const twoTo63 = BigInt(2) ** BigInt(63);
const twoTo64 = BigInt(2) ** BigInt(64);

/** The exact 64-bit value that a port int (a double) stands for. Past the range it is held at the end, as toInt() is. */
export const exactInt = (x: number): bigint => (x >= maxInt ? twoTo63 - BigInt(1) : x <= minInt ? -twoTo63 : BigInt(x));

/** [v] wrapped to 64 bits, as Dart's int arithmetic wraps. */
export function wrap64(v: bigint): bigint {
  const r = (v + twoTo63) % twoTo64;
  return (r < BigInt(0) ? r + twoTo64 : r) - twoTo63;
}

/**
 * The 64-bit value of a Dart integer literal, or null when it does not fit. Hex with `0x` may run to
 * `0xffffffffffffffff`, which wraps to a negative number as in Dart.
 */
function int64(sign: string, hex: string | undefined, decimal: string | undefined): bigint | null {
  let v = hex !== undefined ? BigInt(`0x${hex}`) : BigInt(decimal!);
  if (sign === '-') return v > twoTo63 ? null : -v;
  if (hex !== undefined) {
    if (v >= twoTo64) return null;
    if (v >= twoTo63) v -= twoTo64;
    return v;
  }
  return v >= twoTo63 ? null : v;
}

const intLiteral = /^([+-]?)(?:0[xX]([0-9a-fA-F]+)|([0-9]+))$/;

/**
 * Dart's `int.tryParse`: surrounding whitespace, a sign and `0x` hex are allowed, and the value must fit in 64 bits.
 * A value past 2^53 comes back as the nearest JavaScript number.
 */
export function dartIntTryParse(s: string): number | null {
  const m = intLiteral.exec(dartTrim(s));
  if (!m) return null;
  const digits = m[2] ?? m[3]!;
  if (digits.length <= (m[2] !== undefined ? 13 : 15)) {
    const v = m[2] !== undefined ? parseInt(m[2], 16) : parseInt(m[3]!, 10);
    return m[1] === '-' && v !== 0 ? -v : v;
  }
  const v = int64(m[1]!, m[2], m[3]);
  return v === null ? null : Number(v) || 0;
}

/** Dart's `double.tryParse`. */
export function dartDoubleTryParse(s: string): number | null {
  const t = dartTrim(s);
  if (!/^[+-]?(?:NaN|Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/.test(t)) return null;
  return Number(t);
}

/**
 * Dart's `Uri.encodeQueryComponent`: like `encodeURIComponent`, but a space is `+`, `!'()*` are escaped and a lone
 * surrogate is sent as U+FFFD.
 */
export function dartEncodeQueryComponent(s: string): string {
  return encodeURIComponent(withoutLoneSurrogates(s))
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

/** `Uri.https(host, path, query).toString()`. */
export function dartHttpsUri(host: string, path: string, query: Record<string, string>): string {
  const q = Object.entries(query)
    .map(([k, v]) => `${dartEncodeQueryComponent(k)}=${dartEncodeQueryComponent(v)}`)
    .join('&');
  return `https://${host}${path}${q === '' ? '' : `?${q}`}`;
}

/** Dart's `int.parse` as an exact 64-bit value, for arithmetic that must wrap as Dart's ints do. */
export function dartIntParseBig(s: string): bigint {
  const m = intLiteral.exec(dartTrim(s));
  const v = m === null ? null : int64(m[1]!, m[2], m[3]);
  if (v === null) dartIntParse(s);
  return v!;
}

/** Dart's `int.parse`, with its messages for text that is not a number and for a number too large. */
export function dartIntParse(s: string): number {
  const v = dartIntTryParse(s);
  if (v !== null) return v;
  const m = intLiteral.exec(dartTrim(s));
  if (m) throw new FormatException(`${m[1] === '-' ? 'Negative' : 'Positive'} input exceeds the limit of integer\n${s}`);
  throw new FormatException(`Invalid radix-10 number (at character 1)\n${s}`);
}
