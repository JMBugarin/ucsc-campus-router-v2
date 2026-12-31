# Developer notes

## Layout

`mobile/src`:

- `app/` — the routes (Expo Router): four tabs and the week.
- `services.ts` — everything the screens use, made once at start. Each part sits behind a small interface, so tests use fakes (`test/rig.ts`).
- `lib/campus/` — `Campus` (resolve a schedule-style room, rank search results), the bundled data, terms and holidays.
- `lib/transit/` — the client for classmap-transit. Its types come from `api/openapi.yaml`.
- `lib/storage/` — the phone's key-value store and the one-time copy from the Flutter app.
- `lib/dart/`, `lib/time/` — sorting, rounding, dates and time zones that give the same results as the Flutter app.
- `features/schedule/` — the saved schedule, the paste, calendar and by-hand readers (`import/`), photo import (`ocr/`, `review/`) and the Schedule screen.
- `features/today/` — `day-plan.ts` works out the day from the schedule and the clock; the day view of a schedule shows it.
- `features/schedule/quarter.ts` groups the one saved list of classes and events by quarter, from their dates. Nothing about quarters is stored.
- `features/map/`, `features/search/` — the campus map behind all pages, the Map page with its search, and the page of a place.
- `features/directions/` — room doors, route choice, shortcuts and foreground guidance. The phone loads the shared planner through `web/src/routing/phone.ts`. After refreshing town paths or METRO data, run `npm run data` in `web/` and then `sh scripts/sync_app_data.sh` at the repository root.
- `features/driving/` — the third way of directions. `drives.ts` runs the planner of `web/src/routing/drive.ts` on the road files, `progress.ts` finds the car on the line, `driving.ts` is the drive that somebody follows, and `drive-watch.tsx` holds the location and the screen during it.
- `features/transit/`, `features/feedback/`, `features/activity/` — next buses, room feedback and the opt-in weekly count.
- `features/reminders/` — plans a reminder before each class and keeps the phone's scheduled notifications in step.
- `components/`, `theme/` — tokens, glass and solid components.

`mobile/modules` has the native code: `text-recognition` reads pictures (Apple Vision, ML Kit), and `flutter-prefs` reads what the Flutter app saved.

## Commands

From `mobile/`: `npm run check` runs the types, lint and tests, then the tests again in a time zone where the calendar date differs from Pacific. CI does the same. [mobile/README.md](../mobile/README.md) has the rest.

## On a phone or simulator

Jest runs on Node, but the phones run Hermes and draw with their own views. Try a change in a release build too:

```bash
npx expo run:ios --configuration Release
npx expo run:android --variant release
```

Faults the tests didn't show came from a phone on its side, the largest text size, the open keyboard and small screens. On an Android emulator 1,080 pixels wide, `adb shell wm density 480` gives the common width of 360 dp and `540` gives 320 dp; `adb shell wm density reset` undoes it. The [screen checks](screenshots/mobile/README.md) list what was tried.

CI compiles the native code when `modules/`, `plugins/`, the config or the packages change (`.github/workflows/native.yml`).

## Where the logic came from

The room search, schedule reader and calendar reader were Python (`room_parser.py`, `timetable.py`, `ics.py`) behind a server, then Dart in a Flutter app. They are TypeScript now. In `mobile/src/test`, `port-parity.test.ts` runs them against `fixtures/golden_port.json`, recorded from the Python, and `dart-app-parity.test.ts` against what the Flutter app returned for edge inputs. `day-plan.test.ts` runs the day logic against `fixtures/schedule_cases.json`. The web map's tests read the same files. `data-pipeline/room_parser.py` is kept as the reference the parity cases came from and for its tests.

The Flutter app is at the tag `baseline/flutter-app`, in `app/`.

## Campus data

See [data/README.md](../data/README.md). To add a term: edit `data/holidays.json` and `data/academic_calendar.json`, run `scripts/sync_app_data.sh`, run the tests. To correct a door: add an entry in `data/rooms.json`.

## Highway traffic

`web/src/routing/traffic.ts` gives the speed on Highways 1 and 17 as a share of the free speed: the usual one, or the last measured one fading into it (`fadeMinutes`). `data-pipeline/evaluate_traffic.py` scores this against free flow, averages, the last speed and small trained models on days they have not seen. In rolling validation no trained model beat it, and it had 24 percent less error than the averages alone. The final test on 14 unseen days (December 15 to 28, 2026, winter break, 7,217 trips) was run once: 31 percent less error than the averages (95 percent interval 22 to 40). The averages had 28 percent less error than free flow there, which is not certain on so few days (−10 to 49). Pass only the newest live file of each district, as the test did. The archive is not in the repository. Caltrans keeps about two months, so save it before a new build.

The live feed (`readLiveSpeeds`) is late: District 5 by about 14 minutes, District 4 by about 21. It sends no cross-origin header, so a website cannot read it directly. The phone app reads District 5 only: none of 7 live District 4 files of December 30, 2026 had a speed that was measured and not filled in.

## Conventions

Conventional commits, one logical change each; everything lands through a pull request.
