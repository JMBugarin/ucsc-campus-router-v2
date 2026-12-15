import { asListOrNull, asMap, asMapOrNull, asNum, asString, asStringOrNull, isJsonMap, notNull, stringList, type JsonMap } from '../dart/json';
import { dartTake } from '../dart/list';
import { dartTrim } from '../dart/num';
import { compareNum, compareStr, dartSort } from '../dart/sort';
import { dartToLowerCase, dartToUpperCase } from '../dart/string';
import { GeoPoint } from './geo';
import { similarity } from './sequence-matcher';

const online = new Set([
  'online',
  'remote',
  'remote instruction',
  'zoom',
  'asynchronous',
  'async',
  'web',
  'online asynchronous',
  'online synchronous',
]);
const tba = new Set(['', 'tba', 'tbd', 'to be announced', 'no room', 'none']);
const roomWords = new Set(['room', 'rm']);
const minSearchScore = 0.5;

export function normalize(text: string): string {
  return dartTrim(dartToLowerCase(text).replaceAll('&', ' and ').replace(/[^a-z0-9]+/g, ' '));
}

const words = (normalized: string): string[] => (normalized === '' ? [] : normalized.split(' '));

const hasDigit = (s: string) => /[0-9]/.test(s);

/** A door into a building. `kind` is `main` for the one OpenStreetMap marks as the main entrance. */
export type Entrance = { readonly point: GeoPoint; readonly kind: string };

export class RoomPoint {
  constructor(
    readonly lat: number,
    readonly lon: number,
    readonly level: string | null,
  ) {}

  get point(): GeoPoint {
    return new GeoPoint(this.lat, this.lon);
  }
}

export class Building {
  readonly id: string;
  readonly name: string;
  readonly osmName: string | null;
  readonly aliases: readonly string[];
  /** Official names the classroom directory prints with no room, mapped to the room. */
  readonly exactNames: ReadonlyMap<string, string>;
  readonly knownRooms: readonly string[];
  readonly roomPoints: ReadonlyMap<string, RoomPoint>;
  readonly centroid: GeoPoint | null;
  readonly entrances: readonly Entrance[];

  constructor(b: {
    id: string;
    name: string;
    osmName?: string | null;
    aliases?: readonly string[];
    exactNames?: ReadonlyMap<string, string>;
    knownRooms?: readonly string[];
    roomPoints?: ReadonlyMap<string, RoomPoint>;
    centroid?: GeoPoint | null;
    entrances?: readonly Entrance[];
  }) {
    this.id = b.id;
    this.name = b.name;
    this.osmName = b.osmName ?? null;
    this.aliases = b.aliases ?? [];
    this.exactNames = b.exactNames ?? new Map();
    this.knownRooms = b.knownRooms ?? [];
    this.roomPoints = b.roomPoints ?? new Map();
    this.centroid = b.centroid ?? null;
    this.entrances = b.entrances ?? [];
  }

  /** Throws a TypeError for a missing or mistyped field, as the Dart casts do. */
  static fromJson(json: JsonMap): Building {
    const point = (v: unknown) =>
      isJsonMap(v) ? new GeoPoint(asNum(v.lat, 'lat'), asNum(v.lon, 'lon')) : null;
    const entries = (v: unknown, what: string) => Object.entries(asMapOrNull(v, what) ?? {});
    return new Building({
      id: asString(json.id, 'id'),
      name: asString(json.name, 'name'),
      osmName: asStringOrNull(json.osm_name, 'osm_name'),
      aliases: stringList(json.aliases, 'aliases'),
      exactNames: new Map(entries(json.exact_names, 'exact_names').map(([k, v]) => [k, asString(v, 'exact_names')])),
      knownRooms: stringList(json.known_rooms, 'known_rooms'),
      roomPoints: new Map(
        entries(json.room_points, 'room_points').map(([k, v]) => {
          const p = asMap(v, 'room_points');
          return [k, new RoomPoint(asNum(p.lat, 'lat'), asNum(p.lon, 'lon'), asStringOrNull(p.level, 'level'))];
        }),
      ),
      centroid: point(json.centroid),
      entrances: (asListOrNull(json.entrances, 'entrances') ?? []).map((e) => ({
        point: notNull(point(e), 'entrances'),
        kind: asStringOrNull(asMap(e, 'entrances').kind, 'kind') ?? '',
      })),
    });
  }

}

/** A room checked on foot: how you get in and what to look for. Read from `data/rooms.json`. */
export type RoomGuide = {
  /** `YYYY-MM-DD` someone checked it (or read the published directions). */
  readonly checked: string;
  /** `walk`, `student-tip` or `published` (directions a UCSC office published, at [url]). */
  readonly source: string;
  readonly url: string | null;
  readonly cite: string | null;
  /** `outside`, `lobby` or `library`. */
  readonly access: string | null;
  readonly doorLabel: string | null;
  readonly wing: string | null;
  readonly note: string | null;
  readonly steps: readonly string[];
  readonly stepFree: boolean | null;
  readonly elevator: string | null;
};

export type RoomOverride = {
  checked?: unknown;
  source?: string | null;
  url?: string | null;
  cite?: string | null;
  access?: string | null;
  entrance?: unknown;
  wing?: string | null;
  note?: string | null;
  steps?: string[] | null;
  step_free?: boolean | null;
  elevator?: string | null;
  floor?: unknown;
};

export function roomGuideFromOverride(o: RoomOverride | null | undefined): RoomGuide | null {
  const checked = o?.checked;
  if (o == null || typeof checked !== 'string') return null;
  const entrance = o.entrance;
  const isMap = entrance !== null && typeof entrance === 'object' && !Array.isArray(entrance);
  return {
    checked,
    source: o.source ?? 'walk',
    url: o.url ?? null,
    cite: o.cite ?? null,
    access: o.access ?? null,
    doorLabel: isMap ? ((entrance as { label?: string | null }).label ?? null) : null,
    wing: o.wing ?? null,
    note: o.note ?? null,
    steps: [...(o.steps ?? [])],
    stepFree: o.step_free ?? null,
    elevator: o.elevator ?? null,
  };
}

const whereText: Record<string, string> = {
  entrance: 'entrance level',
  upstairs: 'upstairs',
  below: 'one floor below the main entrance',
};

/**
 * A room's floor once it is confirmed: walked, or shown on a published UCSC floor plan, map or directions
 * (`data/floors.json`). Never guessed from the room number or the campus map level.
 */
export class RoomFloor {
  constructor(
    /** As signed in the building: `1`, `2`, or `G` for a ground floor. */
    readonly label: string,
    /** `entrance`, `upstairs` or `below` (under the main entrance). */
    readonly where: string | null = null,
    readonly sourceName: string | null = null,
    readonly sourceUrl: string | null = null,
  ) {}

  get checked(): boolean {
    return this.sourceName === null;
  }

  /** "Floor 2 · upstairs". */
  get text(): string {
    const name = this.label === 'G' ? 'Ground floor' : /^\d+$/.test(this.label) ? `Floor ${this.label}` : this.label;
    const w = this.where === null ? undefined : Object.hasOwn(whereText, this.where) ? whereText[this.where] : undefined;
    return w === undefined ? name : `${name} · ${w}`;
  }
}

/** What a schedule-style location string turned out to be. */
export type Resolution = {
  readonly raw: string;
  /** `building`, `online`, `tba` or `unknown`. */
  readonly kind: string;
  readonly buildingId: string | null;
  readonly room: string | null;
  readonly entrances: readonly Entrance[];
  readonly floor: string | null;
  readonly note: string | null;
  /** True or false if the building's room list is known, else null. */
  readonly roomKnown: boolean | null;
  readonly roomPoint: RoomPoint | null;
  /** Set once someone has walked the room. */
  readonly guide: RoomGuide | null;
};

function resolution(raw: string, kind: string, more: Partial<Resolution> = {}): Resolution {
  return {
    raw,
    kind,
    buildingId: null,
    room: null,
    entrances: [],
    floor: null,
    note: null,
    roomKnown: null,
    roomPoint: null,
    guide: null,
    ...more,
  };
}

/** One answer to a typed search: a building, or a room inside one. */
export type SearchHit = {
  readonly buildingId: string;
  readonly buildingName: string;
  readonly label: string;
  /** A schedule-style string that [Campus.resolve] maps back to this hit. */
  readonly query: string;
  readonly score: number;
  readonly room: string | null;
  readonly roomKnown: boolean | null;
  readonly floor: string | null;
  readonly point: GeoPoint | null;
};

function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) diff++;
    }
    return diff === 1;
  }
  const short = a.length < b.length ? a : b;
  const long = a.length < b.length ? b : a;
  for (let i = 0; i < long.length; i++) {
    if (long.substring(0, i) + long.substring(i + 1) === short) return true;
  }
  return false;
}

const isMap = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The campus: building and room names, and where each one is. */
export class Campus {
  readonly buildings = new Map<string, Building>();
  private readonly searchNames = new Map<string, string[][]>();
  private readonly index = new Map<string, string>();
  private readonly exact = new Map<string, readonly [string, string]>();

  constructor(
    buildings: readonly Building[],
    readonly overrides: Readonly<Record<string, unknown>> = {},
    /** Published floors by `building:room`, from `data/floors.json`. */
    readonly floors: ReadonlyMap<string, RoomFloor> = new Map(),
    searchAliases: ReadonlyMap<string, readonly string[]> = new Map(),
  ) {
    for (const b of buildings) {
      if (this.buildings.has(b.id)) throw new Error(`duplicate building id ${b.id}`);
      this.buildings.set(b.id, b);
    }
    for (const b of buildings) {
      const names = new Set<string>();
      for (const a of [b.name, b.osmName ?? '', ...b.aliases, ...(searchAliases.get(b.id) ?? [])]) {
        const n = normalize(a);
        if (n !== '') names.add(n);
      }
      this.searchNames.set(
        b.id,
        [...names].map((n) => words(n)),
      );
      b.exactNames.forEach((room, name) => this.exact.set(normalize(name), [b.id, room]));
      for (const alias of [b.name, b.osmName ?? '', ...b.aliases]) {
        const key = normalize(alias);
        if (key === '') continue;
        if (!this.index.has(key)) this.index.set(key, b.id);
        const owner = this.index.get(key)!;
        if (owner !== b.id) throw new Error(`alias "${alias}" belongs to both ${owner} and ${b.id}`);
      }
    }
  }

  private override(key: string): Record<string, unknown> | null {
    if (!Object.hasOwn(this.overrides, key)) return null;
    const o = this.overrides[key];
    return isMap(o) ? o : null;
  }

  /** The confirmed floor of a room: as walked, else as published, else none. */
  roomFloor(buildingId: string, room: string | null | undefined): RoomFloor | null {
    if (room == null) return null;
    const walked = this.override(`${buildingId}:${room}`)?.floor;
    if (typeof walked === 'string' && walked !== '') return new RoomFloor(walked);
    return this.floors.get(`${buildingId}:${room}`) ?? null;
  }

  /** Splits a location followed by other words (a schedule row's room and instructor). */
  splitLocation(text: string): [string, string] {
    const ws = text.split(/\s+/).filter((w) => w !== '');
    const norm = ws.map((w) => normalize(w));
    const phrase = (k: number) =>
      norm
        .slice(0, k)
        .filter((n) => n !== '')
        .join(' ');
    const cut = (k: number): [string, string] => [ws.slice(0, k).join(' '), ws.slice(k).join(' ')];
    for (let k = 1; k <= (ws.length < 3 ? ws.length : 3); k++) {
      const p = phrase(k);
      if (online.has(p) || (tba.has(p) && p !== '')) return cut(k);
    }
    for (let k = ws.length; k > 0; k--) {
      if (this.exact.has(phrase(k))) return cut(k);
    }
    let aliasLen = 0;
    for (let k = ws.length; k > 0; k--) {
      if (this.index.has(phrase(k))) {
        aliasLen = k;
        break;
      }
    }
    for (let j = aliasLen; j < ws.length; j++) {
      if (hasDigit(ws[j]!)) return cut(j + 1);
    }
    return [text, ''];
  }

  resolve(location: string | null | undefined): Resolution {
    const text = normalize(location ?? '');
    const raw = location ?? '';
    if (tba.has(text)) return resolution(raw, 'tba');
    if (online.has(text) || text.startsWith('online ') || text.startsWith('remote ')) {
      return resolution(raw, 'online');
    }
    const exact = this.exact.get(text);
    if (exact) return this.building(raw, exact[0], [dartToLowerCase(exact[1])]);
    const tokens = words(text);
    for (let k = tokens.length; k > 0; k--) {
      const id = this.index.get(tokens.slice(0, k).join(' '));
      if (id !== undefined) return this.building(raw, id, tokens.slice(k));
    }
    return resolution(raw, 'unknown');
  }

  private building(raw: string, buildingId: string, rest: string[]): Resolution {
    const ws = rest.length > 0 && roomWords.has(rest[0]!) ? rest.slice(1) : rest;
    const joined = dartToUpperCase(ws.join(' '));
    const room = joined === '' ? null : joined;
    const building = this.buildings.get(buildingId)!;
    let entrances: Entrance[] = [...building.entrances];
    let floor: string | null = null;
    let note: string | null = null;
    const override = room === null ? null : this.override(`${buildingId}:${room}`);
    if (override !== null) {
      const e = override.entrance;
      if (isMap(e)) entrances = [{ point: new GeoPoint(e.lat as number, e.lon as number), kind: 'override' }];
      floor = (override.floor as string | null | undefined) ?? null;
      note = (override.note as string | null | undefined) ?? null;
    }
    const known = building.knownRooms;
    const roomKnown = known.length > 0 && room !== null ? known.includes(room) : null;
    const roomPoint = room === null ? null : (building.roomPoints.get(room) ?? null);
    floor ??= roomPoint?.level ?? null;
    return resolution(raw, 'building', {
      buildingId,
      room,
      entrances,
      floor,
      note,
      roomKnown,
      roomPoint,
      guide: roomGuideFromOverride(override as RoomOverride | null),
    });
  }

  /** Ranks buildings and rooms for a typed query such as "BE 152", "kresge 3201" or "Thimann 101". */
  search(query: string | null | undefined, limit = 5): SearchHit[] {
    let tokens = words(normalize(query ?? ''));
    if (tokens.length > 1 && roomWords.has(tokens[0]!)) tokens = tokens.slice(1);
    if (tokens.length === 0) return [];
    const found = new Map<string, { buildingId: string; room: string | null; score: number }>();
    const keyOf = (buildingId: string, room: string | null) => JSON.stringify([buildingId, room]);
    const offer = (buildingId: string, room: string | null, score: number) => {
      const key = keyOf(buildingId, room);
      const have = found.get(key)?.score ?? 0;
      if (score >= minSearchScore && have < score) found.set(key, { buildingId, room, score });
    };
    for (let k = 1; k <= tokens.length; k++) {
      const roomTokens = tokens.slice(k);
      if (roomTokens.length > 1 || (roomTokens.length > 0 && !hasDigit(roomTokens[0]!))) continue;
      const room = roomTokens.length === 0 ? null : dartToUpperCase(roomTokens[0]!);
      this.matchNames(tokens.slice(0, k)).forEach((nameScore, buildingId) => {
        const known = this.buildings.get(buildingId)!.knownRooms;
        if (room === null) {
          offer(buildingId, null, nameScore);
        } else if (known.includes(room)) {
          offer(buildingId, room, nameScore + 0.1 > 1 ? 1 : nameScore + 0.1);
        } else {
          offer(buildingId, room, nameScore * (known.length > 0 ? 0.9 : 0.95));
          for (const fixed of known.filter((r) => oneEditApart(r, room))) {
            offer(buildingId, fixed, nameScore * 0.95);
          }
        }
      });
    }
    if (found.size === 0 && tokens.length === 1 && hasDigit(tokens[0]!)) {
      const room = dartToUpperCase(tokens[0]!);
      this.buildings.forEach((b, id) => {
        if (b.knownRooms.includes(room)) offer(id, room, 0.6);
      });
    }
    // A room the directory lists beats guesses at the same number in buildings with no room list.
    const listed = (b: string, r: string | null) => r !== null && this.buildings.get(b)!.knownRooms.includes(r);
    if ([...found.values()].some((v) => listed(v.buildingId, v.room))) {
      for (const [key, v] of [...found]) {
        if (v.room !== null && !listed(v.buildingId, v.room) && this.buildings.get(v.buildingId)!.knownRooms.length === 0) {
          found.delete(key);
        }
      }
    }
    const ranked = dartSort([...found.values()], (x, y) => {
      const byScore = compareNum(y.score, x.score);
      if (byScore !== 0) return byScore;
      const byName = compareStr(this.buildings.get(x.buildingId)!.name, this.buildings.get(y.buildingId)!.name);
      return byName !== 0 ? byName : compareStr(x.room ?? '', y.room ?? '');
    });
    return dartTake(ranked, limit).map((e) => this.hit(e.buildingId, e.room, e.score));
  }

  private matchNames(nameTokens: string[]): Map<string, number> {
    const scores = new Map<string, number>();
    const n = nameTokens.length;
    const joined = nameTokens.join(' ');
    this.searchNames.forEach((names, buildingId) => {
      for (const alias of names) {
        let score = 0;
        if (alias.length === n && sameTokens(alias, nameTokens)) {
          score = 1;
        } else if (n < alias.length && prefixTokens(nameTokens, alias)) {
          score = 0.9 - 0.03 * (alias.length - n);
        } else if (alias.length >= n) {
          const head = alias.slice(0, n);
          let digitsAgree = true;
          for (let i = 0; i < n; i++) {
            if (hasDigit(nameTokens[i]! + head[i]!) && nameTokens[i] !== head[i]) digitsAgree = false;
          }
          if (digitsAgree) {
            const ratio = similarity(joined, head.join(' '));
            if (ratio >= 0.8) score = 0.8 * ratio;
          }
        }
        if (score > (scores.get(buildingId) ?? 0)) scores.set(buildingId, score);
      }
    });
    return scores;
  }

  private hit(buildingId: string, room: string | null, score: number): SearchHit {
    const building = this.buildings.get(buildingId)!;
    const known = building.knownRooms;
    const point = room === null ? null : (building.roomPoints.get(room) ?? null);
    const spot = point?.point ?? building.centroid;
    let query: string | null = room === null ? building.name : null;
    if (room !== null) {
      for (const alias of [building.name, ...building.aliases]) {
        const text = `${alias} ${room}`;
        const resolved = this.resolve(text);
        if (resolved.buildingId === buildingId && resolved.room === room) {
          query = text;
          break;
        }
      }
    }
    return {
      buildingId,
      buildingName: building.name,
      room,
      roomKnown: known.length > 0 && room !== null ? known.includes(room) : null,
      floor: point?.level ?? null,
      point: spot,
      query: query ?? building.name,
      label: room === null ? building.name : `${building.name} ${room}`,
      score,
    };
  }
}

function sameTokens(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function prefixTokens(typed: readonly string[], alias: readonly string[]): boolean {
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] !== alias[i] && !(typed[i]!.length >= 3 && alias[i]!.startsWith(typed[i]!))) return false;
  }
  return true;
}
