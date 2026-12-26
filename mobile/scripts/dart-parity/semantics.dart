// Writes src/lib/dart/dart-semantics.fixture.json: outputs of the Dart SDK and package:timezone that the
// TypeScript helpers must reproduce. Run from mobile/scripts/dart-parity:
// dart pub get && dart run semantics.dart > ../../src/lib/dart/dart-semantics.fixture.json
import 'dart:convert';
import 'dart:math';

import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

// Copied from the Flutter app's reminder_scheduler.dart (tag baseline/flutter-app), which imports plugins.
int notificationId(String key) {
  var hash = 0x811c9dc5; // FNV-1a
  for (final unit in key.codeUnits) {
    hash = ((hash ^ unit) * 0x01000193) & 0x7fffffff;
  }
  return hash;
}

String _errorName(Object e) {
  if (e is IntegerDivisionByZeroException) return 'IntegerDivisionByZeroException';
  if (e is RangeError) return 'RangeError';
  if (e is ArgumentError) return 'ArgumentError';
  if (e is FormatException) return 'FormatException';
  if (e is UnsupportedError) return 'UnsupportedError';
  if (e is TypeError) return 'TypeError';
  return e.runtimeType.toString();
}

/// [run]'s result as a string (ints past 2^53 stay exact), or `{"throws": <error type>}`.
Object? _outcome(Object? Function() run) {
  try {
    final v = run();
    return v == null ? null : v.toString();
  } catch (e) {
    return {'throws': _errorName(e)};
  }
}

void main() {
  tz_data.initializeTimeZones();
  final random = Random(7);
  final sorts = <Map<String, Object>>[];
  for (final size in [0, 1, 2, 5, 32, 33, 34, 35, 40, 64, 100, 257, 1000]) {
    for (final spread in [1, 3, 10, 1000]) {
      final keys = [for (var i = 0; i < size; i++) random.nextInt(spread)];
      final indexes = [for (var i = 0; i < size; i++) i]
        ..sort((a, b) => keys[a].compareTo(keys[b]));
      sorts.add({'keys': keys, 'order': indexes});
    }
  }
  final rounds = [
    for (final x in [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 59.6, 0.2, 2.4999999, 1e-9, -1e-9, 12.5, -12.5])
      [x, x.round()],
  ];
  final mods = [
    for (final a in [-7, -1, 0, 1, 7, -60, 61])
      for (final b in [3, 60, 7]) [a, b, a % b, a ~/ b],
  ];
  final doubles = [
    for (final x in [37.0, 0.5, 1e21, 1e-7, 123456789.0, 36.9951, -122.0585, 0.1 + 0.2, 100.0, 1.0e20])
      [x, x.toString()],
  ];
  final intParses = [
    for (final s in [' 8', '8 ', '0x10', '0X1f', '+5', '-0', '08', '\u0661\u0662', '1_000', '', ' ', '\u00a012', '\u200b12', '12\n', '-0x10', '1e3', '1.0', '\u008512\u180e'])
      [s, int.tryParse(s)],
  ];
  final doubleParses = [
    for (final s in [' 8', '1e3', '.5', '5.', 'Infinity', '-Infinity', '0x10', '1,5', '+.5e-2', '', '1e', 'infinity', '\u00852.5'])
      [s, double.tryParse(s)?.toString()],
  ];
  final trims = [
    for (final s in [' a ', '\u0085a\u180e', '\u200ba', '\ufeffa\u3000', '\t\na\r\n'])
      [s, s.trim(), s.trimLeft(), s.trimRight()],
  ];
  final zones = <Map<String, Object>>[];
  for (final name in ['America/Los_Angeles', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Pacific/Kiritimati']) {
    final loc = tz.getLocation(name);
    final walls = <List<int>>[
      [2026, 3, 8, 1, 59, 0], [2026, 3, 8, 2, 0, 0], [2026, 3, 8, 2, 30, 0], [2026, 3, 8, 3, 0, 0],
      [2026, 11, 1, 0, 59, 0], [2026, 11, 1, 1, 0, 0], [2026, 11, 1, 1, 30, 0], [2026, 11, 1, 2, 0, 0],
      [2027, 3, 14, 2, 30, 0], [2027, 11, 7, 1, 30, 0], [2026, 10, 12, 24, 30, 0], [2026, 12, 31, 25, 0, 0],
      [2026, 2, 30, 9, 0, 0], [2026, 13, 1, 0, 0, 0], [2026, 1, 0, 0, 0, 0], [2026, 6, 1, 9, 0, 60],
      [2038, 7, 1, 12, 0, 0], [2050, 1, 1, 12, 0, 0], [2000, 4, 2, 2, 30, 0], [1999, 10, 31, 1, 30, 0],
      [2026, 3, 29, 1, 30, 0], [2026, 10, 25, 1, 30, 0],
    ];
    final fromWall = [
      for (final w in walls)
        () {
          final t = tz.TZDateTime(loc, w[0], w[1], w[2], w[3], w[4], w[5]);
          return {'wall': w, 'ms': t.millisecondsSinceEpoch, 'fields': [t.year, t.month, t.day, t.hour, t.minute, t.second, t.weekday], 'offset': t.timeZoneOffset.inMinutes};
        }(),
    ];
    final instants = [
      for (var ms = DateTime.utc(2026, 3, 8, 9).millisecondsSinceEpoch; ms < DateTime.utc(2026, 3, 8, 12).millisecondsSinceEpoch; ms += 15 * 60000) ms,
      for (var ms = DateTime.utc(2026, 11, 1, 7).millisecondsSinceEpoch; ms < DateTime.utc(2026, 11, 1, 11).millisecondsSinceEpoch; ms += 15 * 60000) ms,
      DateTime.utc(2040, 7, 1).millisecondsSinceEpoch,
      DateTime.utc(1969, 7, 1).millisecondsSinceEpoch,
      -1,
      0,
    ];
    final fromInstant = [
      for (final ms in instants)
        () {
          final t = tz.TZDateTime.fromMillisecondsSinceEpoch(loc, ms);
          return {'ms': ms, 'fields': [t.year, t.month, t.day, t.hour, t.minute, t.second, t.weekday], 'offset': t.timeZoneOffset.inMinutes, 'abbreviation': t.timeZoneName};
        }(),
    ];
    zones.add({'name': name, 'fromWall': fromWall, 'fromInstant': fromInstant});
  }
  final randoms = [
    for (final seed in [0, 7, 42, -3, 1 << 40])
      () {
        final r = Random(seed);
        return {
          'seed': seed,
          'ints': [for (final max in [1, 2, 5, 14, 40, 300, 999, 1000, 1500, 1 << 26, 1 << 27, 0x7fffffff, 3]) r.nextInt(max)],
          'doubles': [for (var i = 0; i < 4; i++) r.nextDouble()],
        };
      }(),
  ];
  final dateParses = [
    for (final s in [
      '2026-09-24T00:00:00Z', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', '2026-00-00T00:00:00Z',
      'T00:00:00Z', '20260924T00:00:00Z', '2026-9-24T00:00:00Z', '+2026-09-24T00:00:00Z', '-0001-01-01T00:00:00Z',
      '2026-09-24 T00:00:00Z', '275760-09-13T00:00:00Z', '275760-09-14T00:00:00Z', '2026-09-24T24:30:00Z',
      ' 2026-09-24T00:00:00Z', '2026-09-24T00:00:00z', '2026-09-24T00:00:00+05:30', '0026-09-24T00:00:00Z',
      '2026-10-12T08:00:00-07:00', '2026-10-12T08:00:00.1234567-07:00', '٢026-09-24T00:00:00Z',
    ])
      [s, DateTime.tryParse(s)?.millisecondsSinceEpoch, DateTime.tryParse(s)?.isUtc],
  ];
  final notificationIds = [
    for (final k in ['', 'a', 'b', '2026-10-12T14:40:00-07:00|class', 'x' * 500, '\u00e9\u{1F600}', '\uffff\u0000'])
      [k, notificationId(k)],
  ];
  final caseSamples = [
    for (final s in ['FRİDAY', 'ONLİNE', 'ΑΣ ΑΣΑ Σ', 'straße', 'ŉ', 'ǅ', 'ﬀ', '\u212a', 'ẞ', '\u{10400}x', 'a\ud800b', 'a\udc00', 'İstanbul', 'ΐ', 'Σ', 'ß', 'ﬁ 1', 'Ⅻ', 'ⓐ', '\u0130\u0307'])
      [s.codeUnits, s.toLowerCase().codeUnits, s.toUpperCase().codeUnits],
  ];
  var lowerChanged = 0, upperChanged = 0;
  for (var c = 0; c <= 0x10ffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    final ch = String.fromCharCode(c);
    if (ch.toLowerCase() != ch) lowerChanged++;
    if (ch.toUpperCase() != ch) upperChanged++;
  }
  final bigIntParses = [
    for (final s in [
      '9223372036854775807', '9223372036854775808', '-9223372036854775808', '-9223372036854775809',
      '0x7fffffffffffffff', '0x8000000000000000', '0xffffffffffffffff', '0x10000000000000000',
      '-0x8000000000000000', '-0x8000000000000001', '-0xffffffffffffffff', '9007199254740993',
      '00000000000000000000000000000000001', '0x0000000000000000000000000000001', '1234567890123456',
      '123456789012345', '0x1234567890abc', '0x1234567890abcd', '+9223372036854775807', '99999999999999999999',
    ])
      [s, _outcome(() => int.parse(s))],
  ];
  final divisions = [
    for (final (label, run) in <(String, Object? Function())>[
      ('7 % 0', () => 7 % 0),
      ('-7 % 0', () => -7 % 0),
      ('0 % 0', () => 0 % 0),
      ('7 ~/ 0', () => 7 ~/ 0),
      ('0 ~/ 0', () => 0 ~/ 0),
      ('7.5 % 0', () => 7.5 % 0),
      ('7.5 ~/ 0', () => 7.5 ~/ 0),
      ('-7 % 3', () => -7 % 3),
      ('7 % -3', () => 7 % -3),
      ('-7 ~/ 3', () => -7 ~/ 3),
      ('7 ~/ -3', () => 7 ~/ -3),
      ('7.5 ~/ 2', () => 7.5 ~/ 2),
      ('-7.5 % 2', () => -7.5 % 2),
      ('-9223372036854775808 ~/ -1', () => int.parse('-9223372036854775808') ~/ -1),
      ('9223372036854775807 ~/ -1', () => int.parse('9223372036854775807') ~/ -1),
    ])
      [label, _outcome(run)],
  ];
  final roundsAndInts = [
    for (final x in [1e20, -1e20, 9.223372036854776e18, -9.223372036854776e18, double.infinity, double.negativeInfinity, double.nan, -0.5, 0.49999999999999994, 4503599627370497.0, -0.0, -1e-300, 2.5, -2.5, 9007199254740993.0])
      [x.toString(), _outcome(() => x.round()), _outcome(() => x.toInt())],
  ];
  final substrings = [
    for (final (s, start, end) in <(String, int, int?)>[('abc', 0, 8), ('abc', 2, 1), ('abc', -1, 2), ('abc', 1, null), ('abc', 3, 3), ('abc', 4, null), ('', 0, 0), ('abc', 0, -1), ('\u{1F600}', 1, null)])
      [s.codeUnits, start, end, _outcome(() => s.substring(start, end).codeUnits.toString())],
  ];
  final queryComponents = [
    for (final s in ['a\ud800b', '\udc00', 'a b+c', 'é', '\u{1F600}', "~*'()!-._", '\ud83d\ude00\ud83d', '&=?/#'])
      [s.codeUnits, Uri.encodeQueryComponent(s)],
  ];
  final dateEdges = [
    for (final s in [
      '275760-09-13T00:00:00.000001Z', '275760-09-14T00:00:00+24:00', '1969-12-31T23:59:59.9995Z',
      '-271821-04-20T00:00:00Z', '-271821-04-19T23:59:59.999999Z', '-271821-04-20T00:00:00.000001Z',
      '-271821-04-19T00:00:00Z', '275760-09-13T00:00:00.001Z', '-271821-04-20T00:00:00-24:00',
      '275760-09-12T23:59:59.999999Z', '1969-12-31T23:59:59.0005Z', '1970-01-01T00:00:00.0009999Z',
      '-0001-12-31T23:59:59.9999995Z', '2026-10-12T08:00:00.999999999-07:00', '999999-12-31T00:00:00Z',
      '-999999-01-01T00:00:00Z', '+300000-01-01T00:00:00Z', '-300000-01-01T00:00:00.000001Z',
    ])
      [s, _outcome(() => DateTime.parse(s).millisecondsSinceEpoch), _outcome(() => DateTime.parse(s).microsecondsSinceEpoch)],
  ];
  final utcConstructs = [
    for (final f in <List<int>>[
      [275760, 9, 13], [275760, 9, 13, 0, 0, 0, 1], [-271821, 4, 20], [-271821, 4, 19, 23, 59, 59, 999],
      [2026, 13, 1], [2026, 1, 0], [2026, 2, 29], [2026, 10, 12, 24, 30], [275760, 9, 12, 48], [2026, -11, 1],
      [-271821, 4, 20, 0, 0, 0, -1], [1970, 1, 1, 0, 0, 0, -1], [999999, 12, 31], [-999999, 1, 1], [300000, 1, 1],
      [2026, 1, 1, 0, 0, 0, 9000000000000000], [1970, 1, 106751991167301],
    ])
      [f, _outcome(() => DateTime.utc(f[0], f.length > 1 ? f[1] : 1, f.length > 2 ? f[2] : 1, f.length > 3 ? f[3] : 0, f.length > 4 ? f[4] : 0, f.length > 5 ? f[5] : 0, f.length > 6 ? f[6] : 0).millisecondsSinceEpoch)],
  ];
  final utcZone = {
    'name': tz.UTC.name,
    'sameLocation': tz.UTC == tz.getLocation('Etc/UTC'),
    'sameTime': tz.TZDateTime.utc(2026, 10, 12) == tz.TZDateTime(tz.getLocation('Etc/UTC'), 2026, 10, 12),
    'abbreviation': tz.TZDateTime.utc(2026).timeZoneName,
    'pastMax': _outcome(() => tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, 8640000000000001).millisecondsSinceEpoch),
    'atMax': _outcome(() => tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, 8640000000000000).millisecondsSinceEpoch),
    'addPastMax': _outcome(() => tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, 8640000000000000).add(const Duration(milliseconds: 1)).millisecondsSinceEpoch),
    'pastMin': _outcome(() => tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, -8640000000000001).millisecondsSinceEpoch),
    'pacificPastMax': _outcome(() => tz.TZDateTime.fromMillisecondsSinceEpoch(tz.getLocation('America/Los_Angeles'), 8640000000000001).millisecondsSinceEpoch),
  };
  final tzEdges = [
    for (final (zone, ms, addMs) in <(String, int, int)>[
      ('America/Los_Angeles', -8640000000000000, 0),
      ('America/Los_Angeles', -8639999971200000, 0),
      ('America/Los_Angeles', -8639999971200000, -1),
      ('America/Los_Angeles', 8640000000000000, 0),
      ('Pacific/Kiritimati', 8640000000000000, 0),
      ('Pacific/Kiritimati', 8639999949600000, 0),
      ('Pacific/Kiritimati', 8639999949600000, 1),
      ('Pacific/Kiritimati', 8639999949600001, -1),
      ('Etc/UTC', 8640000000000000, 0),
    ])
      [zone, ms, addMs, _outcome(() {
        final t = tz.TZDateTime.fromMillisecondsSinceEpoch(tz.getLocation(zone), ms).add(Duration(milliseconds: addMs));
        return '${t.millisecondsSinceEpoch} ${t.year}-${t.month}-${t.day} ${t.hour}:${t.minute}';
      })],
  ];
  final durationAdds = [
    for (final (ms, addMs) in <(int, String)>[
      (0, '8640000000000000'), (0, '8640000000000001'), (0, '9223372036854775807'), (10, '-9223372036854775808'),
      (8640000000000000, '1'), (-8640000000000000, '-1'), (0, '9223372036854776'), (0, '9200000000000000000'),
      (0, '-9200000000000000000'), (1791820800000, '600000'),
    ])
      [ms, addMs, _outcome(() => DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true).add(Duration(milliseconds: int.parse(addMs))).millisecondsSinceEpoch)],
  ];
  final names = tz.timeZoneDatabase.locations.keys.toList()..sort();
  print(const JsonEncoder.withIndent(null).convert({
    'sorts': sorts,
    'rounds': rounds,
    'mods': mods,
    'doubles': doubles,
    'intParses': intParses,
    'doubleParses': doubleParses,
    'trims': trims,
    'randoms': randoms,
    'dateParses': dateParses,
    'notificationIds': notificationIds,
    'zones': zones,
    'zoneNameCount': names.length,
    'unknownZones': [for (final n in ['US/Pacific', 'Mars/Olympus', 'Pacific Standard Time', 'PST8PDT', 'UTC', 'Etc/UTC', 'GMT']) if (!names.contains(n)) n],
    'caseSamples': caseSamples,
    'caseMapCounts': [lowerChanged, upperChanged],
    'bigIntParses': bigIntParses,
    'divisions': divisions,
    'roundsAndInts': roundsAndInts,
    'substrings': substrings,
    'queryComponents': queryComponents,
    'dateEdges': dateEdges,
    'utcConstructs': utcConstructs,
    'utcZone': utcZone,
    'tzEdges': tzEdges,
    'durationAdds': durationAdds,
  }));
}
