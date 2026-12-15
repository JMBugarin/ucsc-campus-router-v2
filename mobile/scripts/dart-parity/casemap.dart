// Writes src/lib/dart/case-map.gen.ts: the case mapping of the Dart VM's String.toLowerCase and toUpperCase.
// The VM maps each code point on its own (no SpecialCasing, no final sigma), so İ becomes i and ß stays ß.
// Run from mobile/scripts/dart-parity: dart run casemap.dart > ../../src/lib/dart/case-map.gen.ts
import 'dart:convert';
import 'dart:io';

/// Runs of [start, count, step, delta]: code points start, start + step, ... map to themselves plus delta.
List<int> runs(List<(int, int)> pairs) {
  final out = <int>[];
  var i = 0;
  while (i < pairs.length) {
    final (start, to) = pairs[i];
    final delta = to - start;
    var count = 1;
    var step = 0;
    if (i + 1 < pairs.length && pairs[i + 1].$2 - pairs[i + 1].$1 == delta) {
      step = pairs[i + 1].$1 - start;
      while (i + count < pairs.length &&
          pairs[i + count].$1 == start + count * step &&
          pairs[i + count].$2 - pairs[i + count].$1 == delta) {
        count++;
      }
    }
    out.addAll([start, count, count == 1 ? 1 : step, delta]);
    i += count;
  }
  return out;
}

void main() {
  final lower = <(int, int)>[];
  final upper = <(int, int)>[];
  for (var c = 0; c <= 0x10FFFF; c++) {
    if (c >= 0xD800 && c <= 0xDFFF) continue;
    final s = String.fromCharCode(c);
    for (final (mapped, into) in [(s.toLowerCase(), lower), (s.toUpperCase(), upper)]) {
      if (mapped == s) continue;
      final runes = mapped.runes.toList();
      if (runes.length != 1 || (runes[0] > 0xFFFF) != (c > 0xFFFF)) {
        throw StateError('U+${c.toRadixString(16)} does not map to one code point of the same width');
      }
      into.add((c, runes[0]));
    }
  }
  print('// Output of scripts/dart-parity/casemap.dart, Dart ${_version()}. Do not edit.');
  print('// Runs of [start, count, step, delta]: code points start, start + step, ... map to themselves plus delta.');
  print('export const lowerRuns: readonly number[] = ${jsonEncode(runs(lower))};');
  print('export const upperRuns: readonly number[] = ${jsonEncode(runs(upper))};');
}

String _version() => Platform.version.split(' ').first;
