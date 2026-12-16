"""Writes src/components/icon-paths.gen.ts: the Material Icons glyphs the Flutter app uses, as SVG paths.

The glyphs come from MaterialIcons-Regular.otf in the Flutter SDK (Apache License 2.0), which is the font
Flutter's `Icons` draw from. Run from mobile/ with fonttools installed:

    python3 scripts/icons/extract_icons.py "$(dirname "$(readlink -f "$(which flutter)")")/cache/artifacts/material_fonts/MaterialIcons-Regular.otf"
"""

import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

# Flutter `Icons` name -> code point (packages/flutter/lib/src/material/icons.dart).
ICONS = {
    "add": 0xE047,
    "apartment_outlined": 0xEE7A,
    "calendar_month": 0xF06BB,
    "calendar_month_outlined": 0xF051F,
    "calendar_view_week_outlined": 0xEF14,
    "cancel": 0xE139,
    "check": 0xE156,
    "chevron_left": 0xE15E,
    "chevron_right": 0xE15F,
    "close": 0xE16A,
    "cloud_off_outlined": 0xEF61,
    "content_paste": 0xE192,
    "delete_outline": 0xE1BB,
    "delete_sweep_outlined": 0xEFAB,
    "directions_bus_outlined": 0xEFC4,
    "directions_walk": 0xE1E1,
    "error_outline": 0xE238,
    "event": 0xE23E,
    "home_outlined": 0xF107,
    "hourglass_empty": 0xE325,
    "location_off_outlined": 0xF192,
    "location_on": 0xE3AB,
    "map": 0xE3C8,
    "map_outlined": 0xF1AE,
    "meeting_room_outlined": 0xF1C0,
    "arrow_drop_down": 0xE098,
    "more_horiz": 0xE402,
    "more_vert": 0xE404,
    "notifications_active_outlined": 0xF234,
    "photo_camera_outlined": 0xF29B,
    "place_outlined": 0xF2AC,
    "schedule": 0xE556,
    "search": 0xE567,
    "settings": 0xE57F,
    "settings_outlined": 0xF36E,
    "sync": 0xE62F,
    "today": 0xE66A,
    "today_outlined": 0xF44D,
    "warning_amber_rounded": 0xF02A0,
}


def main(path: str) -> None:
    font = TTFont(path)
    cmap = font.getBestCmap()
    glyphs = font.getGlyphSet()
    upm = font["head"].unitsPerEm
    ascent = font["hhea"].ascent
    lines = [
        "// Output of scripts/icons/extract_icons.py from the Flutter SDK's MaterialIcons-Regular.otf",
        "// (Apache License 2.0). Do not edit.",
        f"export const iconViewBox = '0 0 {upm} {upm}';",
        "",
        "export const iconPaths = {",
    ]
    for name, code in sorted(ICONS.items()):
        pen = SVGPathPen(glyphs)
        glyphs[cmap[code]].draw(TransformPen(pen, (1, 0, 0, -1, 0, ascent)))
        lines.append(f"  {name}: '{pen.getCommands()}',")
    lines += ["} as const;", "", "export type IconName = keyof typeof iconPaths;", ""]
    with open("src/components/icon-paths.gen.ts", "w") as out:
        out.write("\n".join(lines))


if __name__ == "__main__":
    main(sys.argv[1])
