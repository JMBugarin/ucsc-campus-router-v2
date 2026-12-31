# Status

As of December 28, 2026. The phone app is the Expo app in `mobile/`. On December 26 it replaced a Flutter app, which is at the tag `baseline/flutter-app`. It has every screen of that app and adds bus stops, room feedback and photo import on Android. On December 28 it got the look of the web app: one map behind every page and one panel over it. More than 1,500 automated tests cover it. Some of them replay outputs recorded from the Python code and the Flutter app it came from.

It has run on iPhone simulators and an Android emulator ([screen checks](screenshots/mobile/README.md)). A signed Release build launched on an iPhone Air on December 27. The Expo device checklist is still pending. The app is unreleased. The Flutter app ran on one phone: on November 17 and 18 an iPhone Air passed every item on the [device checklist](iphone-beta.md#device-runs) except photo import, which read 4 of 6 classes. The cause is not known.

| Area | State |
|---|---|
| Room and building search | Working, offline: abbreviations, partial names, typos. Every official classroom name (87 of 87) resolves to its building and room |
| Quarter cards, week and day view, own events | Working, offline, from the saved schedule and the clock. Handles holidays, skipped days and clock changes |
| Walk there, Bus | Opens walking or transit directions to the room's door in Apple Maps (iPhone) or Google Maps (Android), with the destination filled in |
| Schedule import | Paste, calendar file, by hand and photo import work on both. Photo import was measured on invented schedules ([results](photo-import.md)), not on a real schedule or a camera photo |
| Reminders | Planned from the schedule when the app opens. Delivered on time on both, on Android also after a restart |
| Bus stops, room feedback | Bus times match the live service's own answers. Feedback was tried against a stand-in server. A build without the service's address hides the live times, the Bus stops shortcut and the feedback. Its map still lists the stops. No build profile sets the address yet |
| Data | 86 buildings and the 87 general-assignment classrooms. The 32 curated buildings have doors and room counts, and any other room in them resolves to the main door. The 54 from the campus map have only the middle of their outline. Term dates run through Spring 2027 and must be extended by hand each year in `data/holidays.json` |
| Look | The same design as the web app, in light, dark or the phone's setting. On Android the panels are opaque. [What differs](web-app.md#the-same-design-in-the-phone-app) |
| Map | The web app's campus map: same style, markers and places, light and dark. The chips under the search field list one kind of place and hide the others. Tiles from OpenFreeMap (`tiles.openfreemap.org`) and hill shading from Terrain Tiles (`s3.amazonaws.com`), both free and without a key |
| Not built | Saved places, indoor floor guidance. The map draws the buildings, without their doors and rooms |

## Only in the web app

The phone app can't do these yet:

- Directions in the app: the walking route and its steps, bus trips, arriving by a time, avoiding stairs, and following you on the way. On the phone, Walk there and Bus open the maps app instead.
- Start or end a trip at an address or at a point you pick on the map.
- Your location: the button on the map and routes from where you are. The phone app never asks for it.
- Today's "Leave by" time, the walking minutes between classes and home, and the warning when a break is too short for the walk.
- The doors of the open building and the dots of its rooms on the map.
- The list of a building's classrooms, and links to the sources of a room's floor and directions.
- Recent places, and a link to a place that you can share.
- For buses: how late each one is, METRO's service alerts, where the buses are and how full. The web also carries METRO's schedule for when the live service is down.
- The page about the campus shuttles, and the note about parking permits.

The phone app has three things that the web doesn't: reminders while the app is closed, import from a calendar file, and a page with a whole week.
