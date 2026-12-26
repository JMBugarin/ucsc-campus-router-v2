import { asList, asMap, asNum, asString, asStringOrNull, jsonDecode, stringList } from '../dart/json';
import { dartTake } from '../dart/list';
import { compareNum, dartSort } from '../dart/sort';
import { normalize } from './campus';
import { GeoPoint } from './geo';

/** A residence hall or apartment building (`data/housing.json`, from the campus map's residential layer). */
export type Housing = {
  readonly id: string;
  /** The official name, such as `College Nine Apartment Building 2`. */
  readonly name: string;
  /** The college or housing area, such as `College Nine` or `The Village`. */
  readonly area: string;
  readonly point: GeoPoint;
  /** A short label: `Galileo House`, `Casa Primera`, `Apartment Building 2`. */
  readonly short: string | null;
  /** The name students know it by when it differs from the official one (`Casa Primera`, `Biko House`). */
  readonly knownAs: string | null;
  readonly aliases: readonly string[];
};

/** `Housing · College Nine` or `Housing · Stevenson College · Casa Primera`. */
export function housingSubtitle(h: Housing): string {
  return ['Housing', h.area, ...(h.knownAs === null ? [] : [h.knownAs])].join(' · ');
}

/** `data/housing.json`. Throws a TypeError for a missing or mistyped field, as the Dart casts do. */
export function housingFromJson(json: string | object): Housing[] {
  const data = asMap(typeof json === 'string' ? jsonDecode(json) : json, 'housing');
  return asList(data.buildings, 'buildings').map((raw) => {
    const b = asMap(raw, 'buildings');
    return {
      id: asString(b.id, 'id'),
      name: asString(b.name, 'name'),
      area: asString(b.area, 'area'),
      point: new GeoPoint(asNum(b.lat, 'lat'), asNum(b.lon, 'lon')),
      short: asStringOrNull(b.short, 'short'),
      knownAs: asStringOrNull(b.known_as, 'known_as'),
      aliases: stringList(b.aliases, 'aliases'),
    };
  });
}

export type Named = { readonly id: string; readonly name: string; readonly aliases: readonly string[] };

/** Finds things by any of their names, word by word, with the last word possibly cut short. */
export class NameIndex<T extends Named> {
  private readonly names: string[][][];
  /** Every word of every name a building goes by, so "merrill dubois" finds Merrill's DuBois building. */
  private readonly words: Set<string>[];

  constructor(readonly all: readonly T[]) {
    this.names = all.map((h) =>
      [...new Set([h.name, ...h.aliases])].filter((n) => normalize(n) !== '').map((n) => normalize(n).split(' ')),
    );
    this.words = this.names.map((names) => new Set(names.flat()));
  }

  byId(id: string | null | undefined): T | null {
    if (id == null) return null;
    return this.all.find((h) => h.id === id) ?? null;
  }

  /** Matches best first, each with a score on the same 0 to 1 scale as [Campus.search]. */
  search(query: string, limit = 6): [T, number][] {
    const q = normalize(query);
    if (q === '') return [];
    const ws = q.split(' ');
    const found: [T, number][] = [];
    for (let i = 0; i < this.all.length; i++) {
      let best = 0;
      for (const name of this.names[i]!) {
        const s = score(ws, name);
        if (s > best) best = s;
      }
      const known = this.words[i]!;
      if (best < 0.65 && ws.every((w) => [...known].some((n) => n === w || n.startsWith(w)))) best = 0.65;
      if (best >= 0.6) found.push([this.all[i]!, best]);
    }
    dartSort(found, (a, b) => {
      const byScore = compareNum(b[1], a[1]);
      return byScore !== 0 ? byScore : compareNum(a[0].name.length, b[0].name.length);
    });
    return dartTake(found, limit);
  }
}

/** Finds where someone lives from how they say it: "c9 apt 2", "galileo", "casa primera". */
export class HousingIndex extends NameIndex<Housing> {}

function score(q: readonly string[], name: readonly string[]): number {
  if (q.length === name.length && prefixOf(q, name, true)) return 1;
  if (q.length <= name.length && prefixOf(q, name, false)) return 0.9 - 0.03 * (name.length - q.length);
  const every = q.every((w) => name.some((n) => n === w || n.startsWith(w)));
  return every ? 0.7 : 0;
}

/** Whether [q] starts [name] word by word, the last word possibly cut short. */
function prefixOf(q: readonly string[], name: readonly string[], exact: boolean): boolean {
  for (let i = 0; i < q.length; i++) {
    const last = i === q.length - 1;
    if (q[i] === name[i]) continue;
    if (!exact && last && name[i]!.startsWith(q[i]!)) continue;
    return false;
  }
  return true;
}
