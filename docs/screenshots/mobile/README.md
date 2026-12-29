# Classmap screen checks

The classes in these pictures are invented. All times are Pacific.

## Main screens on both phones

On December 26, 2026, I went through the app on an iPhone 18 Pro simulator (iOS 27.2) and a Pixel 9a emulator (Android 16). Both had a release build of the `fix/expo-device-pass` branch. I pasted these four classes, which run from December 26, 2026 to March 12, 2027, and chose Casa Primera at Stevenson College as home.

| Class | Days | Time | Room |
| --- | --- | --- | --- |
| BIO 5 Laboratory | Monday and Wednesday | 9:20 AM–12:25 PM | Thimann Lab 003 |
| ART 20 Lecture | Weekdays | 2:40–3:45 PM | Kresge Acad 3201 |
| CSE 130 Lecture | Tuesday and Thursday | 5:40–6:45 PM | J Baskin Engr 156 |
| MUS 11 Seminar | Every day | 7:30–8:40 PM | Thim Lecture 003 |

| Screen | iPhone | Android |
| --- | --- | --- |
| Today, on a Monday | [today](ios/today.png) | [today](android/today.png) |
| Week | [week](ios/week.png) | [week](android/week.png) |
| Map with the day's three pins | [map](ios/map.png) | [map](android/map.png) |
| Place card, opened by tapping a pin | [map-place](ios/map-place.png) | [map-place](android/map-place.png) |
| Schedule | [schedule](ios/schedule.png) | [schedule](android/schedule.png) |
| Add a class | [add-class](ios/add-class.png) | [add-class](android/add-class.png) |
| Settings | [settings](ios/settings.png) | [settings](android/settings.png) |
| Review of six classes read from a picture | [photo-review](ios/photo-review.png) | [photo-review](android/photo-review.png) |
| Editing a class in that review | [class-editor](ios/class-editor.png) | |
| Map search with the phone on its side | [landscape-search](ios/landscape-search.png) | |

- **Next to the Flutter app.** I ran both apps on two iPhone SE simulators and one after the other on the emulator, and compared every screen, menu and dialog in light and dark. The Flutter app has no picture import on Android, so its review and room finder have no reference there.
- **Update from the Flutter app.** I gave the Flutter app classes, a home, a lead time and a skipped day, turned reminders on, and installed this app over it. Both phones kept everything. The iPhone's 15 pending reminders became 15 with the same identifiers. On Android the 15 old alarms were gone, and 15 new ones had the same times.
- **Adding classes.** On both phones I pasted a schedule, opened a calendar file, a broken one and an empty one, and read a picture. Pasting had failed on both until this pass. Hermes, the phones' JavaScript engine, leaves the named groups out of what `matchAll` returns. The unit tests run on Node, which keeps them.
- **Maps.** Walk there and Bus open Apple Maps on the iPhone and Google Maps on Android with the destination filled in. The maps app then asks for the location. Classmap does not read it.
- **Large text.** At 2.14 times the normal size on the iPhone SE and twice the size on the Pixel, text wraps and nothing runs past the edge of the screen. Long words in the home card in Settings break in the middle, as in the Flutter app. At the iPhone's largest size, 3.57 times, every dialog, sheet and menu works upright and on its side, and scrolls when it doesn't fit. A dialog's title and buttons stop at twice their size. Other long words break in the middle there. In the room finder, and in the map search on its side, you see the results once you close the keyboard. If you change the text size on an iPhone, the open screen follows at once.
- **Landscape.** I opened every dialog, menu and card on the iPhone SE on its side. Dialogs stay in landscape, and the controls stay clear of the camera. With the keyboard open, you see what you type and the first search result, and a dialog's buttons move beside the text field. The iPhone picks dates with wheels there, because its calendar pushed the OK button off the screen. A place's card stays below the search field. An open menu closes when the phone turns.
- **Small phones.** Many Android phones are 360 dp wide, and Android's largest display size makes them 320 dp wide. I gave the emulator both widths, upright and on its side, at normal and double text size. A place's card always shows the whole name. When the rest doesn't fit, all of it scrolls: name, buttons, directions. At a bus stop the next buses come before the button. On its side, Android picks times with wheels, because its clock pushed the OK button off the screen. Google's keyboard hides the app behind its own text field there, so I also checked dialogs in a test build without that field. The line you type stays whole, with the main button beside it.
- **iPad.** On an iPad mini simulator I pasted the schedule, read the picture, and opened a place card, the forms and the date picker, upright and on its side. Everything fits, and dialogs and sheets keep a readable width.
- **Typing.** Notes and pasted schedules of many lines keep the line in use in view, also after the phone turns.
- **Screen reader.** With TalkBack on, the Undo message has a Dismiss action that keeps the change. The iPhone simulator has no VoiceOver, so I used a debugger there. VoiceOver's close gesture closed a dialog, the date picker, a sheet and both kinds of menu, and the app handed "Enter the course, like CSE 130." to iOS to read out. On the four tabs and the week page, a screen reader gets every button that the Flutter app has.

### Known gaps

- A screen reader can't reach a single pin, because the map draws its pins itself. The map offers each class of the day as an action instead, and the map button on each class in Today opens the same card. I have not tried those actions with TalkBack or VoiceOver.
- On Android, changing the phone's text size, display size or language while Classmap is open starts its screen again. It opens on the Map tab, and an import you haven't saved is gone. Saved classes stay. The Flutter app keeps its place.
- I have not tried a physical phone, VoiceOver itself, a picture taken with a phone's camera, or an Android version before 16.

## Bus stops and room feedback on both phones

On December 26, 2026, I checked a development build of the `feat/expo-departures` working tree on the iPhone 18 Pro simulator (iOS 27.2) and the Pixel 9a emulator (Android 16). A stand-in server on my Mac played the bus service, so the buses in the two pictures are invented.

- Bus stop on [iPhone](ios/bus-stop.png) and [Android](android/bus-stop.png): the next buses from both sides of the road at Kresge College.
- The stand-in server sent scheduled times only, a stale feed, no live feed, an empty list, buses without a route or sign, and errors. The card said so each time. After an error, Try again loaded the buses.
- I stopped the server while buses were listed. The card said that the times aren't updating, marked each prediction as "Not updated lately" 90 seconds after METRO's last update, and showed the error 90 seconds after the last answer. When the only listed bus left during that time, the card did not claim that no more buses come.
- Answers with another stop's buses, or with times in microseconds, showed the error.
- The app asked for both platforms every 20 seconds. It stopped in the background and asked again on return.
- A tip kept its text after a "too much feedback" answer and was sent on the second try. The request held the room, the kind and the note.
- On a slow connection, I marked a room easy to find, closed it and opened it again. One vote was sent. A note can't change while it is being sent; Android's keyboard still could until I fixed it.
- With Google's keyboard open on Android, the form and the tab bar stay above it. Before this change the keyboard covered the Send button.
- With very large text, each bus takes three lines and no word is cut.
- With the live service, Science Hill showed route 11 at 6:23 AM as "7:06 AM · Live", the same prediction as in the service's own answer. At 8:22 AM, The Farm showed live times for routes 18 and 20.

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
