# Reading a schedule from a picture

**Read a picture** on the Schedule tab takes a screenshot or photo of your schedule (a class page of MyUCSC, or a phone calendar or timetable app). The phone reads it itself, with Apple's Vision text recognition on an iPhone and ML Kit's bundled Latin text model on Android. The app then turns the text into classes. It is free and needs no account or key, and the reading itself works offline. The picture never leaves the phone, and neither does anything it read: the rooms are checked against the campus data bundled with the app.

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

The same four classes recur across layouts.

## Days, bars and names

Text recognition often joins words that stand close together, and it reads a printed bar as an l, an I or a 1. The app first separates the days, the time, the room and the marks between them, so `MWI9:20 AM` becomes `MW | 9:20 AM`. A 1 stuck to the hour can be a bar or part of the time. The app takes the reading that gives a normal class time. If both do, as in `MWF12:40 PM - 3:45 PM`, it goes by the other bars in the picture and asks you to check. A 1 can also begin an address. If the picture says `14:251 Main St 5` and there are no other bars, the app keeps `14:25` and `1 Main St 5` and asks you to check. With other bars on the page, it may treat the 1 as a bar and ask you to check the room.

The last letter of a short word before the time, as in `Wei` or `F1`, counts as a bar only if the picture shows bars in that place on other lines. The app compares the days and time on each line before and after separating the words. It asks you to check changes such as an extra Wednesday from the instructor’s name in `Mo Wei`.

If `- TBA` follows a time, it can refer to the instructor. The app looks on the next line for a room such as `BE 152`. If the next class might need that line as its course code, check both classes.

Day words beside each other are one list if they are in week order and written the same way, such as `M, W, F`, `Tu/Th` or `Mon • Wed`. The app also reads a list written in mixed ways, such as `Tues Th`, but asks you to check the days. For a range such as `M - F` it fills in the days between and asks too.

In a table, the app checks the instructor heading and the gap to the surname before extending a list of days. It keeps the Friday in `M W F` but reads `M W` followed by `F Smith` under Instructor as Monday and Wednesday. If the initial could belong to either column, check the days.

A name or a room that looks like days is left out of them, such as `SU, T.`, `E&MS B206`, `WE 120` or `R Carson Acad 240`. If leaving it out changes the days, as in `SU, T. M`, the app asks you to check.

An F at the end of a day code often comes back as an E. `MWE` can only be `MWF`, so the app fills in Monday, Wednesday and Friday and asks you to check. ML Kit makes this mistake the most, so on Android the app also tries an F for the E in other day codes.

If the days stay the same and include Friday, the app skips the extra check. Otherwise it looks for a possible Friday in the days it chose and in words joined to them by spaces, commas, slashes, `&` or `and`. If it finds one, it shows “The days may be wrong.” This can flag correct text such as `WE TH`, `MOWE` or a title ending in `E` right beside the days. Day names are left alone except for `TUE`. It stays Tuesday, with a warning unless the picture shows another day name such as `WED`.

For `WE` the app on Android fills in Wednesday and Friday, or just Wednesday if the picture has days printed like `MO`, `FR` or `WED`. In a table it keeps a possible Friday with the preceding day in Days or Days & Times when the gap is less than one and a half line heights. A time after the word can also place it under the right heading. The app asks you to check any class where it moved a word into the day column. A room starting with a separate `E` can lose that letter if the columns are close together. If the preceding day code already includes Friday, as in `MWF E Baskin Woodshop 120`, the room keeps its `E`.

## Subjects and early hours

The app knows the 89 subjects in UCSC's [catalog](https://catalog.ucsc.edu) and in the [class search](https://pisa.ucsc.edu/class_search/) from fall 2025 to winter 2027. A course with any other subject is usually a misread one, such as `HAUC 10D` for `HAVC 10D`, so the app says `The course may be wrong`. You can still save it. A subject that UCSC adds later gets this question until it is in the list. So does one that UCSC dropped, such as `AMST`, which its how-to guides still show.

A class that starts before 7 AM gets a question too. The start is usually misread, as in `3:00 AM` for `8:00 AM`.

## Larger sets

I also read larger sets of invented screenshots with six classes each, at 30 to 48 pixels in Arial, Helvetica, San Francisco, Helvetica Neue, Verdana and Roboto (the capitals set has four of these fonts). About a third have a dark background.

- Seeds 7, 31 and 97 are 60 pictures each, drawn as cards and tables.
- The next 112 pictures show classes that meet on Wednesday, 448 of 672 also on Friday. They add cards with a class type before the days, with a bullet, a comma or a bar after them, with times like `9:20AM`, and with everything on one line.
- 24 pictures have day codes in capitals, such as `TUTH`.
- 72 pictures have bars, bullets and slashes around and between the days, and teachers and rooms with names that look like days.

I counted these before I added the rules in the sections below. Each cell counts wrong classes, how many of those were marked for review, and missing classes. The web column is the web map's reader. It has the same rules and gets its text from Tesseract.js, which I ran in Node with the model and settings the site uses.

| Set | Classes | iOS | Android | Web |
| --- | --- | --- | --- | --- |
| Seed 7 | 360 | 2, 1, 0 | 9, 2, 1 | 42, 36, 0 |
| Seed 31 | 360 | 2, 2, 0 | 19, 1, 1 | 46, 39, 0 |
| Seed 97 | 360 | 4, 2, 1 | 9, 0, 0 | 45, 40, 2 |
| Wednesdays and Fridays | 672 | 3, 0, 0 | 15, 5, 0 | 17, 17, 1 |
| Day codes in capitals | 144 | 0, 0, 0 | 7, 1, 0 | 11, 11, 0 |
| Bars, bullets, slashes and names | 432 | 5, 4, 0 | 14, 6, 2 | 18, 16, 4 |
| Total | 2,328 | 16, 9, 1 | 73, 15, 4 | 179, 159, 7 |

I wrote the rules for bars, lists and names against another set from the same script and used the last row only to score them. Before those rules, 350 of its 432 classes were right on iOS, 292 on Android and 319 on the web. Now 427, 416 and 410 are.

The reader also asked for a check on 43 correct classes on iOS, 205 on Android and 151 on the web.

What still goes wrong without one of those marks:

- A misread room name is the most common mistake on Android, mostly one character or a space, as in `Soc Sci2 075`. It happened to 47 classes there, 1 on iOS and 8 on the web. The campus data doesn't know 54 of these 56 rooms, so the review screen warns about them. The other two still lead to the right room.
- A course number can lose, gain or change a character, as in `FILM 1` for `FILM 115A`. That happened to 5 classes on iOS, 11 on Android and 5 on the web.
- A class can be missing: 1 on iOS, 4 on Android and 7 on the web.
- A teacher whose whole name is a day code, such as `SU`, can be taken for the days when it stands right beside them. That happened once on iOS and once on the web.
- On the web, six classes that end at 9:05 came out as 9:06.

In a table, Tesseract often misses a short day code altogether. The class then has no days and can't be saved until you pick them. That is 143 of the 179 wrong classes on the web.

I also tried a rotated JPEG made from a card, both system pickers, cancel, save, a blank image and an oversized image. To check the unreadable file message, I replaced the picker's cached copy with invalid bytes. Both picker cache folders were empty afterward. I didn't try a physical phone, a camera photo, a cloud-only image or a real schedule.

[ML Kit collects usage data](https://developers.google.com/ml-kit/android-data-disclosure). I found no ML Kit switch to disable collection. The Android manifest removes Google DataTransport's backend discovery service and both upload schedulers across the app. On the emulator, recognition worked with Wi-Fi and mobile data off. DataTransport logged that the CCT backend was unregistered and its database held zero events. ML Kit still stored a local instance ID and attempted to log metrics. Android's own counters showed that a release build sent and received 0 bytes during two readings. I didn't capture the traffic or check other SDK versions.

## Tables with narrow columns

When the columns of a table are close together, text recognition often reads neighboring cells as one line. The app estimates where each word of that line starts, so a word can land under the next heading. That used to lose classes. The `113` of `ECON 113` went to the next column, the row had no course, and the app didn't say so.

Now the end of a cell stays with the word before it. A course number stays with its subject, and a room number with its building. The first word of a cell can be far left of a centered heading. The app moves it to its column if the cell before it is complete and the gap after that cell is wide. A cell that stands under only one heading goes to that column as a whole, so the `F` of `F Smith` under `Instructor` is not a Friday.

Some misread cells still look fine. The app asks about a class if its room ends where a number should follow, as in `Crown Classroom`, if a clock or a dash is left over beside its time, or if its days go on with a word that is no day, as in `Mo,wWe`.

After assigning the words to rows, the app checks for unused days and times and for rows missing either field. When a nearby class gets its days or time from a different line, the app can ask you to check that class too.

A row with days or a time whose course can't be read becomes a class to check. If only one of its days, time and room can be read, a note shows how the row starts. Its words no longer join the class above or below. A row without a course can also be a second meeting of the class above. The app fills in that course and asks you to check.

A picture can start in the middle of a table. The app reads the rows above the first headings with the columns of the table below them and asks you to check the course.

A table can have `Class` on the left and `Section` far to its right, with a title between them. The app took such a `Class` for a word of the menu beside a MyUCSC page, so you had to type every course. It now does that only if another heading names the courses.

A sentence above a list can name columns too. `Room and time of each class can change before the start of the quarter` used to count as headings, and the classes below it were lost. It no longer does.

These counts come from tables that I drew, not from photos. macOS Vision and Tesseract.js read them, and I didn't run them on either phone. The first set has 240 tables in six fonts. Eight more sets of 320 tables showed me other faults, and I fixed what I could. I drew the last set after I had finished the rules of that day. It has 16 fonts that no other set has, random column orders, and mostly new day and time formats. The rows marked `now` are from December 28. I added rules after that and haven't read these sets again.

| Tables | Text from | Version | Right | Wrong, with a warning | Wrong, no warning | Missing |
| --- | --- | --- | --- | --- | --- | --- |
| First set, 240 with 1,200 classes | Vision | before | 1,143 | 36 | 1 | 20 |
| | | now | 1,184 | 15 | 1 | 0 |
| | Tesseract | before | 1,137 | 60 | 3 | 0 |
| | | now | 1,141 | 56 | 3 | 0 |
| Last set, 320 with 1,629 classes | Vision | before | 686 | 704 | 62 | 177 |
| | | now | 984 | 633 | 12 | 0 |
| | Tesseract | before | 660 | 787 | 52 | 130 |
| | | now | 794 | 798 | 34 | 3 |

A class is right if its course, days, times and room match the drawing. A room that the campus data doesn't know counts as a warning, because the review screen marks it. A class without a room counts as no warning. Its card only says `No room`.

What still goes wrong in the last set:

- The app doesn't know two of its six day formats, `M-W-F` and `Mondays & Wednesdays`. With Vision's text, all 496 classes with them have a warning.
- 47 of the 320 tables have centered headings. With Vision, none of their 236 classes was right before and 131 are now. Most of the others have one of those two day formats.
- 5 tables have `Class`, `Section` and `Type`. The app takes `Class` for the class numbers there, as on a MyUCSC page, so you have to type all 27 courses.
- 8 of the 12 wrong classes that Vision's text gives without a warning have a word behind the room that belongs to a column the app doesn't know, such as `Main` under `Campus`. 3 have a misread time, and one has a room without its number. Another 17 have a misread subject, which the app asks about.
- Tesseract misread the heading, the days and the time of one row, and the app still skips that row without a word. The other 2 missing classes are on the review screen with a warning. So much of them is misread that I couldn't match them to the drawing.

The other layouts read as before. I drew the 12 pictures from [draw.py](../mobile/scripts/test-pictures/draw.py) in 16 fonts, and all 384 classes came out the same with both versions.

## The class pages of MyUCSC

The course aligned with the table takes precedence over courses in a menu to its left. The app asks you to check the course if two titles fit. A section label such as `DIS 01A - Discussion` stays in the table even when its time is on the next line. A clock in the timing column also keeps a row from becoming a title.

The Class Schedule list is only one of the pages that a student can take a screenshot of. UCSC's [how-to guides](https://welcome.ucsc.edu/advising-enrollment/enroll/) for MyUCSC also show the shopping cart, the add, drop and swap pages, the week on the first page, and MyScheduler. Before this change the app read almost none of them.

These pages differ from the list in a few ways:

- The headings can stand in the middle of a wide column, with the text at its left edge. The app now takes the start of a column from the words under the heading.
- A course, a time or a room can go on in a second line of its cell. The app joins the lines of a cell. A row ends at the widest empty space.
- Days, time and room can share one cell, and a second meeting can stand under the first one. The app reads both and asks you to check the second.
- The shopping cart has the field `Enter Class Nbr` beside its table. The app leaves it out.
- On a wide screen the Class Schedule list has a menu on its left. `Browse Course Catalog` and `Enrollment Dates` used to count as headings, and an item beside a course title hid the title. The app now reads the table without the menu.
- The start and the end of a time can be on two lines, with the days between them. The app puts the two lines together, also if they are so close that they look like one.
- The last line of a room can be as near to the next class as to its own. If it is only a number and the room above has none, it belongs to the room above. The end of a time goes back to the class above in the same way, if the next class has a whole time without it.
- A class whose time is `TBA` doesn't take the time of the next one. If a word between two classes went to one of them and the nearer one has nothing in that column, the app asks about the class that got it.
- MyScheduler has a column for each part of the course name. If the app can't read those headings, it asks you for the course.

MyUCSC repeats the headings for each course. If `Days & Times` is misread in one table, the app now takes that column from the other tables. I changed the `&` in the first table of 80 drawn lists to an `8`. Before, 187 of their 432 classes were right. Now 424 are, as many as without the change.

Text recognition can also misread most of a heading row if the first class stands close below it. The classes of that table then got the name of the course above, without a warning. The app now finds such a table by its title and uses the columns of the table next to it. I misread the headings of one table in each of the same 80 lists. Before, 321 of the 432 classes were right and 69 were wrong without a warning. Now 424 are right and 6 are wrong without a warning, the same as with all headings.

I wrote the first rules with ten pictures from the guides, which show 30 classes, each at four sizes. The rows marked `now` below are from December 28, before later rules. After the guides I drew 400 new pages of these five kinds in random fonts, sizes and column widths. macOS Vision read all of them and Tesseract.js the first 100. The room check of the review screen counts as a warning here.

| Pages | Text from | Version | Right | Wrong, with a warning | Wrong, no warning | Missing |
| --- | --- | --- | --- | --- | --- | --- |
| Guides, 30 classes at four sizes | Vision | before | 12 | 74 | 0 | 34 |
| | | now | 107 | 11 | 0 | 2 |
| | Tesseract | before | 8 | 64 | 0 | 48 |
| | | now | 29 | 67 | 1 | 23 |
| Drawn, 400 pages with 2,127 classes | Vision | before | 438 | 1,506 | 13 | 170 |
| | | now | 2,032 | 82 | 12 | 1 |
| Drawn, 100 pages with 549 classes | Tesseract | before | 108 | 391 | 1 | 49 |
| | | now | 479 | 66 | 0 | 4 |

The drawn classes that are right now, by page:

| Page | Vision | Tesseract |
| --- | --- | --- |
| Class Schedule list | 424 of 432 | 103 of 108 |
| Shopping cart | 404 of 419 | 104 of 108 |
| Drop and swap | 397 of 420 | 103 of 106 |
| Week on the first page | 423 of 428 | 111 of 113 |
| MyScheduler | 384 of 428 | 58 of 114 |

The rules for the menu and for a time on two lines came after that, from other pages. To check them I then drew 160 more: 80 lists with a menu on the left, and 80 tables with a narrow time column. Tesseract.js read half of them.

| Pages | Text from | Version | Right | Wrong, with a warning | Wrong, no warning | Missing |
| --- | --- | --- | --- | --- | --- | --- |
| List with a menu, 443 classes | Vision | before | 303 | 138 | 1 | 1 |
| | | now | 439 | 3 | 1 | 0 |
| Narrow time column, 444 classes | Vision | before | 288 | 152 | 4 | 0 |
| | | now | 431 | 9 | 4 | 0 |
| List with a menu, 221 classes | Tesseract | before | 139 | 80 | 0 | 2 |
| | | now | 207 | 14 | 0 | 0 |
| Narrow time column, 228 classes | Tesseract | before | 91 | 134 | 0 | 3 |
| | | now | 211 | 16 | 1 | 0 |

What still goes wrong:

- In the 400 pages, 12 classes from Vision's text are wrong without a warning. 9 have `J Baskin Engr 152` with a misread or missing `J`, which still leads to the right room. 3 have a room without its number.
- On a very narrow page a teacher's name can join the room. The review screen says that it doesn't know the room.
- Tesseract, which the web map uses, reads only a quarter of the classes in the small, compressed pictures of the guides. It is weak on MyScheduler too.

I drew the pages after the guides and haven't tried a student's own page.

## Week views

A week view has a column for each day and a block for each class. MyUCSC's `Weekly Calendar View` and most calendar apps look like this. The app used to read the blocks as a list, so the classes had no days and it asked for each of them.

If a page gives no complete class, the app now looks for the names of days with the same distance between them. It reads each block under a name by itself, and equal blocks become one class on several days.

- Weekday names can sit anywhere in their columns. The app measures the spacing of their left edges, centers and right edges and uses the most consistent spacing. It compares grids that keep every name in its column and cut the fewest words. If a block changes days between those grids, check its days. If more than one word in twenty crosses a divider, the app skips that grid.
- In a narrow column a time or a room can go on in the next lines. The app joins them.
- Two events at the same time stand beside each other in one column. The app keeps their lines apart.
- A block that the phone doesn't read leaves a day out. A class of about an hour is usually on three days, and one of an hour and a half on two. With fewer days the app asks you to check them.
- The app also asks if the name of a day was not read, or if two blocks differ in one thing.
- If the picture ends inside Monday or Friday, the app asks about the days of every class.
- A photo with empty space beside a calendar that is itself cut inside Friday can still lose a class there without a question. It happens when another class fills the visible half of that day.
- If a class has a block on one more day but its time was not read, the app asks about its days.
- If it can read the hours at the left but not the names of the days, you get the classes without days and add them yourself.

On the website, Tesseract misses light text in dark boxes. If the first reading has no complete class, the website reads the picture again and decides for each part of it what is light and what is dark. It inverts a dark picture first, because Tesseract loses the light text otherwise.

The first reading finds no complete class on 292 of the dark pages that I drew, 279 of them calendars. They have 1,248 classes. Without inverting, the second reading got none of them right. Now 975 are right, 191 have a warning, 3 are wrong without one and 79 are missing. The app also asks about 205 of the right ones.

The counts in this section are from December 28. I drew 260 week views with 1,102 classes: a table like MyUCSC's, a calendar app, columns so narrow that the text wraps, and a calendar with other events beside the classes. I drew them after I had finished these rules. Only the inverting of dark pictures came later, and the counts include it. The room check of the review screen counts as a warning.

| Pages | Text from | Version | Right | Wrong, with a warning | Wrong, no warning | Missing |
| --- | --- | --- | --- | --- | --- | --- |
| Table, 256 classes | Vision | before | 0 | 235 | 0 | 21 |
| | | now | 217 | 39 | 0 | 0 |
| Calendar app, 255 classes | Vision | before | 0 | 152 | 0 | 103 |
| | | now | 234 | 20 | 0 | 1 |
| Narrow columns, 263 classes | Vision | before | 0 | 221 | 0 | 42 |
| | | now | 201 | 38 | 1 | 23 |
| With other events, 328 classes | Vision | before | 0 | 212 | 0 | 116 |
| | | now | 223 | 85 | 1 | 19 |
| Table, 256 classes | Tesseract | before | 0 | 0 | 0 | 256 |
| | | now | 203 | 32 | 4 | 17 |
| Calendar app, 255 classes | Tesseract | before | 0 | 0 | 0 | 255 |
| | | now | 197 | 38 | 1 | 19 |
| Narrow columns, 263 classes | Tesseract | before | 0 | 112 | 0 | 151 |
| | | now | 237 | 26 | 0 | 0 |
| With other events, 328 classes | Tesseract | before | 0 | 28 | 0 | 300 |
| | | now | 246 | 52 | 0 | 30 |

The app asks about 131 of the 875 classes that are right with Vision's text, and about 207 of the 883 with Tesseract's. Most are on the pages with other events.

Nearly all the missing classes are blocks that Vision or Tesseract skipped. The app can't tell that a class is missing if it has only one block. Other events with a time show up as classes without a course, and you delete them. A calendar that shows only the course in its blocks, without a time, still isn't read.

## Checks without pictures

I added more rules after December 28, for unusual headings, wrapped cells, menus and browser tabs. To check them I generated pages as words with positions, so text recognition had no part in these counts. They are from the web reader.

| Pages | Classes | Before, wrong without a warning or missing | Now |
| --- | --- | --- | --- |
| 600 new pages | 2,360 | 450 | 39 |
| 5,000 pages that I wrote the rules with | 17,847 | 3,759 | 413 |

In the new pages no class got worse without a warning. In the other 5,000, 21 classes did, 9 of them in week views. They were right, or had a warning, before.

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

These are invented pictures in fonts and layouts the project chose, so they flatter real use: they say nothing about glare, perspective distortion, heavy compression, another app's layout or any language but English. They did not exercise the system photo picker, a photo kept only in iCloud or a HEIC photo from the camera. The one try on a real phone did worse: it read 4 of the 6 classes on a photographed synthetic schedule ([device runs](iphone-beta.md#device-runs)). It has not been tried on a real schedule. The pictures and the scripts that drew and scored them are not in the repository; the readings recorded from 26 pictures like them are, in `mobile/src/test/fixtures/ocr`, and run in CI. Reading takes about a second in the Simulator on a Mac.

## Tilted photos

Before the reader groups words into rows, it checks whether the words line up better on sloped rows. On a rotated page, all rows have the same slope. On a page seen from the side, the slope changes evenly from the top to the bottom. The reader uses two slopes only if they fit clearly better than one. If the fit improves clearly, and on both halves of the page, the reader moves each word up or down to level its row. Otherwise it leaves the word positions alone. This helps keep a room number with the right meeting.

A straight page can look sloped too, for example a week whose classes start later each day. But the words inside each line of a straight page are level. The reader therefore levels a page only if these words show more than 5% of the slope. A screenshot with level lines is read as if this correction did not exist.

When the reader levels a page, it reads the page two times, without leveling and with it. No meeting of the first reading disappears. If a meeting is complete without leveling and leveling changes it, the app asks the student to check it. A meeting that only leveling finds needs a check too, unless the words inside the lines show at least 15% of the slope and too much of it to be chance.

Nobody photographed the pages in these checks. They are invented MyUCSC pages, drawn digitally. The counts are meetings with the correct course, days, times, room and dates that needed no review. The last column has meetings that are also correct, but that the app asks the student to check. The mobile and web readers gave the same counts. The counts after correction include the rules for tables with narrow columns and for the pages of MyUCSC. They are from December 28 and don't include later rules.

First, macOS Vision read pages rotated in both directions:

| Tilt | Meetings | Before correction | After correction | Correct, but to check |
|---|---:|---:|---:|---:|
| 0° | 567 | 543 | 545 | 14 |
| 0.5° | 1,134 | 1,101 | 1,102 | 22 |
| 0.75° | 1,134 | 1,036 | 1,073 | 33 |
| 1° | 1,134 | 625 | 993 | 115 |
| 1.5° | 1,134 | 239 | 742 | 366 |

On a separate set at 2°, the count rose from 1 to 139 of 488 meetings, and 324 more are correct but need a check.

Then a modelled camera, not a real one, viewed the drawn pages from the side. macOS Vision read these 960 pictures:

| Camera angle to the side | Meetings | Before correction | After correction | Correct, but to check |
|---|---:|---:|---:|---:|
| 0° | 382 | 367 | 369 | 8 |
| 2° | 764 | 738 | 739 | 15 |
| 3° | 764 | 742 | 746 | 6 |
| 4° | 2,292 | 1,263 | 2,059 | 149 |
| 6° | 764 | 392 | 680 | 60 |
| 8° | 1,146 | 387 | 950 | 163 |

In some of the 4° and 8° pictures the camera is also tipped by 10° or rotated by 0.5°. Another 960 pictures have irregular camera positions, up to 11° to the side, 20° up or down and 2.3° rotated. Their count rose from 3,424 to 5,297 of 6,048 meetings, and 600 more need a check. Tesseract also read 160 of them. Its count rose from 609 to 807 of 1,008, and 154 more need a check. The modelled camera adds no blur, shadow or lens distortion, so a real photo can read worse. macOS Vision often gives level words on a page with a small tilt. The reader does not level such a page.

The correction also has a cost. In all these checks together, three meetings that were right before are not right now. Two lost their dates and one has a wrong room. The app asks the student to check all three. It also asks about three more that are still right. Other meetings can still be wrong or missing without a mark, so compare the list with your schedule.

## Repeating the six-class check

From the repository root on macOS, run
`swift scripts/make_sample_schedule.swift /tmp/six.png --six`. Print the
page, photograph it and keep the photo with the device and build notes.
The sample uses fall 2026 dates. Check the review screen before saving.

Expect ART 20, MATH 30, BME 160, HIS 10, CSE 101 and WRIT 2, each running
September 24 through December 4. Compare the days, times and rooms against
the printout. In particular, check the space in Humanities 1 202.

On December 27, macOS Vision read all six date ranges in the generated PNG.
Both parsers could absorb a meeting row into the header when the instructor
was named “A Instructor”. The table reader now treats a row with clock times
as data if its heading words sit under the heading. In a tilted photo the last
words of the heading can share a line with the first meeting. The reader still
counts those as headings. The web parser recovered all six date ranges, flagged ART 20
for day review and received “Humanities 1202” from Vision. Both test suites
replay the MATH 30 row from that run. This check used the digital image on
a Mac. The original four-of-six phone photo remains unavailable.
