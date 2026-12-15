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

type HousingJson = {
  id: string;
  name: string;
  area: string;
  lat: number;
  lon: number;
  short?: string | null;
  known_as?: string | null;
  aliases?: string[] | null;
};

export function housingFromJson(json: string | { buildings: HousingJson[] }): Housing[] {
  const data = typeof json === 'string' ? (JSON.parse(json) as { buildings: HousingJson[] }) : json;
  return data.buildings.map((b) => ({
    id: b.id,
    name: b.name,
    area: b.area,
    point: new GeoPoint(b.lat, b.lon),
    short: b.short ?? null,
    knownAs: b.known_as ?? null,
    aliases: [...(b.aliases ?? [])],
  }));
}

/** Finds where someone lives from how they say it: "c9 apt 2", "galileo", "casa primera". */
export class HousingIndex {
  private readonly names: string[][][];
  /** Every word of every name a building goes by, so "merrill dubois" finds Merrill's DuBois building. */
  private readonly words: Set<string>[];

  constructor(readonly all: readonly Housing[]) {
    this.names = all.map((h) =>
      [...new Set([h.name, ...h.aliases])].filter((n) => normalize(n) !== '').map((n) => normalize(n).split(' ')),
    );
    this.words = this.names.map((names) => new Set(names.flat()));
  }

  byId(id: string | null | undefined): Housing | null {
    if (id == null) return null;
    return this.all.find((h) => h.id === id) ?? null;
  }

  /** Matches best first, each with a score on the same 0 to 1 scale as [Campus.search]. */
  search(query: string, limit = 6): [Housing, number][] {
    const q = normalize(query);
    if (q === '') return [];
    const ws = q.split(' ');
    const found: [Housing, number][] = [];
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
    return found.slice(0, limit);
  }
}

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
