import fixture from './dart-semantics.fixture.json';
import { dartAddMicros, dartDateTimeParse, dartDateTimeTryParse, dartUtcMs, durationMicros } from './date';
import { ArgumentError, FormatException, IntegerDivisionByZeroException, UnsupportedError } from './errors';
import {
  dartDoubleTryParse,
  dartEncodeQueryComponent,
  dartIntParse,
  dartIntParseBig,
  dartIntTryParse,
  dartMod,
  dartRound,
  dartToInt,
  dartTrim,
  dartTrimLeft,
  dartTrimRight,
  doubleToString,
  truncDiv,
} from './num';
import { DartRandom } from './random';
import { compareNum, dartSort } from './sort';
import { dartSubstring, dartToLowerCase, dartToUpperCase } from './string';
import { getLocation, LocationNotFoundError, UTC } from '../time/zone';
import { TZDateTime } from '../time/tz-date-time';

type Thrown = { throws: string };

function errorName(e: unknown): string {
  if (e instanceof IntegerDivisionByZeroException) return 'IntegerDivisionByZeroException';
  if (e instanceof FormatException) return 'FormatException';
  if (e instanceof UnsupportedError) return 'UnsupportedError';
  if (e instanceof ArgumentError) return 'ArgumentError';
  if (e instanceof RangeError) return 'RangeError';
  return `unknown: ${String(e)}`;
}

/** [run]'s result through [show], or `{throws: <Dart error type>}`, the shape the fixture records. */
function outcome<T, R>(run: () => T, show: (v: T) => R): R | Thrown {
  try {
    return show(run());
  } catch (e) {
    return { throws: errorName(e) };
  }
}

const shown = <T>(run: () => T) => outcome(run, (v) => (v === null ? null : String(v)));

/** A recorded Dart int (a string, so 64-bit values stay exact) as the nearest double, the port's int. */
const asDouble = (v: string | null | Thrown) => (typeof v === 'string' ? Number(v) : v);
const units = (codeUnits: readonly number[]) => String.fromCharCode(...codeUnits);
const unitsOf = (s: string) => [...s].flatMap((ch) => [...Array(ch.length).keys()].map((i) => ch.charCodeAt(i)));

describe('Dart semantics, against outputs recorded from the Dart SDK', () => {
  it('List.sort orders ties the same way', () => {
    for (const { keys, order } of fixture.sorts) {
      const indexes = keys.map((_, i) => i);
      dartSort(indexes, (a, b) => compareNum(keys[a]!, keys[b]!));
      expect(indexes).toEqual(order);
    }
  });

  it('round, %, ~/ and double toString', () => {
    for (const [x, want] of fixture.rounds) expect(dartRound(x!)).toBe(want);
    for (const [a, b, mod, div] of fixture.mods) {
      expect(dartMod(a!, b!)).toBe(mod);
      expect(truncDiv(a!, b!)).toBe(div);
    }
    for (const [x, want] of fixture.doubles) expect(doubleToString(x as number)).toBe(want);
  });

  it('int.tryParse, double.tryParse and trim', () => {
    for (const [s, want] of fixture.intParses) expect([s, dartIntTryParse(s as string)]).toEqual([s, want]);
    for (const [s, want] of fixture.doubleParses) {
      const got = dartDoubleTryParse(s as string);
      expect([s, got === null ? null : doubleToString(got)]).toEqual([s, want]);
    }
    for (const [s, trimmed, left, right] of fixture.trims) {
      expect([dartTrim(s!), dartTrimLeft(s!), dartTrimRight(s!)]).toEqual([trimmed, left, right]);
    }
  });

  // The Dart package knows no daylight time after 2037. This app does, so pacific.test.ts covers those years.
  const listed = (c: { fields: number[] }) => c.fields[0]! <= 2037;

  it('TZDateTime from a wall time and from an instant', () => {
    for (const zone of fixture.zones) {
      const location = getLocation(zone.name);
      for (const c of zone.fromWall.filter(listed)) {
        const [y, mo, d, h, mi, s] = c.wall;
        const t = TZDateTime.of(location, y!, mo, d, h, mi, s);
        const label = `${zone.name} ${c.wall.join(',')}`;
        expect([label, t.millisecondsSinceEpoch]).toEqual([label, c.ms]);
        expect([label, [t.year, t.month, t.day, t.hour, t.minute, t.second, t.weekday]]).toEqual([label, c.fields]);
        expect([label, t.timeZoneOffset / 60000]).toEqual([label, c.offset]);
      }
      for (const c of zone.fromInstant.filter(listed)) {
        const t = TZDateTime.from(c.ms, location);
        const label = `${zone.name} ${c.ms}`;
        expect([label, [t.year, t.month, t.day, t.hour, t.minute, t.second, t.weekday]]).toEqual([label, c.fields]);
        expect([label, t.timeZoneOffset / 60000, t.timeZone.abbreviation]).toEqual([label, c.offset, c.abbreviation]);
      }
    }
  });

  it('Random(seed) draws the same numbers', () => {
    const maxes = [1, 2, 5, 14, 40, 300, 999, 1000, 1500, 2 ** 26, 2 ** 27, 0x7fffffff, 3];
    for (const { seed, ints, doubles } of fixture.randoms) {
      const r = new DartRandom(seed);
      expect([seed, maxes.map((max) => r.nextInt(max))]).toEqual([seed, ints]);
      expect([seed, doubles.map(() => r.nextDouble())]).toEqual([seed, doubles]);
    }
  });

  it('DateTime.tryParse', () => {
    for (const [text, ms, isUtc] of fixture.dateParses) {
      const got = dartDateTimeTryParse(text as string);
      expect([text, got?.ms ?? null, got?.isUtc ?? null]).toEqual([text, ms, isUtc]);
    }
  });

  it('toLowerCase and toUpperCase map each code point alone', () => {
    for (const [s, lower, upper] of fixture.caseSamples) {
      const text = units(s!);
      expect([s, unitsOf(dartToLowerCase(text)), unitsOf(dartToUpperCase(text))]).toEqual([s, lower, upper]);
    }
    let lowerChanged = 0;
    let upperChanged = 0;
    for (let c = 0; c <= 0x10ffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const ch = String.fromCodePoint(c);
      if (dartToLowerCase(ch) !== ch) lowerChanged++;
      if (dartToUpperCase(ch) !== ch) upperChanged++;
    }
    expect([lowerChanged, upperChanged]).toEqual(fixture.caseMapCounts);
  });

  it('int.parse holds to 64 bits, and the port keeps the nearest double', () => {
    for (const [s, want] of fixture.bigIntParses as [string, string | Thrown][]) {
      expect([s, shown(() => dartIntParseBig(s))]).toEqual([s, want]);
      expect([s, outcome(() => dartIntParse(s), (v) => v)]).toEqual([s, asDouble(want)]);
      expect([s, dartIntTryParse(s)]).toEqual([s, typeof want === 'string' ? Number(want) : null]);
    }
  });

  it('% and ~/ by zero, and on doubles', () => {
    for (const [label, want] of fixture.divisions as [string, string | Thrown][]) {
      const [a, op, b] = label.split(' ') as [string, string, string];
      const run = op === '%' ? () => dartMod(Number(a), Number(b)) : () => truncDiv(Number(a), Number(b));
      expect([label, outcome(run, (n) => n)]).toEqual([label, asDouble(want)]);
    }
  });

  it('round() and toInt() at the edges of the 64-bit range', () => {
    for (const [x, round, toInt] of fixture.roundsAndInts as [string, string | Thrown, string | Thrown][]) {
      const v = Number(x);
      expect([x, outcome(() => dartRound(v), (n) => n), outcome(() => dartToInt(v), (n) => n)]).toEqual([
        x,
        asDouble(round),
        asDouble(toInt),
      ]);
    }
  });

  it('substring throws outside the string', () => {
    for (const [s, start, end, want] of fixture.substrings as [number[], number, number | null, string | Thrown][]) {
      const got = outcome(
        () => dartSubstring(units(s), start, end ?? undefined),
        (v) => `[${unitsOf(v).join(', ')}]`,
      );
      expect([s, start, end, got]).toEqual([s, start, end, want]);
    }
  });

  it('Uri.encodeQueryComponent, lone surrogates included', () => {
    for (const [s, want] of fixture.queryComponents as [number[], string][]) {
      expect([s, dartEncodeQueryComponent(units(s))]).toEqual([s, want]);
    }
  });

  it('DateTime.parse at the ends of the range, to the millisecond', () => {
    for (const [text, ms] of fixture.dateEdges as [string, string | Thrown][]) {
      expect([text, outcome(() => dartDateTimeParse(text).ms, (v) => v)]).toEqual([text, asDouble(ms)]);
      expect([text, dartDateTimeTryParse(text)?.ms ?? null]).toEqual([text, typeof ms === 'string' ? Number(ms) : null]);
    }
  });

  it('DateTime.utc carries fields over and throws outside the range', () => {
    for (const [fields, want] of fixture.utcConstructs as [number[], string | Thrown][]) {
      const [y, ...rest] = fields as [number, ...number[]];
      expect([fields, outcome(() => dartUtcMs(y, ...rest), (v) => v)]).toEqual([fields, asDouble(want)]);
    }
  });

  it('UTC is Etc/UTC, and TZDateTime keeps to the DateTime range', () => {
    const z = fixture.utcZone;
    const max = 8_640_000_000_000_000;
    expect({
      name: UTC.name,
      sameLocation: UTC.name === getLocation('Etc/UTC').name,
      sameTime: TZDateTime.from(dartUtcMs(2026, 10, 12), UTC).equals(TZDateTime.of(getLocation('Etc/UTC'), 2026, 10, 12)),
      abbreviation: TZDateTime.from(dartUtcMs(2026), UTC).timeZone.abbreviation,
      pastMax: outcome(() => TZDateTime.from(max + 1, UTC).millisecondsSinceEpoch, (v) => v),
      atMax: outcome(() => TZDateTime.from(max, UTC).millisecondsSinceEpoch, (v) => v),
      addPastMax: outcome(() => TZDateTime.from(max, UTC).add(1).millisecondsSinceEpoch, (v) => v),
      pastMin: outcome(() => TZDateTime.from(-max - 1, UTC).millisecondsSinceEpoch, (v) => v),
      pacificPastMax: outcome(() => TZDateTime.from(max + 1, getLocation('America/Los_Angeles')).millisecondsSinceEpoch, (v) => v),
    }).toEqual({ ...z, atMax: asDouble(z.atMax) });
  });

  it('knows the same zone names', () => {
    for (const name of fixture.unknownZones) expect(() => getLocation(name)).toThrow(LocationNotFoundError);
    expect(() => getLocation('America/New_York')).not.toThrow();
  });

  it('a time in a zone whose local time leaves the range throws, also after add', () => {
    for (const [zone, ms, addMs, want] of fixture.tzEdges as [string, number, number, string | Thrown][]) {
      const got = outcome(
        () => TZDateTime.from(ms, getLocation(zone)).add(addMs),
        (t) => `${t.millisecondsSinceEpoch} ${t.year}-${t.month}-${t.day} ${t.hour}:${t.minute}`,
      );
      const daylight = want === '8640000000000000 275760-9-12 16:0' ? '8640000000000000 275760-9-12 17:0' : want;
      expect([zone, ms, addMs, got]).toEqual([zone, ms, addMs, daylight]);
    }
  });

  it('DateTime.add wraps the duration at 64 bits, then checks the range', () => {
    for (const [ms, addMs, want] of fixture.durationAdds as [number, string, string | Thrown][]) {
      const got = outcome(() => dartAddMicros(ms, durationMicros(Number(addMs))), (n) => n);
      expect([ms, addMs, got]).toEqual([ms, addMs, asDouble(want)]);
    }
  });
});
