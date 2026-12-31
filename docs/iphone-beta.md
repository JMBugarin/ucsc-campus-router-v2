# iPhone beta path

Two install routes for the five observed sessions. No sessions have been held. Record each device run with the checklist below.

## Device runs

| Date | Build and route | Device | Result |
|---|---|---|---|
| Nov 17–18, 2026 | Flutter app, `978d95d`, installed with `flutter run` | iPhone Air, iOS 26.7.1 | Every item passed except photo import, which read 4 of the 6 classes on a printed synthetic schedule. The photo and per-item notes were not kept, so the two misses have not been reproduced or fixed. The Bus item was added to the checklist after this run. |
| Dec 27, 2026 | Expo Release, `82b2a05`, Xcode direct install with the transit URL | iPhone Air | Signed and installed over the existing app. iOS initially denied launch. Xcode later listed the running Classmap process from the new installation. Startup confirmed only. No checklist items or student sessions counted. |
| Dec 27, 2026 | Expo Release, `36790b4`, Xcode direct install with the transit URL | iPhone Air | Installed the date parsing fix. Xcode launched the app in the background and confirmed the new process. The printed [six-class sample](photo-import.md#repeating-the-six-class-check) still needs a camera test. |

The Expo app in `mobile/` replaced the Flutter app on December 26, 2026. It has run on simulators ([screen checks](screenshots/mobile/README.md)), and a signed build launched on an iPhone Air. The checklist below is still pending. The raw output of the Flutter app's checks is in `docs/evidence/iphone-beta/`.

## Route A — direct install from the Mac (free Apple ID, for the tester sessions on your own phone)

Use this to put the app on your own iPhone Air and run the five sessions on that phone. Testers use your phone, so nothing gets installed on theirs.

1. In Xcode → Settings → Accounts, add your Apple ID. A free personal team is fine.
2. On the iPhone: Settings → Privacy & Security → Developer Mode → on (restart required). Connect with USB and trust the Mac.
3. Build and install from `mobile/`:
   ```
   npm ci
   EXPO_PUBLIC_TRANSIT_URL=https://32-188-109-110.sslip.io npx expo run:ios --device --configuration Release
   ```
   Without the address the app hides the live bus times, the Bus stops shortcut and room feedback. The map still lists the stops. If the Mac has more than one signing team, Expo asks which to use and writes it into `app.json`; don't commit that line. If `com.jmbugarin.classmap` is taken, change `bundleIdentifier` in `app.json` to something unique (for example add `.beta`), delete `ios/` and build again.
4. On first launch, trust the developer profile: Settings → General → VPN & Device Management.

If the Flutter build is still on the phone, the new app takes its place and keeps the classes, home and reminders. That needs the same bundle id and team.

With a free team the provisioning profile expires after 7 days, so reinstall before each session batch. Record the git SHA you built from (`git rev-parse HEAD`).

## Route B — TestFlight (chosen for O02, so students install on their own phones)

Needs an Expo account and the paid Apple Developer Program ($99/year). Only Joshua can enroll.

1. Enroll at developer.apple.com. Then in App Store Connect create the app with bundle id `com.jmbugarin.classmap` (or the one used for signing).
2. Give the transit service a domain name, because an installed app keeps the address it was built with. In the `production` profile of `mobile/eas.json`, set `EXPO_PUBLIC_TRANSIT_URL` to `https://<host>` and `EXPO_PUBLIC_ACTIVITY_URL` to `https://<host>/v1/activity` (see "Public ingress" in classmap-transit's docs/operations.md).
3. From `mobile/`, run `npx eas-cli build --profile production --platform ios`, then `npx eas-cli submit --platform ios`.
4. Export compliance is answered in `app.json` (`usesNonExemptEncryption: false`; the app only uses HTTPS).
5. App Privacy answers in App Store Connect: *Data collected:* **Product Interaction** and **Device ID** for the weekly count, purpose **Analytics**, and **Other User Content** for the notes about rooms, purpose **App Functionality**. All **not linked** to the user and **not used for tracking**. Nothing else is collected. Schedules and pictures stay on the phone.
6. TestFlight: add students as external testers through a public link. The first external build needs Beta App Review, usually about a day. Builds expire after 90 days.
7. Before sharing the link, install the build on your own phone, turn on "Count my weekly use", find a room, and exclude your install id on the host (`transit activity-exclude <uuid>`; Settings shows the first 8 characters, and the full id is in the `activity` table for that week). Uninstall the Route A build first if the bundle ids match.

Recording O02: each consenting student reads their participant code from Settings to Joshua, who keeps it in a private cohort file, never in git. Weekly counts come from `transit activity-report cohort.txt` on finished weeks. Report the cohort count as students, and active installs only as an upper bound.

## Before inviting anyone

Use the synthetic checklist schedule below. Don't collect real schedules.

## Device checklist (fill one per device run)

| Field | Value |
|---|---|
| Date / build SHA / install route | |
| Device / iOS version | |
| Fresh install opens on the map | pass / fail |
| Installed over the Flutter build: classes, home and reminders are kept | |
| Room search (e.g. "PHYS 2", "baskin 101", a typo) | |
| Paste import of the synthetic schedule | |
| Calendar (.ics) import | |
| Malformed paste is rejected with a message | |
| Airplane mode, cold restart → schedule and rooms still work | |
| Persisted schedule after force quit | |
| Directions shows a dotted walk and a solid bus ride to the right door | |
| Decline My location and plan from Home or a chosen start | |
| Next or Home starts from the phone's position without a second question | |
| Follow from My location, drag the map, tap Follow my location, leave the line, background the app and arrive | |
| Follow a bus trip to the stop, on the bus and to the door | |
| Open in Apple Maps passes the right door and travel mode | |
| A bus stop shows its next buses | |
| Notification permission + one reminder delivered | |
| Interrupt (call/app switch) and resume | |
| Photo import on a printed synthetic schedule: keep the photo | |
| Issues (redacted) | |

Synthetic schedule for paste import:

```
CSE 101 - 01  LEC  MWF 9:20AM-10:25AM  Baskin Auditorium 101
MATH 19B - 01 LEC  TuTh 11:40AM-1:15PM  Physical Sciences 110
WRIT 2 - 05   SEM  TuTh 3:20PM-4:55PM  Humanities 1 202
```
