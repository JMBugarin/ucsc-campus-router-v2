/**
 * How alike two strings are, from 0 to 1, by the same rule as Python's `difflib.SequenceMatcher.ratio`
 * (repeated longest common blocks), so typo matching scores the way the data was tuned.
 */
export function similarity(a: string, b: string): number {
  const total = a.length + b.length;
  if (total === 0) return 1;
  return (2 * matched(a, 0, a.length, b, 0, b.length)) / total;
}

function matched(a: string, alo: number, ahi: number, b: string, blo: number, bhi: number): number {
  if (alo >= ahi || blo >= bhi) return 0;
  let besti = alo;
  let bestj = blo;
  let size = 0;
  let lengths = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const next = new Map<number, number>();
    for (let j = blo; j < bhi; j++) {
      if (a.charCodeAt(i) !== b.charCodeAt(j)) continue;
      const k = (lengths.get(j - 1) ?? 0) + 1;
      next.set(j, k);
      if (k > size) {
        besti = i - k + 1;
        bestj = j - k + 1;
        size = k;
      }
    }
    lengths = next;
  }
  if (size === 0) return 0;
  return size + matched(a, alo, besti, b, blo, bestj) + matched(a, besti + size, ahi, b, bestj + size, bhi);
}
