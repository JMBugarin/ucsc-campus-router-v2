"""Run with Pillow and an output directory. Pass a TrueType font as the second argument."""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

output = Path(sys.argv[1])
output.mkdir(exist_ok=True, parents=True)
font = sys.argv[2] if len(sys.argv) > 2 else "/System/Library/Fonts/Supplemental/Arial.ttf"
schedules = [
    [("ART 20", "MWF", "8:30 AM", "9:35 AM", "Thimann 101"),
     ("MATH 30", "TuTh", "1:20 PM", "2:55 PM", "Kresge Acad 3201")],
    [("BME 160", "TuTh", "9:50 AM", "11:25 AM", "Cowell Acad 113"),
     ("HIS 10", "MWF", "2:40 PM", "3:45 PM", "Oakes 222")],
]


def draw(layout, variant, classes):
    dark = layout == "phone" and variant == 2
    page = Image.new("RGB", (2200 if layout == "myucsc" else 1400, 1200),
                     "#151923" if dark else "#eef2f7")
    pen = ImageDraw.Draw(page)

    def line(x, y, text, size=38):
        pen.text((x, y), text, font=ImageFont.truetype(font, size),
                 fill="white" if dark else "#152846")

    def cells(y, columns, values):
        for x, value in zip(columns, values):
            line(x, y, value, 32)

    line(60, 40, "Class Schedule", 50)
    y = 160
    for i, (course, days, start, end, room) in enumerate(classes):
        when = f"{days}  {start} - {end}"
        if layout == "myucsc":
            line(60, y, course + " - Sample Seminar")
            cells(y + 80, [60, 430, 760], ["Status", "Units", "Grading"])
            cells(y + 135, [60, 430, 760], ["Enrolled", "5.00", "Graded"])
            columns = [60, 240, 410, 650, 1180, 1540, 1830]
            cells(y + 230, columns, ["Class Nbr", "Section", "Component", "Days & Times",
                                     "Room", "Instructor", "Meeting Dates"])
            cells(y + 295, columns, [str(20001 + i), "01", "Lecture", when,
                                     room, "TBA", "01/04/2027"])
            line(1830, y + 340, "03/12/2027", 32)
            y += 480
        elif layout == "compact":
            cells(y, [60, 300, 560, 1010], [course, days, f"{start} - {end}", room])
            y += 85
        elif layout == "daily":
            for day in (["Mon", "Wed", "Fri"] if days == "MWF" else ["Tue", "Thu"]):
                cells(y, [60, 330, 540, 780, 1030], [course, day, start, end, room])
                y += 85
        else:
            pen.rounded_rectangle((40, y, 1360, y + 445), 28, "#293344" if dark else "white")
            line(90, y + 30, course + " Lecture", 44)
            fields = {"phone": [when, room], "inline": [when + "   " + room],
                      "labels": ["Days & Times", when, "Room", room]}
            for j, field in enumerate(fields[layout]):
                line(90, y + 120 + 72 * j, field)
            y += 490
    page.save(output / f"{layout}-{variant}.png")


for name in ("myucsc", "phone", "compact", "daily", "inline", "labels"):
    for number, rows in enumerate(schedules, 1):
        draw(name, number, rows)
