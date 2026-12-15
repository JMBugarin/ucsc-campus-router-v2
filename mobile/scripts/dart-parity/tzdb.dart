// Writes src/lib/time/tzdb.gen.ts from the time zone database of the Dart `timezone` package the Flutter app
// uses (data/latest.dart), so Pacific times in the Expo app match the Flutter app's exactly.
// Run from mobile/scripts/dart-parity: dart pub get && dart run tzdb.dart > ../../src/lib/time/tzdb.gen.ts
import 'dart:convert';

import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

void main() {
  tz_data.initializeTimeZones();
  final names = tz.timeZoneDatabase.locations.keys.toList()..sort();
  final out = StringBuffer()
    ..writeln('// Output of scripts/dart-parity/tzdb.dart, package:timezone 0.11.2 (data/latest.dart). Do not edit.')
    ..writeln('// Each zone: [transition times in seconds since 1970 as deltas, zone index per transition, [offset seconds, isDst, abbreviation][]].')
    ..writeln('export type PackedZone = readonly [readonly number[], readonly number[], readonly (readonly [number, 0 | 1, string])[]];')
    ..writeln('export const packedZones: Readonly<Record<string, PackedZone>> = {');
  for (final name in names) {
    final l = tz.getLocation(name);
    var previous = 0;
    final deltas = <int>[];
    for (final at in l.transitionAt) {
      if (at % 1000 != 0) throw StateError('$name: $at is not whole seconds');
      deltas.add(at ~/ 1000 - previous);
      previous = at ~/ 1000;
    }
    final zones = [
      for (final z in l.zones)
        [z.offset.inSeconds, z.isDst ? 1 : 0, z.abbreviation],
    ];
    out.writeln('  ${jsonEncode(name)}: [${jsonEncode(deltas)}, ${jsonEncode(l.transitionZone)}, ${jsonEncode(zones)}],');
  }
  out.writeln('};');
  print(out.toString().trimRight());
}
