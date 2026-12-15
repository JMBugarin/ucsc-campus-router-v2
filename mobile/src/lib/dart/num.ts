import { FormatException } from './errors';

/** Dart's `double.round()`: halves round away from zero. */
export function dartRound(x: number): number {
  if (!Number.isFinite(x)) throw new RangeError(`${x}.round()`);
  const r = x < 0 ? -Math.round(-x) : Math.round(x);
  return r === 0 ? 0 : r;
}

/** Dart's `%`: never negative for a positive divisor. */
export function dartMod(a: number, b: number): number {
  const r = a % b;
  if (r === 0) return 0;
  return r < 0 ? (b < 0 ? r - b : r + b) : r;
}

/** Dart's `~/`: division truncated toward zero. */
export function truncDiv(a: number, b: number): number {
  if (b === 0) throw new RangeError('Integer division by zero');
  const q = Math.trunc(a / b);
  return q === 0 ? 0 : q;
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

/** Dart's `int.tryParse`: surrounding whitespace, a sign and `0x` hex are allowed. */
export function dartIntTryParse(s: string): number | null {
  const m = /^([+-]?)(?:0[xX]([0-9a-fA-F]+)|([0-9]+))$/.exec(dartTrim(s));
  if (!m) return null;
  const v = m[2] !== undefined ? parseInt(m[2], 16) : parseInt(m[3]!, 10);
  return m[1] === '-' && v !== 0 ? -v : v;
}

/** Dart's `double.tryParse`. */
export function dartDoubleTryParse(s: string): number | null {
  const t = dartTrim(s);
  if (!/^[+-]?(?:NaN|Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/.test(t)) return null;
  return Number(t);
}

/** Dart's `Uri.encodeQueryComponent`: like `encodeURIComponent`, but a space is `+` and `!'()*` are escaped. */
export function dartEncodeQueryComponent(s: string): string {
  return encodeURIComponent(s)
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

/** Dart's `int.parse`. */
export function dartIntParse(s: string): number {
  const v = dartIntTryParse(s);
  if (v === null) throw new FormatException(`Invalid radix-10 number (at character 1)\n${s}`);
  return v;
}
