/** Dart's `list[i]`: a RangeError outside the list, where JavaScript gives undefined. */
export function dartIndex<T>(list: readonly T[], i: number): T {
  if (!Number.isInteger(i) || i < 0 || i >= list.length) {
    throw new RangeError(`index: Invalid value: Not in inclusive range 0..${list.length - 1}: ${i}`);
  }
  return list[i]!;
}

/** Dart's `take(count)` as a list: a RangeError for a negative count, where `slice` would count from the end. */
export function dartTake<T>(list: readonly T[], count: number): T[] {
  if (count < 0) throw new RangeError(`takeCount: Invalid value: Not greater than or equal to 0: ${count}`);
  return list.slice(0, count);
}

/** A copy of [list] without the item at [i], or a RangeError like Dart's `removeAt`. */
export function dartRemoveAt<T>(list: readonly T[], i: number): T[] {
  dartIndex(list, i);
  return list.filter((_, k) => k !== i);
}
