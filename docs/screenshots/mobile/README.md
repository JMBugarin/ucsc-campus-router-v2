# Classmap screen checks

The classes in these pictures are invented. All times are Pacific.

## Main screens on both phones

On December 28 and 29, 2026, after the app got the design of the web app, I went through it again on an iPhone 18 Pro simulator (iOS 27.2) and a Pixel 9a emulator (Android 16). I pasted these four classes, which run to March 12, 2027, and chose Casa Primera at Stevenson College as home.

| Class | Days | Time | Room |
| --- | --- | --- | --- |
| BIO 5 Laboratory | Monday and Wednesday | 9:20 AM–12:25 PM | Thimann Lab 003 |
| ART 20 Lecture | Weekdays | 2:40–3:45 PM | Kresge Acad 3201 |
| CSE 130 Lecture | Tuesday and Thursday | 5:40–6:45 PM | J Baskin Engr 156 |
| MUS 11 Seminar | Every day | 7:30–8:40 PM | Thim Lecture 003 |

For the pictures I set the clock to Monday, January 4, 2027, 2:58 PM. ART 20 is on then, and MUS 11 is next.

On December 31, 2026, I took the iPhone pictures of the day, the week, the schedule, the map, a room, directions and Settings again, after the app got its three tabs and its own directions. They show that night's classes. The other pictures, and all from Android, still show the four tabs of December 29.

| Screen | iPhone | Android |
| --- | --- | --- |
| A day of the schedule | [today](ios/today.png) | [today](android/today.png) |
| Week | [week](ios/week.png) | [week](android/week.png) |
| Map with the pins of the classes | [map](ios/map.png) | [map](android/map.png) |
| Directions: a drive, and the walk from the lot | [directions](ios/directions.png) | |
| A class's room, opened from the day | [map-place](ios/map-place.png) | [map-place](android/map-place.png) |
| Schedule | [schedule](ios/schedule.png) | [schedule](android/schedule.png) |
| Add a class | [add-class](ios/add-class.png) | [add-class](android/add-class.png) |
| Settings | [settings](ios/settings.png) | [settings](android/settings.png) |
| Review of six classes read from a picture | [photo-review](ios/photo-review.png) | [photo-review](android/photo-review.png) |
| Editing a class in that review | [class-editor](ios/class-editor.png) | |
| Map search with the phone on its side | [landscape-search](ios/landscape-search.png) | |

The day view pins the classes of that day. The Map tab pins the rooms of the current quarter until you search. Both reviews come from the same picture. Google's ML Kit was unsure of the days of one class that Apple's Vision read well, so Android asks you to look at three classes and the iPhone at two.

- **Light and dark.** I opened every page in both. On Android I also changed the phone's setting with the app open, in the background and closed, and each page came back in the new colors. After about one change in 200, the marker of the chosen place was an empty ring until you zoomed. That is fixed: it did not happen in the next 640 changes.
- **Contrast.** I measured the smallest text in screenshots with forest, a pale plaza, many labels and water behind the panel. The lowest was 5.0:1 on both phones.
- **Large text.** At the iPhone's largest size and at twice the normal size on Android, I went through every page and dialog. Text wraps, and a dialog scrolls when it doesn't fit.
- **On its side.** Every page and dialog, on both. The panel moves to the left and the map stays beside it. While you type on Android, you see the app and not only the keyboard's own text field.
- **Small phones.** Many Android phones are 360 dp wide, and Android's largest display size makes them 320 dp wide. I gave the emulator both widths, upright and on its side, at normal and double text size. The small iPhone was an iPhone SE, which is 375 points wide. For 320 points, the narrowest an iPhone can be, I made the app's window narrower on it.
- **iPad.** Every page and dialog on an iPad mini simulator, upright and on its side.
- **Settings of the phone.** Reduce Transparency, Increase Contrast and Reduce Motion on the iPhone, and animations off on Android.
- **The iPhone again on December 29, 2026.** After the last changes to colors, switches, buttons and the review's close button, I went through them in light, dark and the largest text, at 402 and 320 points. I also tapped twice fast on everything that opens something, and only one window opened each time. I found and fixed five things:
  - Discarding an import while the tip on a class was still being sent left an empty window over the app, and nothing could be tapped.
  - At 320 points the calendar lost its Saturday column. It uses wheels there now.
  - At the largest text, "Couldn't save your classes on this phone." had almost no room and its Try again button was off the screen.
  - At the largest text, only the first word of the message under Skip a day was visible.
  - The number of today was hard to read in the dark calendar.
- **Back on Android.** The back button closes the open dialog first, then the place, then the search, and leaves the app from the Map tab.
- **After the last corrections.** On December 29 I looked at the corrected colors on Android again, in light and dark: disabled buttons, switches, selected text, the date and time dialogs, and the pins. I opened the photo picker, the file list, the date and time dialogs, the class form and the room finder, and closed each one by its button, by Back, by leaving the app and by turning the phone. Each one opened again on the next tap. One fault turned up: if you tapped a pin and then a tab at once, the pin's page could cover that tab. That is fixed, and it did not happen in the next 12 tries.
- **Update from the app before the new look.** I gave that app the four classes, a home, a lead time and a skipped day, turned reminders on, and installed the new one over it on Android. Everything stayed, and the 12 alarms had the same times, each once.

On December 26, 2026, before the new look, I also checked these on both phones:

- **Update from the Flutter app.** I gave the Flutter app classes, a home, a lead time and a skipped day, turned reminders on, and installed this app over it. Both phones kept everything. The iPhone's 15 pending reminders became 15 with the same identifiers. On Android the 15 old alarms were gone, and 15 new ones had the same times.
- **Adding classes.** I pasted a schedule, opened a calendar file, a broken one and an empty one, and read a picture.
- **Maps.** These captures predate in-app directions. The Map tab now plans trips locally and asks for permission only on My location.
- **Screen reader.** With TalkBack on, the Undo message has a Dismiss action that keeps the change. The iPhone simulator has no VoiceOver, so I used a debugger there. VoiceOver's close gesture closed a dialog and the date picker, and the app handed "Enter the course, like CSE 130." to iOS to read out.

### Known gaps

- A screen reader can't reach a single pin, because the map draws its pins itself. The map offers each class of the day as an action instead, and each class in the day view opens the same page. I have not tried those actions with TalkBack or VoiceOver.
- On Android, changing the phone's text size, display size or language while Classmap is open starts its screen again. It opens on the map, and an import you haven't saved is gone. Saved classes stay.
- Android can close Classmap's screen and keep the app running. If you change the phone from light to dark at that moment, the app opens in the right colors, but it misses the next change while it is open. The change after that works again.
- On an iPhone, if you change the text size from the largest to normal while Classmap is open, the example text in the Course field sits too low until you open the app again.
- The iPhone's calendar writes the names of the weekdays in a gray of its own, which has 3.3:1 on the light dialog. The app can't change it.
- In dark, the number of today is weaker than the others in that calendar. If you choose today, it has 3.3:1, because the iPhone writes it in white on the app's blue. If you choose another day, today is blue and has 3.7:1 to 4.1:1. A lighter or darker blue makes one of the two worse.
- At 320 points and the largest text, an iPhone breaks a few long words inside, such as Appearance and Wednesday.
- I have not tried a physical phone since the new look, VoiceOver itself, a picture taken with a phone's camera, or an Android version before 16.

## Bus stops and room feedback on both phones

On December 26, 2026, I checked a development build of the `feat/expo-departures` working tree on the iPhone 18 Pro simulator (iOS 27.2) and the Pixel 9a emulator (Android 16). A stand-in server on my Mac played the bus service, so its buses were invented. I took the two pictures again on December 28, with the new look and invented buses.

- Bus stop on [iPhone](ios/bus-stop.png) and [Android](android/bus-stop.png): the next buses from both sides of the road at Kresge College.
- The stand-in server sent scheduled times only, a stale feed, no live feed, an empty list, buses without a route or sign, and errors. The app said so each time. After an error, Try again loaded the buses.
- I stopped the server while buses were listed. The app said that the times aren't updating, marked each prediction as "Not updated lately" 90 seconds after METRO's last update, and showed the error 90 seconds after the last answer. When the only listed bus left during that time, it did not claim that no more buses come.
- Answers with another stop's buses, or with times in microseconds, showed the error.
- The app asked for both platforms every 20 seconds. It stopped in the background and asked again on return.
- A tip kept its text after a "too much feedback" answer and was sent on the second try. The request held the room, the kind and the note.
- On a slow connection, I marked a room easy to find, closed it and opened it again. One vote was sent. A note can't change while it is being sent; Android's keyboard still could until I fixed it.
- With Google's keyboard open on Android, the form stays above it. Before that the keyboard covered the Send button.
- With very large text, each bus takes three lines and no word is cut.
- With the live service, Science Hill showed route 11 at 6:23 AM as "7:06 AM · Live", the same prediction as in the service's own answer. At 8:22 AM, The Farm showed live times for routes 18 and 20.

## Reminders on both phones

On December 26, 2026, I checked reminders on the iPhone 18 Pro simulator (iOS 27.2, development build) and the Pixel 9a emulator (Android 16, release build) with invented classes.

- [iPhone](ios/reminder.png) and [Android](android/reminder.png) show the test notification from Settings, taken again on December 29 with the new look.
- With the app in the background, the iPhone's reminder for a 4:16 AM class came at 4:06 with sound.
- With the app closed, Android's reminders came on the second, with sound and vibration. One still came after I restarted the emulator and left the app closed.
- Android 16 muted a reminder that came while an earlier one was still in the list. Reminders now share [one group](android/reminders-group.png), and each one makes a sound. The picture shows the group on Tuesday, January 5, at 5:30 PM, ten minutes before CSE 130.
- Turning reminders on asks to send notifications. From Android 12 on, the app then opens the phone's Alarms & reminders page if that permission is missing. Without it, reminders still work but can come a few minutes late.
- With notifications blocked, the switch stays off and the app says where to allow them. I checked this on both.
- Tapping a reminder opens the app.
- The Android release build asks for six Android system permissions, down from 27. Android counted no network traffic by the app during these checks, which left the map closed. The Firebase code inside `expo-notifications` sent nothing in that time.
