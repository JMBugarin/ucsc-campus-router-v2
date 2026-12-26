# Reading a schedule from a picture

On iOS, **Read a photo** on the Schedule tab takes a screenshot or photo of your schedule (the MyUCSC Class Schedule page, or a phone calendar or timetable app). The phone reads it itself with Apple's Vision text recognition, and Dart code in the app turns the text into classes. It is free and needs no account or key, and the reading itself works offline. The picture never leaves the phone, and neither does anything it read: the rooms are checked against the campus data bundled with the app.

| Check your classes | A class to look at |
|---|---|
| <img src="screenshots/12-import-review.png" width="200" alt="The Check your classes screen listing three classes read from an invented picture"> | <img src="screenshots/13-import-marked.png" width="200" alt="A class marked for the student to look at, with the room search's match one tap away"> |

Nothing is saved until you tap Save on the **Check your classes** screen:

- Each class can be edited (course, type, days, times, room, dates) or removed, with Undo. Cancel throws the whole import away.
- A class the reading was not sure of is outlined and says why (`The days may be wrong`, `AM or PM was guessed`). A class that cannot be saved yet, such as one with no times, is outlined in red and Save waits.
- A room that cannot be placed is marked. The room search's best match is one tap away (`Use Porter Academic Building 148`), and `Find the room` opens the full search.
- A picture that shows no dates (the card layouts tried here showed none) takes the term's dates from the current term, or you choose them.

**How well it works.** Invented schedules were drawn in six layouts (MyUCSC's page at several sizes, phone-style cards in light and dark, a compact table, an export with a row for each day, cards with everything on one line, and cards that label each field), read through the app in the iOS Simulator with the real Vision framework and the bundled campus data, and the review screen was compared with what each picture says. A class counts as right only if its course, days, start, end and room text all match. Each set was 23 pictures that had not been read before:

| Layout | Set 1, before any fix | Set 2, after set 1's fixes | Set 3, final code |
|---|---|---|---|
| MyUCSC Class Schedule page | 20 of 26 | 18 of 30 | 28 of 28 |
| Phone cards | 16 of 16 | 16 of 16 | 16 of 16 |
| Compact table | 34 of 36 | 29 of 31 | 37 of 37 |
| One row for each day | 20 of 23 | 20 of 21 | 20 of 20 |
| Days, times and room on one line | 29 of 30 | 27 of 29 | 29 of 29 |
| Cards that label each field | 12 of 12 | 12 of 12 | 11 of 12 |
| **All** | **131 of 143 (92%)** | **122 of 139 (88%)** | **141 of 142 (99%)** |

Set 1's mistakes led to the first repairs and set 2's to the rest; set 3 was read once, on the final code. Every wrong class was marked for review except two in set 1, where a course number read with a letter O split one class in two. The mistakes were mostly letters misread in room names (`Clrm` read as `CIrm`), an end time the phone did not read, and table headings it misread. In set 3, 24 of the 141 right classes were marked anyway, 17 of them because the campus data did not know the way the picture wrote a room (`BE 156` where it expects `J Baskin Engr 156`); the room search finds those.

These are invented pictures in fonts and layouts the project chose, so they flatter real use: they say nothing about glare, a tilted photo of a screen, heavy compression, another app's layout or any language but English. They did not exercise the system photo picker, a photo kept only in iCloud or a HEIC photo from the camera. The one try on a real phone did worse: it read 4 of the 6 classes on a photographed synthetic schedule ([device runs](iphone-beta.md#device-runs)). It has not been tried on a real schedule. The pictures and the scripts that drew and scored them are not in the repository; the readings recorded from 22 pictures like them are, in `app/test/fixtures/ocr`, and run in CI. Reading takes about a second in the Simulator on a Mac. Android has no reader yet, so the button is not shown there.

A picture that cannot be read says so and adds nothing: one with no text, text that is not a schedule, a blurry picture, or one over 120 megapixels. A very large picture is shrunk before it is read, and a table cut off part way down gives the rows that are there; each of these was tried in the Simulator.

The measurements above were taken before the schedule reader moved from a Python server into the app. The app's reader gives the same answers on the recorded cases (`app/test/port_parity_test.dart`), but the six layouts were not read again.

## Expo app

The Expo app uses Apple Vision on iOS and ML Kit's bundled Latin text model on Android. Both apply the picture's orientation, limit the longest side to 4,096 pixels and reject pictures over 120 megapixels.

I ran two invented PNGs per layout from [draw.py](../mobile/scripts/test-pictures/draw.py) through each native module and the same TypeScript parser. Each picture had two classes. I checked the course, days, start, end and room against the drawing.

| Layout | iPhone 18 Pro simulator, iOS 27.2 | Pixel 9a emulator, API 36 |
| --- | --- | --- |
| MyUCSC Class Schedule | 4/4 | 4/4 |
| Phone cards | 4/4 | 4/4 |
| Compact table | 4/4 | 4/4 |
| One row per day | 4/4 | 4/4 |
| Days, times and room on one line | 4/4 | 4/4 |
| Cards with field labels | 4/4 | 4/4 |
| Total | 24/24 | 24/24 |

The same four classes recur across layouts. I replayed the original Android readings after correcting a missing Friday for ART 20. ML Kit can read MWF as MWE and WF as WE. When either appears before a time, the app now restores Friday and marks the class for review. WE could mean Wednesday alone.

I also checked two sets of 60 invented screenshots with six classes each, drawn as cards and tables in Arial, Helvetica, San Francisco, Helvetica Neue, Verdana and Roboto at 30, 36, 42 and 48 pixels. Each cell below counts wrong rows, how many of those were marked for review, and missing rows separately.

| Set | iOS before | iOS after | Android before | Android after |
| --- | --- | --- | --- | --- |
| Seed 7 | 4, 3, 1 | 4, 3, 1 | 22, 2, 9 | 9, 2, 1 |
| Seed 31 | 0, 0, 0 | 0, 0, 0 | 26, 5, 4 | 15, 5, 0 |

All 18 Friday repairs were marked. Room spelling and spacing still caused errors without a warning.

I also tried a rotated JPEG made from a card, both system pickers, cancel, save, a blank image and an oversized image. To check the unreadable file message, I replaced the picker's cached copy with invalid bytes. Both picker cache folders were empty afterward. I didn't try a physical phone, a camera photo, a cloud-only image or a real schedule.

[ML Kit collects usage data](https://developers.google.com/ml-kit/android-data-disclosure). I found no ML Kit switch to disable collection. The Android manifest removes Google DataTransport's backend discovery service and both upload schedulers across the app. On the emulator, recognition worked with Wi-Fi and mobile data off. DataTransport logged that the CCT backend was unregistered and its database held zero events. ML Kit still stored a local instance ID and attempted to log metrics. I didn't capture network traffic or check other SDK versions.
