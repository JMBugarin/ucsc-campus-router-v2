import fixture from './dart-semantics.fixture.json';
import { dartDateTimeTryParse } from './date';
import { dartDoubleTryParse, dartIntTryParse, dartMod, dartRound, dartTrim, dartTrimLeft, dartTrimRight, doubleToString, truncDiv } from './num';
import { DartRandom } from './random';
import { compareNum, dartSort } from './sort';
import { getLocation, LocationNotFoundError } from '../time/zone';
import { TZDateTime } from '../time/tz-date-time';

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

  it('TZDateTime from a wall time and from an instant', () => {
    for (const zone of fixture.zones) {
      const location = getLocation(zone.name);
      for (const c of zone.fromWall) {
        const [y, mo, d, h, mi, s] = c.wall;
        const t = TZDateTime.of(location, y!, mo, d, h, mi, s);
        const label = `${zone.name} ${c.wall.join(',')}`;
        expect([label, t.millisecondsSinceEpoch]).toEqual([label, c.ms]);
        expect([label, [t.year, t.month, t.day, t.hour, t.minute, t.second, t.weekday]]).toEqual([label, c.fields]);
        expect([label, t.timeZoneOffset / 60000]).toEqual([label, c.offset]);
      }
      for (const c of zone.fromInstant) {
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

  it('knows the same zone names', () => {
    for (const name of fixture.unknownZones) expect(() => getLocation(name)).toThrow(LocationNotFoundError);
    expect(() => getLocation('America/New_York')).not.toThrow();
  });
});
