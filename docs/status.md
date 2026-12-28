# Status

As of December 27, 2026. The phone app is the Expo app in `mobile/`. On December 26 it replaced a Flutter app, which is at the tag `baseline/flutter-app`. It has every screen of that app and adds bus stops, room feedback and photo import on Android. More than 1,200 automated tests cover it. Some of them replay outputs recorded from the Python code and the Flutter app it came from.

It has run on iPhone simulators and an Android emulator ([screen checks](screenshots/mobile/README.md)). A signed Release build launched on an iPhone Air on December 27. The Expo device checklist is still pending. The app is unreleased. The Flutter app ran on one phone: on November 17 and 18 an iPhone Air passed every item on the [device checklist](iphone-beta.md#device-runs) except photo import, which read 4 of 6 classes. The cause is not known.

| Area | State |
|---|---|
| Room and building search | Working, offline: abbreviations, partial names, typos. Every official classroom name (87 of 87) resolves to its building and room |
| Today, day picker, week view | Working, offline, from the saved schedule and the clock. Handles holidays, skipped days and clock changes |
| Walk there, Bus | Opens walking or transit directions to the room's door in Apple Maps (iPhone) or Google Maps (Android), with the destination filled in |
| Schedule import | Paste, calendar file, by hand and photo import work on both. Photo import was measured on invented schedules ([results](photo-import.md)), not on a real schedule or a camera photo |
| Reminders | Planned from the schedule when the app opens. Delivered on time on both, on Android also after a restart |
| Bus stops, room feedback | Bus times match the live service's own answers. Feedback was tried against a stand-in server. A build without the service's address hides both, and no build profile sets it yet |
| Data | 32 buildings and the 87 general-assignment classrooms. Any other room resolves to its building's main door. Term dates run through Spring 2027 and must be extended by hand each year in `data/holidays.json` |
| Map | The web app's campus map: same style, markers and places, light and dark. Tiles from OpenFreeMap (`tiles.openfreemap.org`) and hill shading from Terrain Tiles (`s3.amazonaws.com`), both free and without a key |
| Not built | Saved places, indoor floor guidance, a map overlay of buildings |
