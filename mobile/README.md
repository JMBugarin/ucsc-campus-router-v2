# Classmap for iPhone and Android

Your UCSC class schedule on an interactive campus map, in Expo (React Native and TypeScript). The [main README](../README.md) shows what it does, and the [screen checks](../docs/screenshots/mobile/README.md) say what was tried on which phone.

## Checks

Run from `mobile/`:

```sh
npm ci
npm run typecheck
npm run lint
npm run api:check         # the transit types match api/openapi.yaml
npm test
npm run test:kiritimati   # the same tests in a time zone a day ahead of Pacific
```

## Running the app

The map (MapLibre) and the app's own native modules do not run in Expo Go. Use a development build.

Local build (needs Xcode, or a JDK 17 and the Android SDK):

```sh
npx expo run:ios                 # builds ios/ and installs on a simulator
npx expo run:android             # builds android/ and installs on an emulator
npm start                        # Metro for the installed development build
```

EAS build (needs an Expo account and `eas-cli`):

```sh
npx eas-cli build --profile development-simulator --platform ios
npx eas-cli build --profile development --platform android
```

`ios/` and `android/` are generated from `app.json`, `app.config.js` and `modules/`. They are not committed.

## Configuration

Set these before `expo run` or `expo start`. When a value is not set, the feature that needs it is hidden.

| Variable | Use |
| --- | --- |
| `EXPO_PUBLIC_TRANSIT_URL` | Base URL of the classmap-transit service (bus departures, room feedback). |
| `EXPO_PUBLIC_ACTIVITY_URL` | The endpoint of the opt-in weekly count, for example `https://<host>/v1/activity`. |

EAS does not read your shell. For a build there, set the values in the profile's `env` in `eas.json` or in the project's EAS environment variables. No profile sets them yet.

The address of the web map's transit service holds the server's IP address. Give the service a domain name before a store release: an installed app keeps the address it was built with.

## Data

`assets/data/` is a copy of `../data/`. Three files come from the web map instead (`../web/public/data/`): `places.json` has its places without the rooms, and `stops.json` has its bus stops. `parking.json` is the web map's own file of parking lots. After a change to either source, run `../scripts/sync_app_data.sh`. A test fails when the copies differ.

`assets/roads/` has the roads for driving (11.3 MB). `../data-pipeline/build_road_graph.py` builds them from an OpenStreetMap extract. Reading a `.pbf` file needs the Python package `osmium`. Build all files together: they share one numbering, and `index.json` holds their checksums. The app refuses a file with another checksum. Turn bans keep their hours. A visitor road is only for a drive that starts or ends in its area. Metro packs a file only if `src/features/driving/road-files.ts` names it.

`api/openapi.yaml` is a copy of the contract in [classmap-transit](https://github.com/JMBugarin/classmap-transit/blob/main/api/openapi.yaml). When the contract changes, copy it again and run `npm run api:types`.

## The look

The app has the design of the web app: the map behind every page, one glass panel over it, and the same colors, icons and words. `src/theme` holds the colors and sizes, and a test compares them with the web's `tokens.css`. The [design notes](../docs/web-app.md#the-same-design-in-the-phone-app) say where the phone differs.

The app does not blur on Android. Its panels are opaque there, and Settings shows Opaque panels as on.

## The map

The map is the web app's. `src/features/map/map-style.ts` imports `../web/src/map/style.ts`, so a change to the style changes both maps. Its marker pictures in `assets/images/map/` come from the web's drawing code with the category colors of `src/theme/colors.ts`: after a change to those colors, to `../web/src/map/markers.ts` or to its icons, run `node ../scripts/make_map_markers.mjs`. The script needs the packages in `../web` and Google Chrome.

The map asks two hosts: `tiles.openfreemap.org` for map tiles and label fonts, and `s3.amazonaws.com` for hill shading. Without a network it shows its land color, or the tiles it kept from before, with the markers on it.

## How it behaves

**Directions** opens on the Map tab from a place, Next or Home. The first tap on My location asks for permission. After that, directions start from the phone's position at once, and Change gives the list of starts back: Home, or any place that the search finds. The app waits up to 8 seconds for a position good to 100 m. It uses one good to 500 m and says that it is rough, and it takes nothing worse. Without permission the list stays as it is.

The sheet has one icon for each way, the start and the end, and a card for each route with its minutes, its arrival and **GO**. The times move on with the clock while the sheet is open. After five minutes, or once the bus has left, the app plans again from where you are. It keeps the old card until then, except for a bus that has left. The steps come with GO, behind "All steps". A start that is not your position has no GO, so its steps are there at once.

**GO** keeps your position on the map and names the current step while the map is in front. A drag frees the map, and Follow my location holds it again. Off the line by 35 m on foot, or by 150 m for 20 seconds on a bus, the app plans again from where you are. Arrival ends the watch.

**Drive** is the third way: the drive to a lot, four minutes to park, and the walk from there. `web/src/routing/drive.ts` plans it on the phone with the roads in `assets/roads/`, the lots in `parking.json` and the permit from Settings. It counts the stay until the class ends, or two hours. It offers up to three lots, first the ones where you may park. A home with its own parking, such as Hilltop Apartments, needs no lot. Somebody who lives elsewhere gets the drive to its address, without a word that they may park there. The roads load only for somebody who drives or has no other way. They cover the Bay Area, the Santa Clara valley and the Monterey Bay. From further away the app offers a lot as a map reference. It cannot check parking at an unknown arrival time. Highways 1 and 17 count at their usual speed for the day and the hour (`traffic.json`). On Highway 1 and the Santa Cruz side of Highway 17 the speeds of the last 45 minutes count too and fade into the usual ones (`live-traffic.ts`). They come from Caltrans, about 14 minutes late, and only while a drive is planned. Without them the usual speeds stay.

**Bike** rides to the rack with the shortest walk to the door, counts a minute to lock the bike, and goes on by foot (`web/src/routing/bike.ts`). When a reachable rack is within 3 m of the destination, the walk goes straight there. Without a rack within a five-minute walk the route ends at the door, and a dialog says so once for each trip until you turn it off. The streets, paths, one-way rules and heights are in `web/public/data/bike.json`, and the racks and BCycle stations in `assets/data/bikes.json`, both from `../data-pipeline/build_bike_data.py`. Racks are on the map only behind the Bike racks chip or during a trip by bike. E-bike stations have their own color and sign, and their page shows BCycle's live count. The app does not plan trips with a rented bike.

**A drive** turns the map along the road, shows the next turn large and speaks it. A button turns the voice off, and the phone remembers that. The screen stays on. After about 4 seconds more than 45 m off the line, or against it, the app plans again to the same lot. When the car will be too late for the rule of the lot, the app says the new rule, and looks for another lot if you may not park there. After 3 seconds without a position in the foreground, the phone asks for a fresh one. A pause or a gap over 20 seconds clears the signs of parking. The drive ends by itself when the car is in the lot: slower than 5 m/s for 3 seconds near the middle of the lot, at the end of the line or past it. A car that stands within 120 m of the middle has parked after 30 seconds off the line, or after 90 seconds on it, where it can also be a light. One position, a fast car, a rough position or a silent phone never ends a drive. The walk to the place then begins and is followed at once. A drive to a lot, or to a home with its own parking, ends with "You’ve arrived". A drive goes on in the other tabs. In the background the location stops. The same signs count when you open the app again beside the lot.

Walk and Bus share the website’s planner. Metro bundles the campus graph, town graph and METRO timetable from `web/public/data`. Planning reads them locally on demand. Rebuild the app to ship a new timetable or native location module. Times are Pacific and scheduled. If no bus comes within 90 minutes, Bus is gray with "No buses running" and the time of the next one, if the timetable has one. If buses run but save no walking, it says that instead. The app saves your last tap on Drive, Walk, Bus or Bike. A walk under five minutes opens on Walk, and so does a trip without a bus, and neither changes what is saved. A tap holds until you close directions.

**The walk** ends at the door checked for the room in `data/rooms.json`. Without one it takes the door nearest the room, then the main entrance, then any entrance, then the room, then the middle of the building. The optional Apple Maps or Google Maps link and Today’s external shortcuts pass only the destination and mode.

**Finals** are worked out in `features/schedule/finals.ts` from the days and the start time of a lecture or a seminar. Labs and sections have none, and neither have classes on days of both exam groups, such as Monday to Friday, because the registrar's schedule doesn't say when theirs is. UCSC says that an exam is usually in the room of the class. A student can turn a final off in the form of the class, or add an event for it, which takes its place.

**Reminders** are local notifications, one before each class over the next seven days, without holidays and skipped days. The app plans them again when the schedule or the settings change and when you come back to it, so open it about once a week. An iPhone keeps at most 64 pending notifications, so the app sets the 60 soonest. On Android they come on time with the Alarms & reminders permission and can be a few minutes late without it.

**The weekly count** is off until a student turns it on in Settings, and the switch is hidden without `EXPO_PUBLIC_ACTIVITY_URL`. Turning it on makes a random install id. After the first room found or class opened on the map in a Pacific week, the phone sends that id and the week's Monday. It tries again for up to five weeks if it was offline. Turning it off deletes the server's rows for that id, and the next opt-in gets a new one. Settings shows the first eight characters as a participant code for the private consent record.

**An update from the Flutter app**, which this app replaced, keeps the classes, home, lead time, skipped days and reminders. `modules/flutter-prefs` reads what that app saved, and `src/lib/storage/flutter-migration.ts` copies it once.

## App icon

`swift scripts/make_icon.swift`, run from the top of the repository on a Mac, draws each icon of the phone app and the web app from `web/public/icon.svg`. Android also gets a one-color layer, which it tints when the phone's themed icons are on.
