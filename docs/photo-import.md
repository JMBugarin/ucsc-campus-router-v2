# Reading a schedule from a picture

**Read a photo** on the Schedule tab takes a screenshot or photo of your schedule (the MyUCSC Class Schedule page, or a phone calendar or timetable app). The phone reads it itself, with Apple's Vision text recognition on an iPhone and ML Kit's bundled Latin text model on Android. The app then turns the text into classes. It is free and needs no account or key, and the reading itself works offline. The picture never leaves the phone, and neither does anything it read: the rooms are checked against the campus data bundled with the app.

| Check your classes | Editing a class |
|---|---|
| <img src="screenshots/mobile/ios/photo-review.png" width="200" alt="The Check your classes screen: six classes read from an invented picture, one marked because its room isn't known, with the room search's match one tap away"> | <img src="screenshots/mobile/ios/class-editor.png" width="200" alt="Changing the days, times, room and dates of a class before saving"> |

Nothing is saved until you tap Save on the **Check your classes** screen:

- Each class can be edited (course, type, days, times, room, dates) or removed, with Undo. Cancel throws the whole import away.
- A class the reading was not sure of is outlined and says why (`The days may be wrong`, `AM or PM was guessed`). A class that cannot be saved yet, such as one with no times, is outlined in red and Save waits.
- A room that cannot be placed is marked. The room search's best match is one tap away (`Use Porter Academic Building 148`), and `Find the room` opens the full search.
- A picture that shows no dates (the card layouts tried here showed none) takes the term's dates from the current term, or you choose them.

A picture that cannot be read says so and adds nothing: one with no text, text that is not a schedule, a blurry picture, or one over 120 megapixels. A very large picture is shrunk before it is read, and a table cut off part way down gives the rows that are there. I tried each of these with the Flutter app in the Simulator, and the blank, unreadable and oversized pictures again on both phones.

## Both phones, December 2026

Both readers apply the picture's orientation, limit the longest side to 4,096 pixels and reject pictures over 120 megapixels.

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

The same four classes recur across layouts. The Android numbers include the repair below. Without it, ART 20 loses its Friday on one phone card.

ML Kit often reads the F at the end of a day code as an E. On Android the app tries reading the days with an F in its place. For example, it fills in Monday, Wednesday and Friday for `MWE`.

If the days stay the same and include Friday, the app skips the extra check. Otherwise it looks for a possible Friday in the days it chose and in words joined to them by spaces, commas, slashes, `&` or `and`. If it finds one, it shows “The days may be wrong.” This can flag correct text such as `WE TH`, `MOWE` or a title ending in `E` right beside the days. Day names are left alone except for `TUE`. It stays Tuesday, with a warning unless the picture shows another day name such as `WED`.

For `WE` the app fills in Wednesday and Friday, or just Wednesday if the picture has days printed like `MO`, `FR` or `WED`. In a table it keeps a possible Friday with the preceding day in Days or Days & Times when the gap is less than one and a half line heights. A time after the word can also place it under the right heading. The app asks you to check any class where it moved a word into the day column. A room starting with a separate `E` can lose that letter if the columns are close together. If the preceding day code already includes Friday, as in `MWF E Baskin Woodshop 120`, the room keeps its `E`.

I also read three larger sets of invented screenshots with six classes each, in Arial, Helvetica, San Francisco, Helvetica Neue, Verdana and Roboto at 30, 36, 42 and 48 pixels. Seeds 7 and 31 are 60 pictures each, drawn as cards and tables. The third set is 112 pictures of classes that meet on Wednesday, 448 of 672 also on Friday. It adds cards with a class type before the days, with a bullet, a comma or a bar after them, with times like `9:20AM`, and with everything on one line. Each cell counts wrong classes, how many of those were marked for review, and missing classes.

| Set | Classes | iOS | Android without the repair | Android |
| --- | --- | --- | --- | --- |
| Seed 7 | 360 | 4, 3, 1 | 22, 2, 9 | 9, 2, 1 |
| Seed 31 | 360 | 0, 0, 0 | 25, 5, 4 | 15, 5, 0 |
| Wednesdays and Fridays | 672 | 21, 4, 13 | 102, 11, 23 | 34, 15, 10 |

Without the repair, a Friday was lost without a mark in 18 classes of the first two sets and in 68 of the third, 30 of those in Roboto. With it, all 86 have the right days and a mark.

What still goes wrong, mostly without a warning:

- A bar before the time, as in `MWF | 9:20 AM`, fails on both phones. The reader can take the bar for a 1 or an I, which changes the time or the course, or drops the class. Of 84 such classes, 27 were wrong or missing on iOS and 20 on Android.
- A course number can lose its end, as in `FILM 1` for `FILM 115A`. That happened to 3 classes of 1,392 on Android and to none on iOS. On iOS, 4 had a wrong or an extra character.
- ML Kit can read a bullet as a dash or a dot, which stays in front of the room name.
- A name or a room that looks like a day code is added to the days when it stands right beside them, such as an instructor called `MO` or a room `WE 120`. I found this with made-up text, not in the pictures. It happens on both phones.

A room the campus data doesn't know does get a warning, so the review screen caught most misread rooms.

I also tried a rotated JPEG made from a card, both system pickers, cancel, save, a blank image and an oversized image. To check the unreadable file message, I replaced the picker's cached copy with invalid bytes. Both picker cache folders were empty afterward. I didn't try a physical phone, a camera photo, a cloud-only image or a real schedule.

[ML Kit collects usage data](https://developers.google.com/ml-kit/android-data-disclosure). I found no ML Kit switch to disable collection. The Android manifest removes Google DataTransport's backend discovery service and both upload schedulers across the app. On the emulator, recognition worked with Wi-Fi and mobile data off. DataTransport logged that the CCT backend was unregistered and its database held zero events. ML Kit still stored a local instance ID and attempted to log metrics. Android's own counters showed that a release build sent and received 0 bytes during two readings. I didn't capture the traffic or check other SDK versions.

## Earlier measurements on the iPhone

These come from October 2026. The app was the Flutter app that this one replaced, and its reader ran on a Python server. The rules were ported twice since then, to Dart and to TypeScript, and give the same answers on the recorded readings.

I drew invented schedules in six layouts (MyUCSC's page at several sizes, phone-style cards in light and dark, a compact table, an export with a row for each day, cards with everything on one line, and cards that label each field), read them through the app in the iOS Simulator with the real Vision framework and the bundled campus data, and compared the review screen with what each picture says. A class counts as right only if its course, days, start, end and room text all match. Each set was 23 pictures that had not been read before:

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

These are invented pictures in fonts and layouts the project chose, so they flatter real use: they say nothing about glare, a tilted photo of a screen, heavy compression, another app's layout or any language but English. They did not exercise the system photo picker, a photo kept only in iCloud or a HEIC photo from the camera. The one try on a real phone did worse: it read 4 of the 6 classes on a photographed synthetic schedule ([device runs](iphone-beta.md#device-runs)). It has not been tried on a real schedule. The pictures and the scripts that drew and scored them are not in the repository; the readings recorded from 22 pictures like them are, in `mobile/src/test/fixtures/ocr`, and run in CI. Reading takes about a second in the Simulator on a Mac.
