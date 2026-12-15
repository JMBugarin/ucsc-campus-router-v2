// Writes src/lib/dart/dart-semantics.fixture.json: outputs of the Dart SDK and package:timezone that the
// TypeScript helpers must reproduce. Run from mobile/scripts/dart-parity:
// dart pub get && dart run semantics.dart > ../../src/lib/dart/dart-semantics.fixture.json
import 'dart:convert';
import 'dart:math';

import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

// Copied from app/lib/features/reminders/reminder_scheduler.dart, which imports Flutter plugins.
int notificationId(String key) {
  var hash = 0x811c9dc5; // FNV-1a
  for (final unit in key.codeUnits) {
    hash = ((hash ^ unit) * 0x01000193) & 0x7fffffff;
  }
  return hash;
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
  }));
}
