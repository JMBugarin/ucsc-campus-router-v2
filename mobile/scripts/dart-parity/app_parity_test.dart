// Writes src/test/fixtures/dart-app-parity.json: what the Flutter app's own code returns, or which error it throws,
// for edge inputs the Expo port must treat the same way. Run from app/ (it needs the app's packages):
// flutter test ../mobile/scripts/dart-parity/app_parity_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:classmap/campus/campus.dart';
import 'package:classmap/campus/campus_data.dart';
import 'package:classmap/campus/geo_point.dart';
import 'package:classmap/campus/housing.dart';
import 'package:classmap/campus/terms.dart';
import 'package:classmap/features/activity/activity.dart';
import 'package:classmap/features/reminders/reminder.dart';
import 'package:classmap/features/reminders/reminder_planner.dart';
import 'package:classmap/features/reminders/reminder_scheduler.dart';
import 'package:classmap/features/reminders/reminder_sync.dart';
import 'package:classmap/features/schedule/import/ics.dart';
import 'package:classmap/features/schedule/meeting.dart';
import 'package:classmap/features/schedule/ocr/recognized_text.dart';
import 'package:classmap/features/schedule/ocr/schedule_parser.dart';
import 'package:classmap/features/schedule/review/class_draft.dart';
import 'package:classmap/features/search/place.dart';
import 'package:classmap/features/today/day_plan.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../app/test/ocr_pages.dart';

const out = '../mobile/src/test/fixtures/dart-app-parity.json';

String errorName(Object e) {
  if (e is TypeError) return 'TypeError';
  if (e is IntegerDivisionByZeroException) return 'IntegerDivisionByZeroException';
  if (e is RangeError) return 'RangeError';
  if (e is ArgumentError) return 'ArgumentError';
  if (e is FormatException) return 'FormatException';
  if (e is UnsupportedError) return 'UnsupportedError';
  if (e is StateError) return 'StateError';
  return e.runtimeType.toString();
}

/// [run]'s result, or `{"throws": <error name>}`.
Object? outcome(Object? Function() run) {
  try {
    return run();
  } catch (e) {
    return {'throws': errorName(e)};
  }
}

Future<Object?> asyncOutcome(Future<Object?> Function() run) async {
  try {
    return await run();
  } catch (e) {
    return {'throws': errorName(e)};
  }
}

List<Map<String, Object?>> cases(List<String> inputs, Object? Function(String) run) => [
  for (final input in inputs) {'input': input, 'out': outcome(() => run(input))},
];

Map<String, Object?> json(String text) => jsonDecode(text) as Map<String, dynamic>;

class _NoScheduler implements ReminderScheduler {
  @override
  Future<bool> requestPermission() async => true;
  @override
  Future<void> show(Reminder reminder) async {}
  @override
  Future<void> schedule(Reminder reminder, DateTime at) async {}
  @override
  Future<void> cancel(String key) async {}
}

class _Recorder implements ReminderScheduler {
  final calls = <List<Object?>>[];
  @override
  Future<bool> requestPermission() async => true;
  @override
  Future<void> show(Reminder reminder) async => calls.add(['show', reminder.key]);
  @override
  Future<void> schedule(Reminder reminder, DateTime at) async =>
      calls.add(['schedule', reminder.key, at.millisecondsSinceEpoch]);
  @override
  Future<void> cancel(String key) async => calls.add(['cancel', key]);
}

String data(String name) => File('assets/data/$name.json').readAsStringSync();

void main() {
  test('records the Flutter app outputs', () async {
    final campus = campusFromJson(
      buildings: data('buildings'),
      rooms: data('rooms'),
      aliases: data('search_aliases'),
      floors: data('floors'),
    );
    final housing = HousingIndex(housingFromJson(data('housing')));

    final meetings = cases([
      '{}',
      '{"course":null,"title":null,"days":null,"skip_dates":null}',
      '{"course":"XYZ 10","days":[0,2,4],"start":"14:40","end":"15:45","skip_dates":["2026-10-12"]}',
      '{"days":[1.5,2]}',
      '{"days":[null]}',
      '{"days":["1"]}',
      '{"days":{}}',
      '{"days":[1e400]}',
      '{"skip_dates":"2026-10-12"}',
      '{"skip_dates":[1]}',
      '{"course":7}',
      '{"location":true}',
      '{"start":["14:40"]}',
    ], (t) => Meeting.fromJson(json(t)).toJson());

    Map<String, Object?> info(LocationInfo l) => {'kind': l.kind, 'building_name': l.buildingName, 'room_known': l.roomKnown};
    final locationInfos = cases([
      '{}',
      '{"kind":"building","building_name":"Kresge","room_known":true}',
      '{"kind":null,"room_known":null}',
      '{"room_known":"false"}',
      '{"kind":3}',
      '{"building_name":["x"]}',
    ], (t) => info(LocationInfo.fromJson(json(t))));

    final importResults = cases([
      '{}',
      '{"meetings":[{"course":"A"}]}',
      '{"notes":["a","b"],"locations":[{"kind":"online"}]}',
      '{"notes":[1]}',
      '{"meetings":{}}',
      '{"meetings":[[]]}',
      '{"locations":[{"room_known":0}]}',
    ], (t) {
      final r = ImportResult.fromJson(json(t));
      return {
        'meetings': [for (final m in r.meetings) m.toJson()],
        'notes': r.notes,
        'locations': [for (final l in r.locations) info(l)],
      };
    });

    List<double>? point(GeoPoint? p) => p == null ? null : [p.lat, p.lon];
    final buildings = cases([
      '{"id":"x","name":"X"}',
      '{"name":"X"}',
      '{"id":"x","name":7}',
      '{"id":"x","name":"X","osm_name":"O","aliases":["a"],"exact_names":{"A":"101"},"known_rooms":["101"],'
          '"room_points":{"101":{"lat":1,"lon":2,"level":"1"}},"centroid":{"lat":3,"lon":4},'
          '"entrances":[{"lat":5,"lon":6,"kind":"main"},{"lat":7,"lon":8}]}',
      '{"id":"x","name":"X","centroid":[1,2]}',
      '{"id":"x","name":"X","centroid":{"lat":1}}',
      '{"id":"x","name":"X","entrances":[[1,2]]}',
      '{"id":"x","name":"X","entrances":[{"lat":1,"lon":2,"kind":3}]}',
      '{"id":"x","name":"X","room_points":{"101":{"lat":1}}}',
      '{"id":"x","name":"X","room_points":{"101":[1,2]}}',
      '{"id":"x","name":"X","exact_names":{"A":1}}',
      '{"id":"x","name":"X","aliases":"a"}',
      '{"id":"x","name":"X","known_rooms":[1]}',
    ], (t) {
      final b = Building.fromJson(json(t));
      return {
        'id': b.id,
        'name': b.name,
        'osmName': b.osmName,
        'aliases': b.aliases,
        'exactNames': b.exactNames,
        'knownRooms': b.knownRooms,
        'roomPoints': {for (final e in b.roomPoints.entries) e.key: [e.value.lat, e.value.lon, e.value.level]},
        'centroid': point(b.centroid),
        'entrances': [for (final e in b.entrances) [e.point.lat, e.point.lon, e.kind]],
      };
    });

    final floors = cases([
      '{}',
      '{"rooms":{"x:1":{"floor":"2","where":"up","source":"s"}},"sources":{"s":{"name":"N","url":"U"}}}',
      '{"rooms":{"x:1":{"floor":2}}}',
      '{"rooms":{"x:1":{"floor":"2","source":5}},"sources":{"5":{"name":"N"}}}',
      '{"rooms":{"x:1":{"floor":"2","source":"s"}},"sources":{"s":"oops"}}',
      '{"rooms":{"x:1":{"floor":"2","source":"t"}},"sources":{"s":{"name":"N"}}}',
      '{"rooms":{"x:1":["2"]}}',
      '{"rooms":[]}',
    ], (t) => {for (final e in floorsFromJson(t).entries) e.key: [e.value.label, e.value.where, e.value.sourceName, e.value.sourceUrl]});

    const placeBase = '"building_id":"a","building_name":"A","label":"A 1","query":"A 1"';
    final places = cases([
      '{$placeBase}',
      '{$placeBase,"room":"1","room_known":true,"floor":"2","point":{"lat":37,"lon":-122}}',
      '{$placeBase,"point":{"lat":37}}',
      '{$placeBase,"room_known":"yes"}',
      '{$placeBase,"point":[37,-122]}',
      '{"building_id":"a","building_name":"A","label":"A 1"}',
    ], (t) {
      final p = Place.fromJson(json(t));
      return [p.buildingId, p.buildingName, p.label, p.query, p.room, p.roomKnown, p.floor, point(p.point)];
    });

    final housings = cases([
      '{"buildings":[]}',
      '{"buildings":[{"id":"h","name":"H","area":"A","lat":1,"lon":2,"short":"S","known_as":"K","aliases":["a"]}]}',
      '{"buildings":[{"id":"h","name":"H","area":"A","lat":1}]}',
      '{"buildings":[{"id":"h","name":"H","area":"A","lat":1,"lon":2,"aliases":[1]}]}',
      '{"buildings":{}}',
      '{}',
    ], (t) => [
      for (final h in housingFromJson(t)) [h.id, h.name, h.area, h.point.lat, h.point.lon, h.short, h.knownAs, h.aliases],
    ]);

    final terms = cases([
      '{}',
      '{"terms":[{"name":null,"start":"b","end":"c"},{"start":"a","end":"b","holidays":["x"]}]}',
      '{"terms":[{"start":"2026-01-01"}]}',
      '{"terms":[{"start":"a","end":"b","holidays":[1]}]}',
      '{"terms":{}}',
    ], (t) => [for (final term in termsFromJson(json(t))) [term.name, term.start, term.end, term.holidays]]);

    Map<String, Object?> ocr(String name, OcrPage page) {
      final reading = jsonDecode(jsonEncode(page.build().toJson()));
      final parsed = parseSchedule(RecognizedText.fromJson(reading));
      return {
        'name': name,
        'reading': reading,
        'rows': [
          for (final r in parsed.rows)
            {
              'course': r.course,
              'component': r.component,
              'days': r.days,
              'start': r.start,
              'end': r.end,
              'location': r.location,
              'confidence': r.confidence,
              'reasons': r.reasons,
              'needsReview': r.needsReview,
            },
        ],
        'notes': parsed.notes,
      };
    }

    OcrPage row(String days, String room) =>
        OcrPage().cells(100, {40: 'ART 20', 250: days, 520: '1:20 PM - 2:25 PM', 900: room});
    final ocrs = [
      ocr('dotted capital I in a day name', row('FRİDAY', 'BE 152')),
      ocr('dotted capital I in online', row('MWF', 'ONLİNE')),
      ocr('dotless i in a day name', row('Frıday', 'BE 152')),
      ocr('final sigma and sharp s', row('MWF', 'Σtraße 1')),
      ocr('plain capitals', row('FRIDAY', 'ONLINE')),
      ocr('Greek capital Mu for M', row('ΜWF', 'BE 152')),
    ];

    final resolves = cases([
      'ONLİNE',
      'online',
      'KRESGE ACAD 3201',
      'Kresge Acad 3201',
      'İ',
      'Σ',
      'BE 152ß',
      'ﬁ 1',
      'Baskin Engr 156',
    ], (t) {
      final r = campus.resolve(t);
      return [r.kind, r.buildingId, r.room];
    });
    final normals = cases(['ÉCOLE İSTANBUL', 'ΑΣ ΑΣΑ Σ', 'straße', 'ǅ', 'K', '\u{10400}x'], normalize);

    const noEnd = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:ABC 5 Lecture\r\nLOCATION:Cowell Acad 113\r\n';
    String ics(String lines) => '$noEnd$lines\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    final calendars = cases([
      ics('DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=9223372036854775808'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=9223372036854775807'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=9007199254740993'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=0x10'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT9223372036854775808H\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT9223372036854775807H\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT2562047788H\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:P1W\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:-PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT50M\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY;INTERVAL=01'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT17690427566687460S'),
      ics('DTSTART:20261012T090000\r\nDURATION:PT9000000000000S'),
      ics('DTSTART:20261012T090000\r\nDURATION:-PT17690427566687460S'),
    ], (t) {
      final r = parseIcs(t);
      return {'meetings': [for (final m in r.meetings) m.toJson()], 'notes': r.notes};
    });

    const weekly = 'DTSTART:20261012T090000\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY';
    final termEnds = cases(
      ['2026-12-11', '20261211', '2026-10-01', '2026', '2026-02-30', '2026-13-01', '2026-1-1', 'abcd-ef-gh'],
      (end) {
        final r = parseIcs(ics(weekly), term: Term(name: 'Fall', start: '2026-09-01', end: end));
        return {'meetings': [for (final m in r.meetings) m.toJson()], 'notes': r.notes};
      },
    );

    const xBuilding = '{"buildings":[{"id":"x","name":"X"}]}';
    String files(String buildings, [String? rooms]) => jsonEncode({'buildings': buildings, 'rooms': rooms});
    String override(String o) => files(xBuilding, '{"overrides":{"x:1":$o}}');
    Object? guide(RoomGuide? g) => g == null
        ? null
        : [g.checked, g.source, g.url, g.cite, g.access, g.doorLabel, g.wing, g.note, g.steps, g.stepFree, g.elevator];
    final campusFiles = cases([
      override(
        '{"checked":"2026-01-01","source":"map","url":"u","cite":"c","access":"a",'
        '"entrance":{"lat":37,"lon":-122,"label":"Main door"},"wing":"w","note":"n","steps":["Go up"],'
        '"step_free":true,"elevator":"e","floor":"2"}',
      ),
      override('{"checked":"x","steps":"up"}'),
      override('{"entrance":{"lat":37}}'),
      override('{"floor":2}'),
      override('true'),
      override('{"checked":"x","steps":[1]}'),
      override('{"steps":[1]}'),
      override('{"checked":"x","step_free":"yes"}'),
      override('{"checked":"x","entrance":{"lat":1,"lon":2,"label":5}}'),
      override('{"checked":5,"entrance":[1,2]}'),
      override('{"note":7}'),
      files('{'),
      files(xBuilding, '['),
      files(xBuilding, '{"overrides":[]}'),
      files('{"buildings":[{"id":"x","name":"X"},{"id":"x","name":"Y"}]}'),
      files('{"buildings":[{"id":"a","name":"İn"},{"id":"b","name":"in"}]}'),
    ], (t) {
      final f = json(t);
      final c = campusFromJson(buildings: f['buildings'] as String, rooms: f['rooms'] as String?);
      return {
        'resolve': outcome(() {
          final r = c.resolve('X 1');
          return [
            r.kind,
            r.buildingId,
            r.room,
            r.floor,
            r.note,
            [for (final e in r.entrances) [e.point.lat, e.point.lon, e.kind]],
            guide(r.guide),
          ];
        }),
        'roomFloor': outcome(() => c.roomFloor('x', '1')?.label),
      };
    });

    final mondayClass = Meeting(
      course: 'XYZ 10',
      component: 'Lecture',
      days: const [0],
      start: '09:00',
      end: '10:00',
      location: 'Kresge Acad 3201',
      startDate: '2026-09-24',
      endDate: '2026-12-04',
    );
    final instants = [
      DateTime.utc(2026, 10, 12, 15, 49, 59, 999),
      DateTime.utc(2026, 10, 12, 15, 50),
      DateTime.utc(2026, 10, 12, 15, 50, 0, 1),
      DateTime.utc(2026, 10, 12, 15, 59, 29, 999),
      DateTime.utc(2026, 10, 12, 15, 59, 30),
      DateTime.utc(2026, 10, 12, 15, 59, 30, 1),
      DateTime.utc(2026, 10, 12, 15, 59, 59, 999),
      DateTime.utc(2026, 10, 12, 16),
      DateTime.utc(2026, 10, 12, 16, 59, 29, 999),
      DateTime.utc(2026, 10, 12, 16, 59, 30),
      DateTime.utc(2026, 10, 12, 16, 59, 59, 999),
    ];
    final boundaries = [
      for (final now in instants)
        {
          'now': now.millisecondsSinceEpoch,
          'summary': daySummary(planDay(meetings: [mondayClass], now: now, holidays: const {}), now),
          'reminders': [
            for (final r in planReminders(meetings: [mondayClass], now: now, holidays: const {}, leadMinutes: 10))
              [r.key, r.inSeconds],
          ],
        },
    ];

    final reasons = ['weekend', 'holiday', 'no_classes', 'no_schedule', 'unrecognized', 'toString', '__proto__', null];
    final dayTexts = [
      for (final reason in reasons)
        {
          'reason': reason,
          'otherDay': noClassesOnOtherDayText(reason),
          'today': daySummary(
            DayPlan(day: DateTime.utc(2026, 10, 12), isToday: true, state: DayState.noClasses, classes: const [], reason: reason),
            DateTime.utc(2026, 10, 12, 19),
          ),
        },
    ];

    final participantCodes = [
      for (final install in ['0123456789abcdef', '01234567', 'abc', ''])
        {'input': install, 'out': outcome(() => ActivityState(install: install).participantCode)},
    ];

    final draftDays = [
      for (final days in [<int>[], [0, 2, 4], [6], [7], [-1]])
        {'input': days, 'out': outcome(() => ClassDraft(id: 0, days: days).daysLabel)},
    ];

    List<Object?> labels(List<SearchHit> hits) => [for (final h in hits) h.label];
    final searchLimits = [
      for (final (what, run) in <(String, Object? Function())>[
        ('campus kresge 2', () => labels(campus.search('kresge', 2))),
        ('campus kresge 0', () => labels(campus.search('kresge', 0))),
        ('campus kresge -1', () => labels(campus.search('kresge', -1))),
        ('campus empty query -1', () => labels(campus.search('', -1))),
        ('empty campus x -1', () => labels(Campus(const []).search('x', -1))),
        ('housing c9 apt 2 1', () => [for (final (h, _) in housing.search('c9 apt 2', 1)) h.id]),
        ('housing c9 apt 2 -1', () => [for (final (h, _) in housing.search('c9 apt 2', -1)) h.id]),
        ('housing empty query -1', () => [for (final (h, _) in housing.search(' ', -1)) h.id]),
        ('empty housing x -1', () => [for (final (h, _) in HousingIndex(const []).search('x', -1)) h.id]),
      ])
        {'input': what, 'out': outcome(run)},
    ];

    final reminderLoads = <Map<String, Object?>>[];
    for (final stored in [
      '{"a|class":5,"b|class":20}',
      '{"x|class":1e400}',
      '{"a|class":1,"b|class":"x"}',
      '{"a|class":1.5,"b|class":2.9}',
      '{"a|class":-1e300}',
      '[1]',
      'null',
      'not json',
    ]) {
      SharedPreferences.setMockInitialValues({'reminders_v1': stored});
      final sync = ReminderSync(_NoScheduler(), await SharedPreferences.getInstance());
      reminderLoads.add({
        'input': stored,
        'out': [sync.hasAny, sync.firedKeys(DateTime.fromMillisecondsSinceEpoch(10, isUtc: true))],
      });
    }

    final reminderApplies = <Map<String, Object?>>[];
    for (final seconds in ['600', '0.0004', '8640000000000', '8640000000001', '1e20', '9.2e15']) {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final recorder = _Recorder();
      final applied = await asyncOutcome(() async {
        await ReminderSync(recorder, prefs).apply(
          [Reminder(stage: 'soon', key: 'k|class', inSeconds: double.parse(seconds), title: 't', body: 'b')],
          DateTime.fromMillisecondsSinceEpoch(0, isUtc: true),
        );
        return null;
      });
      reminderApplies.add({
        'input': seconds,
        'out': {'applied': applied, 'calls': recorder.calls, 'stored': prefs.getString('reminders_v1')},
      });
    }

    File(out).writeAsStringSync(
      '${const JsonEncoder.withIndent('  ').convert({
        'meetings': meetings,
        'locationInfos': locationInfos,
        'importResults': importResults,
        'buildings': buildings,
        'floors': floors,
        'places': places,
        'housing': housings,
        'terms': terms,
        'ocr': ocrs,
        'resolves': resolves,
        'normals': normals,
        'calendars': calendars,
        'boundaries': boundaries,
        'dayTexts': dayTexts,
        'participantCodes': participantCodes,
        'draftDays': draftDays,
        'searchLimits': searchLimits,
        'reminderLoads': reminderLoads,
        'termEnds': termEnds,
        'campusFiles': campusFiles,
        'reminderApplies': reminderApplies,
      })}\n',
    );
  });
}
