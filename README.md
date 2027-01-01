# Classmap

[![CI](https://github.com/JMBugarin/ucsc-campus-router-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/JMBugarin/ucsc-campus-router-v2/actions/workflows/ci.yml)

**Your UC Santa Cruz class schedule on an interactive campus map.** Open it to see what you have today, at what time, and exactly where each room is, including rooms Apple and Google Maps don't know (Baskin Engineering, Thimann Labs and more). **Directions** on the Map tab plans a walk or a METRO trip on your phone.

There is no account, and your schedule stays on the phone.

| Map | Directions | Room | Day | Schedule | Settings |
|---|---|---|---|---|---|
| <img src="docs/screenshots/mobile/ios/map.png" width="150" alt="The campus map with the pins of the quarter's classes"> | <img src="docs/screenshots/mobile/ios/directions.png" width="150" alt="A drive to a parking lot as a solid line, with the walk from there in dots"> | <img src="docs/screenshots/mobile/ios/map-place.png" width="150" alt="A room on the map, with its Directions button"> | <img src="docs/screenshots/mobile/ios/today.png" width="150" alt="The classes of a day"> | <img src="docs/screenshots/mobile/ios/schedule.png" width="150" alt="The schedule of a quarter"> | <img src="docs/screenshots/mobile/ios/settings.png" width="150" alt="Settings"> |

_Captured on 2026-12-31 in the iOS Simulator (iPhone 18 Pro) with an invented schedule; not a real device._

The phone app and the web app share one design: the same campus map behind every page, one glass panel over it, and the same colors, icons and words, in light and dark. The [design notes](docs/web-app.md#the-same-design-in-the-phone-app) say where they differ, and [status](docs/status.md#only-in-the-web-app) lists what only the web app can do.

## Campus map on the web

[`web/`](web/README.md) is a separate, installable web version built on free, open-source parts (MapLibre, OpenFreeMap, OpenStreetMap). It has the app's class features (Today with when to leave, a weekly Schedule, paste from MyUCSC or add by hand, review before saving, skipped days, reminders while open, all stored only in the browser) and "Get me there" with arrive-by timing and a Walk or Bus choice that compares when each gets you there, plus search for buildings and each of the 87 general-assignment classrooms ("BE 152", "McHenry 1340"), room pages with the door nearest the room and the floor where a published UCSC plan or map confirms it, walking routes that end at that door or at one up to 15 m farther when it's quicker to reach, every on-campus residence hall and apartment building ("C9 Apt 2", "Casa Primera") with a saved Home you can route back to in one tap, place pages, scheduled METRO bus times at campus stops, and a glass interface ported from TileLens. It needs no key, account or server. See [docs/web-app.md](docs/web-app.md).

| Place | Route (dark) | Mobile |
|---|---|---|
| <img src="docs/screenshots/web/03-mchenry-library-light.png" width="300" alt="McHenry Library on the web map"> | <img src="docs/screenshots/web/06-kresge-to-baskin-dark.png" width="300" alt="Walking route from Kresge College to Baskin Engineering"> | <img src="docs/screenshots/web/10-mobile-place-light.png" width="130" alt="Place sheet on a phone"> |

## What it does

- **Schedule**: a card for each quarter with its classes. Open one to see it by week, as a list or a calendar, or by day: the times, rooms and buildings, the break between classes, and what is on now and next. Add classes, or your own events, once or every week. Holidays, breaks, enrollment dates and deadlines come from the registrar's calendar, and each lecture gets its final exam at the time that UCSC's exam schedule gives it, in its usual room.
- **Map**: pins the rooms of your current quarter. Search a room or building ("BE 152", "kresge 3201", "thimann 101"; typos and abbreviations are fine), or look through the colleges, libraries, dining halls, bus stops, parking lots and dorms. No schedule needed.
- **Directions**: **Next** and **Home** open them in one tap. It lets you start at Home, a chosen place or My location. Walk, take the bus, ride to the bike rack nearest the door, or drive to a parking lot that fits your permit and your class and walk from there. Follow the route on the map, with spoken turns in the car, or open the destination in Apple Maps or Google Maps.
- **Adding classes**: paste your MyUCSC class schedule, import a calendar (`.ics`) file, read a screenshot or photo of it, or add a class by hand. The phone reads the picture itself, with Apple's Vision framework or Google's ML Kit. You can skip a single day.
- **Class reminders**: an optional notification a few minutes before each class over the next week.
- **Bus stops**: search a campus stop to see its next buses, live where METRO has a prediction.
- **Room feedback**: say if a room was easy to find, or leave a tip for the next student. It is sent without your name, schedule or location.

Bus times and room feedback come from a small service of their own, [classmap-transit](https://github.com/JMBugarin/classmap-transit). A build without its address hides both.

See [status](docs/status.md) for what is verified and what is not.

## What it does not do

The phone app knows measured speeds on Highway 1 and part of Highway 17 only, about 14 minutes late. It does not know other traffic, closed roads or how full a parking lot is, and it does not follow you in the background. The web map plans walking and bus routes, but no drives.

## Run it

You need Node 24, and Xcode for the iPhone app or JDK 17 and the Android SDK for the Android app.

```bash
cd mobile
npm ci
npx expo run:ios        # or npx expo run:android
```

Tests and checks:

```bash
(cd mobile && npm run check)                           # types, lint and tests
(cd web && npm ci && npm run lint && npm test)         # the web map
python3 -m unittest discover -s data-pipeline/tests    # the data tools
```

## How it is built

| Directory | What it is |
|---|---|
| `mobile/` | The phone app for iPhone and Android, in Expo (React Native and TypeScript). See [mobile/README.md](mobile/README.md) and the [screen checks](docs/screenshots/mobile/README.md). |
| `web/` | The web map, in React and TypeScript. See [web/README.md](web/README.md). |
| `data/` | The campus data the app ships: 32 hand-checked buildings with their doors, 54 more teaching buildings from the campus map (outline centre, no door), the 87 general-assignment classrooms, search aliases, term dates and holidays. Copied into `mobile/assets/data` by `scripts/sync_app_data.sh`; a test fails if they differ. |
| `data-pipeline/`, `graph/` | The tools that built the data from public sources, and the OpenStreetMap walking graph they use to place doors. Run rarely. |
| `docs/` | [Status](docs/status.md), [developer notes](docs/developer-notes.md), [data sources](docs/data-sources.md), [photo import](docs/photo-import.md). |

The search, schedule reader and calendar reader were ported from Python. `mobile/src/test/fixtures/golden_port.json` holds the Python outputs they are tested against. The first phone app was written in Flutter; it is at the tag [`baseline/flutter-app`](https://github.com/JMBugarin/ucsc-campus-router-v2/tree/baseline/flutter-app).

## Data and credit

Room names and positions come from UCSC's public classroom directory and campus map; building outlines and doors are © OpenStreetMap contributors ([ODbL](https://opendatacommons.org/licenses/odbl/)). In both apps the map tiles come from [OpenFreeMap](https://openfreemap.org) and the hill shading from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on Amazon, and both see the area you look at. This project is not affiliated with or endorsed by UC Santa Cruz. See [data sources](docs/data-sources.md) for terms and what has and has not been checked.

## License

The code is [MIT](LICENSE). The data keeps its own terms.
