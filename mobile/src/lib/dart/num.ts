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
