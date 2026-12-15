export type Compare<T> = (a: T, b: T) => number;

const insertionSortThreshold = 32;

/** Dart's `List.sort`: insertion sort for short ranges, dual-pivot quicksort otherwise, so ties order the same. */
export function dartSort<T>(list: T[], compare: Compare<T>): T[] {
  doSort(list, 0, list.length - 1, compare);
  return list;
}

/** Dart's `num.compareTo`: -0.0 before 0.0, NaN after everything. */
export function compareNum(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === b) {
    if (a === 0) {
      const aNegative = Object.is(a, -0);
      if (aNegative !== Object.is(b, -0)) return aNegative ? -1 : 1;
    }
    return 0;
  }
  if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : 1;
  return -1;
}

/** Dart's `String.compareTo`: by UTF-16 code units. */
export function compareStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortNums(list: number[]): number[] {
  return dartSort(list, compareNum);
}

export function sortStrs(list: string[]): string[] {
  return dartSort(list, compareStr);
}

function doSort<T>(a: T[], left: number, right: number, compare: Compare<T>): void {
  if (right - left <= insertionSortThreshold) insertionSort(a, left, right, compare);
  else dualPivotQuicksort(a, left, right, compare);
}

function insertionSort<T>(a: T[], left: number, right: number, compare: Compare<T>): void {
  for (let i = left + 1; i <= right; i++) {
    const el = a[i] as T;
    let j = i;
    while (j > left && compare(a[j - 1] as T, el) > 0) {
      a[j] = a[j - 1] as T;
      j--;
    }
    a[j] = el;
  }
}

function dualPivotQuicksort<T>(a: T[], left: number, right: number, compare: Compare<T>): void {
  const sixth = Math.trunc((right - left + 1) / 6);
  const index1 = left + sixth;
  const index5 = right - sixth;
  const index3 = Math.trunc((left + right) / 2);
  const index2 = index3 - sixth;
  const index4 = index3 + sixth;

  let el1 = a[index1] as T;
  let el2 = a[index2] as T;
  let el3 = a[index3] as T;
  let el4 = a[index4] as T;
  let el5 = a[index5] as T;
  let t: T;
  if (compare(el1, el2) > 0) { t = el1; el1 = el2; el2 = t; }
  if (compare(el4, el5) > 0) { t = el4; el4 = el5; el5 = t; }
  if (compare(el1, el3) > 0) { t = el1; el1 = el3; el3 = t; }
  if (compare(el2, el3) > 0) { t = el2; el2 = el3; el3 = t; }
  if (compare(el1, el4) > 0) { t = el1; el1 = el4; el4 = t; }
  if (compare(el3, el4) > 0) { t = el3; el3 = el4; el4 = t; }
  if (compare(el2, el5) > 0) { t = el2; el2 = el5; el5 = t; }
  if (compare(el2, el3) > 0) { t = el2; el2 = el3; el3 = t; }
  if (compare(el4, el5) > 0) { t = el4; el4 = el5; el5 = t; }

  const pivot1 = el2;
  const pivot2 = el4;
  a[index1] = el1;
  a[index3] = el3;
  a[index5] = el5;
  a[index2] = a[left] as T;
  a[index4] = a[right] as T;

  let less = left + 1;
  let great = right - 1;
  const pivotsAreEqual = compare(pivot1, pivot2) === 0;
  if (pivotsAreEqual) {
    const pivot = pivot1;
    for (let k = less; k <= great; k++) {
      const ak = a[k] as T;
      let comp = compare(ak, pivot);
      if (comp === 0) continue;
      if (comp < 0) {
        if (k !== less) {
          a[k] = a[less] as T;
          a[less] = ak;
        }
        less++;
      } else {
        for (;;) {
          comp = compare(a[great] as T, pivot);
          if (comp > 0) {
            great--;
            continue;
          } else if (comp < 0) {
            a[k] = a[less] as T;
            a[less++] = a[great] as T;
            a[great--] = ak;
            break;
          } else {
            a[k] = a[great] as T;
            a[great--] = ak;
            break;
          }
        }
      }
    }
  } else {
    for (let k = less; k <= great; k++) {
      const ak = a[k] as T;
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 < 0) {
        if (k !== less) {
          a[k] = a[less] as T;
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 > 0) {
          for (;;) {
            let comp = compare(a[great] as T, pivot2);
            if (comp > 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great] as T, pivot1);
              if (comp < 0) {
                a[k] = a[less] as T;
                a[less++] = a[great] as T;
                a[great--] = ak;
              } else {
                a[k] = a[great] as T;
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
  }

  a[left] = a[less - 1] as T;
  a[less - 1] = pivot1;
  a[right] = a[great + 1] as T;
  a[great + 1] = pivot2;

  doSort(a, left, less - 2, compare);
  doSort(a, great + 2, right, compare);

  if (pivotsAreEqual) return;

  if (less < index1 && great > index5) {
    while (compare(a[less] as T, pivot1) === 0) less++;
    while (compare(a[great] as T, pivot2) === 0) great--;
    for (let k = less; k <= great; k++) {
      const ak = a[k] as T;
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 === 0) {
        if (k !== less) {
          a[k] = a[less] as T;
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 === 0) {
          for (;;) {
            let comp = compare(a[great] as T, pivot2);
            if (comp === 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great] as T, pivot1);
              if (comp < 0) {
                a[k] = a[less] as T;
                a[less++] = a[great] as T;
                a[great--] = ak;
              } else {
                a[k] = a[great] as T;
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
    doSort(a, less, great, compare);
  } else {
    doSort(a, less, great, compare);
  }
}
