"""Fetch UCSC's parking lots and their rules into web/public/data/parking.json.

Usage (from data-pipeline/):
    python fetch_parking.py
Then `npm run data` in web/ and scripts/sync_app_data.sh, which put the lots on both maps.

Sources: the lot layer behind the campus parking map (Transportation and Parking Services), the table of AMP Park
zones on the parking permits page, the prices on that page, and OpenStreetMap roads for the way into a lot. The step
stops when one of them changes shape, and keeps the last file. Standard library only.
"""

import csv
import datetime
import io
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

from fetch_facilities import ring_centroid

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "data" / "parking.json"
LAYER = ("https://services3.arcgis.com/21H3muniXm83m5hZ/arcgis/rest/services/"
         "Join_Features_to_Parking_Lots_2_view/FeatureServer/0/query")
PAGE = "https://transportation.ucsc.edu/parking/parking-permits/"
ZONES = ("https://docs.google.com/spreadsheets/d/e/2PACX-1vTDFzLgTRbUO_rKtb1zt9HNlrUbDVO8qvbcfxZ98AcVkOCuYJAaUtCAHC2ojm"
         "A1ZJtbHVXGBLTjrnGf/pub?output=csv")
OVERPASS = "https://overpass-api.de/api/interpreter"
ROADS = ('[out:json][timeout:60];way[highway~"^(service|residential|unclassified|tertiary|living_street)$"]'
         "(36.945,-122.073,37.008,-122.040);out tags geom;")
USER_AGENT = "campus-parking-data/1.0"

FIELDS = {"NUM", "NAME", "ENFORCEMENT", "PERMITS_ACCEPTED", "PERMIT_SPACES", "PARKMOBILE", "PARKMOBILE_INFORMATION",
          "ADA", "MEDICAL", "MOTORCYLE", "F10_MIN", "F15_MIN", "F20_MIN", "F3_HOUR", "NOTES"}
ZONE_COLUMNS = ["zone", "daily parking", "hourly parking", "flat-rate eve/wknd", "enforcement hours"]
FEWEST_LOTS = 80

# Dollars. The page must still say each of these.
RATES = {"ucsc": {"hour": 2.75, "day": 11, "flat": 5.5}, "visitor": {"hour": 5.5, "day": 22, "flat": 11}, "fee": 0.25}
PRICE_TEXT = ["$5.50/hour", "$22/day", "$11 flat-rate after 4:30 p.m. and on weekends",
              "$2.75/hour", "$11/day", "$5.50 flat-rate after 4:30 p.m. and on weekends", "additional $0.25 fee per session"]

# The holidays of the parking page with the dates of the registrar's calendar, both read 2026-12-30:
# https://registrar.ucsc.edu/calendars-resources/academic-calendar/
HOLIDAYS = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
            "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06"]

NAMES = {"110": "Stevenson College", "111A": "Crown College Pit", "155": "Crown/Merrill Apartments",
         "164": "John R. Lewis College", "165": "John R. Lewis College"}
# 162 was "C162" in the layer's older column. The permit pages name 104 for remote motorcycles, the layer does not.
PERMIT_FIXES = {"162": {"C": "C162"}}
MORE_PERMITS = {"104": ["RMC"]}

PLAIN = {"A", "C", "R", "N", "NC", "MC", "RMC", "FSH"}
SPECIAL = {"ada": None, "medical": "Medical", "reserved": None, "authorized vehicles": None, "authorized vehicles only": None,
           "10 minute": None, "ev charging": None, "mobile pay": None, "a (limited)": None,
           "long marine lab staff only": None, "reserved (grad student housing)": "GRAD",
           "coastal visitors only; no ucsc parking": None, "medical (closed)": None, "mobile pay (closed)": None}
GENERAL = re.compile(r"A|N|NC|R|C\S*")
ALWAYS = {"days": "all", "from": 0, "to": 1440}


class ShapeError(ValueError):
    """A source no longer looks as it did."""


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=90) as resp:
        return resp.read().decode("utf-8", errors="replace")


def minutes(text):
    m = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?\s*([ap])m?", text.strip().lower())
    if not m or not 1 <= int(m[1]) <= 12 or int(m[2] or 0) > 59:
        raise ShapeError(f"unreadable time {text!r}")
    return (int(m[1]) % 12 + (12 if m[3] == "p" else 0)) * 60 + int(m[2] or 0)


def hours(text):
    """`Mon-Fri, 7:00am-8:30pm`, or `Daily\\n4:30--8:30p` of the table, whose first time can lack its half of the day."""
    text = " ".join((text or "").split())
    m = re.fullmatch(r"(Mon-+Fri|Daily),? (.+)", text)
    if not m:
        raise ShapeError(f"unreadable hours {text!r}")
    if m[2].lower() == "24 hours":
        if m[1] != "Daily":
            raise ShapeError(f"unreadable hours {text!r}")
        return dict(ALWAYS)
    ends = re.split(r"-+", m[2])
    if len(ends) != 2:
        raise ShapeError(f"unreadable hours {text!r}")
    if re.search(r"\d$", ends[0]):
        ends[0] += ends[1].strip()[-1]
    start, end = map(minutes, ends)
    if start >= end:
        raise ShapeError(f"unreadable hours {text!r}")
    return {"days": "all" if m[1] == "Daily" else "weekdays", "from": start, "to": end}


def permits(num, text):
    """The permit types of a lot, and from when some of them work."""
    if not text:
        raise ShapeError(f"lot {num} has no permits")
    found, start = [], {}
    # A comma inside a remark such as "R Permits after 5:00 p.m. only" does not occur.
    for part in (p.strip() for p in text.split(",")):
        late = re.fullmatch(r"R Permits after (.+?) only", part)
        lot_c = re.fullmatch(r"C ?(\d{3}\S*)", part)
        if late:
            code = "R"
            start[code] = minutes(late[1].replace(".", ""))
        elif lot_c:
            code = "C" + lot_c[1]
        elif part in PLAIN:
            code = PERMIT_FIXES.get(num, {}).get(part, part)
        elif part.lower() in SPECIAL:
            code = SPECIAL[part.lower()]
        else:
            raise ShapeError(f"lot {num} has an unknown permit {part!r}")
        if code and code not in found:
            found.append(code)
    return found + MORE_PERMITS.get(num, []), start


def limit(text):
    m = re.search(r"([\d.]+) (minute|hour)", (text or "").lower())
    return round(float(m[1]) * (60 if m[2] == "hour" else 1)) if m else None


def zones(text):
    """The AMP Park zones by lot number."""
    rows = list(csv.reader(io.StringIO(text)))
    head = [" ".join(c.split()).lower() for c in rows[0]] if rows else []
    if len(head) != len(ZONE_COLUMNS) or any(want not in got for want, got in zip(ZONE_COLUMNS, head)) or "4:30 p.m" not in head[3]:
        raise ShapeError(f"the zone table has other columns: {head}")
    found = {}
    for row in rows[1:]:
        lots = re.match(r"Lot ([\dAB]+)(?: & ([\dAB]+))?\b", row[0])
        hourly = row[2].strip().lower()
        if len(row) != 5 or not lots or row[1] not in ("", "TRUE") or row[3] not in ("", "TRUE") or (hourly != "n/a" and limit(hourly) is None):
            raise ShapeError(f"unreadable zone {row}")
        when = hours(row[4])
        for num in filter(None, lots.groups()):
            zone = found.setdefault(num, {})
            if hourly != "n/a":
                zone.update(hourly=limit(hourly), hours=when)
            zone.setdefault("hours", when)
            if row[1]:
                zone["daily"] = True
            if row[3]:
                zone["flat"] = True
    return found


def pay(zone, attrs, enforced):
    """How to pay in a lot. Where the layer and the table differ, the shorter stay counts."""
    if zone is None:
        return None
    zone = dict(zone)
    short = limit(attrs["PARKMOBILE_INFORMATION"])
    if "hourly" in zone and short:
        zone["hourly"] = min(zone["hourly"], short)
    near = zone["hours"]["days"] == enforced["days"] and all(abs(zone["hours"][k] - enforced[k]) <= 30 for k in ("from", "to"))
    # A zone with the flat price only has the hours of that price in the table.
    if near or ("hourly" not in zone and enforced != ALWAYS):
        zone["hours"] = enforced
    return zone


def crossing(a, b, c, d):
    r, s = (b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1])
    q = r[0] * s[1] - r[1] * s[0]
    if q == 0:
        return None
    t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / q
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / q
    return (a[0] + t * r[0], a[1] + t * r[1]) if 0 <= t <= 1 and 0 <= u <= 1 else None


def entrance(rings, roads):
    """Where the only two-way road into a lot crosses its edge. None when there is no such road, or a choice of them."""
    found = []
    for way in roads:
        tags = way.get("tags", {})
        line = [(p["lon"], p["lat"]) for p in way["geometry"]]
        for ring in rings:
            if any(max(p[i] for p in line) < min(p[i] for p in ring) or min(p[i] for p in line) > max(p[i] for p in ring) for i in (0, 1)):
                continue
            for a, b in zip(line, line[1:]):
                for c, d in zip(ring, ring[1:]):
                    point = crossing(a, b, c, d)
                    if point:
                        if tags.get("oneway", "no") != "no" or tags.get("access") in ("no", "private"):
                            return None
                        found.append(point)
    # 20 m, in degrees of this latitude
    if not found or any(abs(p[0] - found[0][0]) > 0.000225 or abs(p[1] - found[0][1]) > 0.00018 for p in found):
        return None
    return {"lat": round(found[0][1], 6), "lng": round(found[0][0], 6)}


def area(ring):
    ox, oy = ring[0]
    return abs(sum((x0 - ox) * (y1 - oy) - (x1 - ox) * (y0 - oy) for (x0, y0), (x1, y1) in zip(ring, ring[1:])))


def middle(ring):
    """A point inside a ring: its centroid, or for a bent lot the middle of the widest part at that latitude."""
    lon, lat = ring_centroid([tuple(p) for p in ring])
    edges = sorted(x0 + (lat - y0) * (x1 - x0) / (y1 - y0) for (x0, y0), (x1, y1) in zip(ring, ring[1:]) if (y0 > lat) != (y1 > lat))
    spans = list(zip(edges[::2], edges[1::2]))
    if any(west <= lon <= east for west, east in spans):
        return lon, lat
    west, east = max(spans, key=lambda s: s[1] - s[0])
    return (west + east) / 2, lat


def lot(feature, zone, roads):
    a = feature["properties"]
    if not FIELDS <= a.keys():
        raise ShapeError(f"the lot layer lost {sorted(FIELDS - a.keys())}")
    num = a["NUM"]
    if not re.fullmatch(r"\d{3}[AB]?", num or ""):
        raise ShapeError(f"unreadable lot number {num!r}")
    shape = feature.get("geometry") or {}
    if shape.get("type") not in ("Polygon", "MultiPolygon"):
        raise ShapeError(f"lot {num} has no outline")
    rings = [shape["coordinates"][0]] if shape["type"] == "Polygon" else [part[0] for part in shape["coordinates"]]
    lon, lat = middle(max(rings, key=area))
    if not (36.9 < lat < 37.05 and -122.15 < lon < -122.0):
        raise ShapeError(f"lot {num} is off campus: {lat}, {lon}")

    enforced = hours(a["ENFORCEMENT"])
    accepted, start = permits(num, a["PERMITS_ACCEPTED"])
    count = {name: a[field] or 0 for name, field in (("permit", "PERMIT_SPACES"), ("pay", "PARKMOBILE"), ("disabled", "ADA"),
                                                     ("medical", "MEDICAL"), ("motorcycle", "MOTORCYLE"))}
    short = [[length, a[field]] for length, field in ((10, "F10_MIN"), (15, "F15_MIN"), (20, "F20_MIN"), (180, "F3_HOUR")) if a[field]]
    if any(type(n) is not int or n < 0 for n in [*count.values(), *(n for _, n in short)]):
        raise ShapeError(f"lot {num} has an unreadable number of spaces")

    notes = a["NOTES"] or ""
    general = any(GENERAL.fullmatch(p) for p in accepted)
    status = ("construction" if "under construction" in notes.lower()
              else "visitors" if "coastal visitors only" in a["PERMITS_ACCEPTED"].lower()
              else "unsure" if "(closed)" in a["PERMITS_ACCEPTED"] or (general and count["permit"] == 0)
              else None)
    night = re.search(r"No Parking (\S+?)-(\S+?am)\b", notes, re.I)
    if "no parking" in notes.lower() and not night:
        raise ShapeError(f"lot {num} has an unreadable note {notes!r}")
    name = NAMES.get(num) or re.sub(r" Parking$", "", " ".join((a["NAME"] or "").split()))
    if not name:
        raise ShapeError(f"lot {num} has no name")
    record = {
        "id": f"lot-{num.lower()}",
        "name": f"Lot {num} {name}",
        "lat": round(lat, 6),
        "lng": round(lon, 6),
        "entrance": entrance(rings, roads),
        "permits": accepted,
        "permitFrom": start or None,
        "hours": enforced,
        "pay": pay(zone, a, enforced),
        "spaces": {k: n for k, n in count.items() if n},
        "short": short or None,
        "noParking": [minutes(night[1]), minutes(night[2])] if night else None,
        "status": status,
    }
    return {k: v for k, v in record.items() if v is not None}


def check_prices(page):
    text = " ".join(re.sub(r"<[^>]+>", " ", page).replace("&nbsp;", " ").split())
    missing = [p for p in PRICE_TEXT if p not in text]
    if missing:
        raise ShapeError(f"the permits page no longer says {missing}")


def build(layer, table, page, roads, read, fewest=FEWEST_LOTS):
    if layer.get("type") != "FeatureCollection" or layer.get("exceededTransferLimit") or (layer.get("properties") or {}).get("exceededTransferLimit"):
        raise ShapeError(f"unexpected lot layer: {str(layer)[:200]}")
    check_prices(page)
    if not roads.get("elements"):
        raise ShapeError("no roads")
    if read > HOLIDAYS[-1]:
        raise ShapeError("HOLIDAYS ends before today")
    paid = zones(table)
    lots = [lot(f, paid.get(f["properties"].get("NUM")), roads["elements"]) for f in layer["features"]]
    lots.sort(key=lambda x: x["id"])
    ids = {x["id"] for x in lots}
    if len(ids) != len(lots) or len(lots) < fewest:
        raise ShapeError(f"{len(lots)} lots, {len(ids)} numbers")
    lost = [num for num in paid if f"lot-{num.lower()}" not in ids]
    if lost:
        raise ShapeError(f"zones without a lot: {lost}")
    return {"source": "UCSC Transportation and Parking Services", "url": PAGE, "read": read,
            "holidays": HOLIDAYS, "rates": RATES, "lots": lots}


def main():
    query = urllib.parse.urlencode({"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson"})
    today = datetime.datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    data = build(json.loads(get(f"{LAYER}?{query}")), get(ZONES), get(PAGE),
                 json.loads(get(OVERPASS, urllib.parse.urlencode({"data": ROADS}).encode())), today)
    head = json.dumps({k: v for k, v in data.items() if k != "lots"}, ensure_ascii=False)[:-1]
    rows = ",\n".join(json.dumps(x, ensure_ascii=False) for x in data["lots"])
    OUT.write_text(f'{head}, "lots": [\n{rows}\n]}}\n', encoding="utf-8")
    print(f"wrote {len(data['lots'])} lots to {OUT}, {sum('entrance' in x for x in data['lots'])} with an entrance")


if __name__ == "__main__":
    main()
