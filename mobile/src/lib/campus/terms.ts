import { compareStr, dartSort } from '../dart/sort';

/** One academic term: its first and last day of instruction and the no-class days inside it. */
export type Term = { readonly name: string; readonly start: string; readonly end: string; readonly holidays: readonly string[] };

type TermJson = { name?: string | null; start: string; end: string; holidays?: string[] | null };

export function termFromJson(json: TermJson): Term {
  return { name: json.name ?? '', start: json.start, end: json.end, holidays: [...(json.holidays ?? [])] };
}

export function termsFromJson(json: { terms?: TermJson[] | null }): Term[] {
  return dartSort((json.terms ?? []).map(termFromJson), (a, b) => compareStr(a.start, b.start));
}

/** The term containing [iso] (a `YYYY-MM-DD` date); otherwise the next one to start, otherwise the last. */
export function termFor(terms: readonly Term[], iso: string): Term | null {
  if (terms.length === 0) return null;
  for (const t of terms) {
    if (compareStr(t.start, iso) <= 0 && compareStr(iso, t.end) <= 0) return t;
  }
  for (const t of terms) {
    if (compareStr(t.start, iso) > 0) return t;
  }
  return terms.at(-1)!;
}

export function holidaysOf(terms: readonly Term[]): Set<string> {
  return new Set(terms.flatMap((t) => t.holidays));
}
