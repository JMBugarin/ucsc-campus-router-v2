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

[Photo review](ios/photo-review.png) shows two invented classes from a dark phone card in the Expo app on December 25, 2026.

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

## Bus stops and room feedback on both phones

On December 26, 2026, I checked a development build of the `feat/expo-departures` working tree on the iPhone 18 Pro simulator (iOS 27.2) and the Pixel 9a emulator (Android 16). A stand-in server on my Mac played the bus service, so the buses in these pictures are invented.

- Bus stop on [iPhone](ios/bus-stop.png) and [Android](android/bus-stop.png): the next buses from both sides of the road at Kresge College.
- The stand-in server sent scheduled times only, a stale feed, no live feed, an empty list, buses without a route or sign, and errors. The card said so each time. After an error, Try again loaded the buses.
- I stopped the server while buses were listed. The card said that the times aren't updating, marked each prediction as "Not updated lately" 90 seconds after METRO's last update, and showed the error 90 seconds after the last answer. When the only listed bus left during that time, the card did not claim that no more buses come.
- Answers with another stop's buses, or with times in microseconds, showed the error.
- The app asked for both platforms every 20 seconds. It stopped in the background and asked again on return.
- A tip kept its text after a "too much feedback" answer and was sent on the second try. The request held the room, the kind and the note.
- On a slow connection, I marked a room easy to find, closed it and opened it again. One vote was sent. A note can't change while it is being sent; Android's keyboard still could until I fixed it.
- With Google's keyboard open on Android, the form and the tab bar stay above it. Before this change the keyboard covered the Send button.
- With very large text, each bus takes three lines and no word is cut.
- With the live service, Science Hill listed METRO's Saturday timetable, starting at 7:06 AM. No bus was running at 1 AM, so live predictions are not checked on a phone yet.

## Reminders on both phones

On December 26, 2026, I checked reminders on the iPhone 18 Pro simulator (iOS 27.2, development build) and the Pixel 9a emulator (Android 16, release build) with invented classes.

- [iPhone](ios/reminder.png) and [Android](android/reminder.png) show the test notification from Settings. The Android icon was an empty circle before I gave it a pin.
- With the app in the background, the iPhone's reminder for a 4:16 AM class came at 4:06 with sound.
- With the app closed, Android's reminders came on the second, with sound and vibration. One still came after I restarted the emulator and left the app closed.
- Android 16 muted a reminder that came while an earlier one was still in the list. Reminders now share [one group](android/reminders-group.png), and each one makes a sound.
- Turning reminders on asks to send notifications. From Android 12 on, the app then opens the phone's Alarms & reminders page if that permission is missing. Without it, reminders still work but can come a few minutes late.
- With notifications blocked, the switch stays off and the app says where to allow them. I checked this on both.
- Tapping a reminder opens the app.
- The Android release build asks for six Android system permissions, down from 27. Android counted no network traffic by the app during these checks, which left the map closed. The Firebase code inside `expo-notifications` sent nothing in that time.

## Android

The Pixel 9a API 36 emulator ran Flutter with the invented classes. Device access failed during alarm permission setup. The upgrade and alarm replacement remain unverified.

[Photo review](android/photo-review.png) shows the same invented classes after choosing the dark phone card in the Expo app on December 25, 2026.
