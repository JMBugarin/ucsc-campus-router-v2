# Classmap screen checks

## iPhone 18 Pro simulator, iOS 27.2

On December 15, 2026, I added three invented classes in Flutter for December 1–23. All times are Pacific.

| Class | Days | Time | Room |
| --- | --- | --- | --- |
| ART 20 Lecture | Weekdays | 2:40–3:45 PM | Kresge Acad 3201 |
| CSE 130 Lecture | Tuesday and Thursday | 5:40–6:45 PM | J Baskin Engr 156 |
| MUS 11 Seminar | Weekdays | 7:30–8:40 PM | Thim Lecture 003 |

I enabled reminders, allowed notifications and installed the Expo development build over Flutter with the same bundle ID. [Schedule](ios/schedule.png) showed all three classes. [Settings](ios/settings.png) showed reminders on with a ten-minute lead. The simulator had 11 pending requests before the update and 11 after it. Requests with Flutter's `NotificationId` went from 11 to zero. This checks the queue, not delivery.

[Today](ios/today.png) highlighted the next lecture. [Week](ios/week.png) showed the same three classes on Tuesday and Thursday and two on the other weekdays. The [Add a class dialog](ios/add-class.png) opened with the next term's dates. Its dates wrap on this screen.

The title, day selector, cards and floating tabs follow the [Flutter Today reference](../03-today.png). The [Schedule](../04-schedule.png) and [Settings](../05-settings.png) references predate the large headings, outlined secondary buttons and grouped settings in the current Flutter source. The port follows that source.

### Build record

- Flutter came from `app/build/ios/iphonesimulator/Runner.app` in the screens checkout.
- The Expo native app came from `mobile/build/ios/Build/Products/Debug-iphonesimulator/Classmap.app` in the separate storage checkout at `3035303`. Native modules, configuration and package files match the screens checkout.
- Metro served local files from the screens checkout. HEAD was `e24a08c` for the first four screens at 4:14–4:15 PM and `a54aa4f` for Add a class at 4:16 PM. These are working-tree captures. They do not establish a clean build of either commit.
- The captures predate the nested picker fix. In a later live reload, the picker opened and closed but the form still showed January 4 after a January 5 selection. Repeat the selection and migration with a clean build before signing off on iOS.

### Map

These captures come from a development build of the `fix/map-closeout` working tree on December 22, 2026, on an iPhone 18 Pro simulator (iOS 27.2), with Metro serving that tree. They show OpenFreeMap tiles under MapLibre.

- [Map](ios/map.png): the campus at zoom 14 with the day's three class pins, the Home chip and the map data credit.
- [Place card](ios/map-place.png): Kresge College Academic Building 3201, opened by tapping its pin. The pin sits above the card and the credit. In the first check on December 18, Walk there opened Apple Maps with the walking destination. The location prompt that followed came from Maps. Classmap does not read the location.
- Typing in the search field with a card open hid the card and showed the results.
- On December 18, at the largest accessibility text size, the McHenry Library 1340 card stayed within 60% of the screen and its buttons stayed visible. Search results for "college" stopped above the keyboard and the tab bar.

## Android

The Pixel 9a API 36 emulator ran Flutter with the invented classes. Device access failed during alarm permission setup. Expo upgrade, alarm replacement, picker behavior and Android screenshots remain unverified.
