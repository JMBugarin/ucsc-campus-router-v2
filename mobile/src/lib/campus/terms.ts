import { asListOrNull, asMap, asString, asStringOrNull, stringList, type JsonMap } from '../dart/json';
import { compareStr, dartSort } from '../dart/sort';

import type { AcademicCalendar } from './academic-calendar';

/** One academic term: its first and last day of instruction and the no-class days inside it. */
export type Term = { readonly name: string; readonly start: string; readonly end: string; readonly holidays: readonly string[] };

/** A first and a last day, `YYYY-MM-DD`. */
export type Dates = { readonly start: string; readonly end: string };

/** Throws a TypeError for a missing or mistyped field, as the Dart casts do. */
export function termFromJson(json: JsonMap): Term {
  return {
    name: asStringOrNull(json.name, 'name') ?? '',
    start: asString(json.start, 'start'),
    end: asString(json.end, 'end'),
    holidays: stringList(json.holidays, 'holidays'),
  };
}

export function termsFromJson(json: JsonMap): Term[] {
  const terms = (asListOrNull(json.terms, 'terms') ?? []).map((t) => termFromJson(asMap(t, 'terms')));
  return dartSort(terms, (a, b) => compareStr(a.start, b.start));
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

/** The days without classes: those of the quarters, and the registrar's holidays, which go on through the summer. */
export function holidaysOf(terms: readonly Term[], { dates }: AcademicCalendar): Set<string> {
  const days = new Set(terms.flatMap((t) => t.holidays));
  for (const { kind, start, end } of dates) {
    if (kind !== 'holiday') continue;
    for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86_400_000) days.add(new Date(ms).toISOString().slice(0, 10));
  }
  return days;
}
