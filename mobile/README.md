# Classmap (Expo)

The Expo (React Native, TypeScript) port of the Flutter app in `../app`. One codebase for iOS and Android.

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
| `EXPO_PUBLIC_ACTIVITY_URL` | The opt-in weekly-count endpoint. Same meaning as `ACTIVITY_URL` in the Flutter app. |

EAS does not read your shell. For a build there, set the values in the profile's `env` in `eas.json` or in the project's EAS environment variables. No profile sets them yet.

The address of the web map's transit service holds the server's IP address. Give the service a domain name before a store release: an installed app keeps the address it was built with.

## Data

`assets/data/` is a copy of `../data/`. The one exception is `stops.json`: it has the bus stops of the web map (`../web/public/data/places.json`). After a change to either source, run `../scripts/sync_app_data.sh`. A test fails when the copies differ.

`api/openapi.yaml` is a copy of the contract in [classmap-transit](https://github.com/JMBugarin/classmap-transit/blob/main/api/openapi.yaml). When the contract changes, copy it again and run `npm run api:types`.
