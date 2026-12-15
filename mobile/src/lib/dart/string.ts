import { lowerRuns, upperRuns } from './case-map.gen';

function table(runs: readonly number[]): Map<number, number> {
  const map = new Map<number, number>();
  for (let i = 0; i < runs.length; i += 4) {
    const [start, count, step, delta] = runs.slice(i, i + 4) as [number, number, number, number];
    for (let k = 0; k < count; k++) map.set(start + k * step, start + k * step + delta);
  }
  return map;
}

let lower: Map<number, number> | null = null;
let upper: Map<number, number> | null = null;
const ascii = /^[\x00-\x7f]*$/;

function mapCase(s: string, map: Map<number, number>): string {
  let out = '';
  for (const ch of s) {
    const mapped = map.get(ch.codePointAt(0)!);
    out += mapped === undefined ? ch : String.fromCodePoint(mapped);
  }
  return out;
}

/** Dart's `toLowerCase`: each code point on its own, so `İ` becomes `i` (one unit) and a final `Σ` becomes `σ`. */
export function dartToLowerCase(s: string): string {
  return ascii.test(s) ? s.toLowerCase() : mapCase(s, (lower ??= table(lowerRuns)));
}

/** Dart's `toUpperCase`: each code point on its own, so `ß` stays `ß`. The length never changes. */
export function dartToUpperCase(s: string): string {
  return ascii.test(s) ? s.toUpperCase() : mapCase(s, (upper ??= table(upperRuns)));
}

/** Dart's `substring`, which throws a RangeError where JavaScript would clamp or swap the bounds. */
export function dartSubstring(s: string, start: number, end: number = s.length): string {
  if (start < 0 || start > s.length) throw new RangeError(`start: Not in inclusive range 0..${s.length}: ${start}`);
  if (end < start || end > s.length) throw new RangeError(`end: Not in inclusive range ${start}..${s.length}: ${end}`);
  return s.substring(start, end);
}

/** Each lone surrogate replaced by U+FFFD, as Dart's UTF-8 encoder does. */
export function withoutLoneSurrogates(s: string): string {
  return s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�');
}
