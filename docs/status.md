# Status

As of November 2026. The app is feature-complete for its scope and covered by about 400 automated unit and widget tests, a test that replays outputs recorded from the Python code it replaced, and an integration test that runs the whole app on the iOS Simulator (iPhone 17). It has been run on one physical phone. On November 17 and 18 an iPhone Air passed every item on the [device checklist](iphone-beta.md#device-runs) except photo import, which read 4 of 6 classes and is not fixed. Builds since then have only run in the Simulator.

| Area | State |
|---|---|
| Room and building search | Working, offline: abbreviations, partial names, typos. Checked against every official classroom name (87 of 87 resolve to a building, a room and a position) |
| Today, day picker, week view | Working, offline, from the saved schedule and the clock. Handles holidays, skipped days and clock changes |
| Walk there, Bus | Opens walking directions (or, with Bus, transit directions) in Apple Maps (iOS) or Google Maps (Android) to the room's main door. The link format is checked by tests. Walk there opened Apple Maps on the iPhone; Bus was added later and has not been tried on a phone |
| Schedule import | Paste, calendar file and by hand work and are checked by tests against the Python behaviour they replaced. Photo import is iOS only, measured on invented schedules ([results](photo-import.md)) and unreliable on the one real photo tried |
| Reminders | Planned from the schedule when the app opens. One was delivered in the iPhone run |
| Data | 32 buildings and the 87 general-assignment classrooms. Any other room resolves to its building's main door. Term dates run through Spring 2027 and must be extended by hand each year in `data/holidays.json` |
| Map tiles | OpenStreetMap's public tile server until a hosted provider key is set (see [app/README.md](../app/README.md)); fine for development, not for a wide release |
| Expo version (`mobile/`) | Has every screen of the app, plus bus departures, room feedback and photo import on Android. Checked on an iPhone simulator and an Android emulator in December 2026 ([checks](screenshots/mobile/README.md)), not on a phone. Not released |
| Not built | Saved places, indoor floor guidance, a map overlay of buildings, Android photo import |
