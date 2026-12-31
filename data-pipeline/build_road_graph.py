"""Build the road network for driving to campus into mobile/assets/roads/.

Usage (from data-pipeline/):
    python build_road_graph.py --pbf norcal.osm.pbf   # a regional extract from download.geofabrik.de
    python build_road_graph.py --osm area.json        # the same data in Overpass form, saved with --save

Reading the extract needs the `osmium` package (`uv run --with osmium python ...`). The rest is the
standard library.

The area holds every ride from the Bay Area, the Santa Clara valley and the Monterey Bay to campus.
Streets are split at junctions into segments. `frame.bin` has the roads between places of the whole
area and every junction that two files share. Each `<row><column>.bin` has the other streets of one
square, so the phone loads the square where a drive starts and the one around campus.

Access: a road that cars may not use is left out. A private road, or one for permit holders, is kept
for a drive that starts on it (flag 16). One for visitors only (flag 32) is for its own places, never a
way through. A street that only visitor roads lead to counts as one of them.

File layout, all little endian: 8 x uint32 (magic, nodes, segments, bends, ban numbers, name bytes,
first node, first segment), then
    int32 lat, lon of each node; uint32 a, b of each segment; float32 metres;
    uint32 first bend of each segment, plus one; uint32 bans;
    int16 bends (lat, lon steps from the point before); uint16 name, uint16 ref of each segment;
    uint8 km/h, flags, bearing at a, bearing at b (each 256ths of a turn, driving a to b); uint8 signal of each node;
    names as an ASCII JSON list.
Coordinates are in 1e-5 degrees. A ban is a count and then directed segments (2 * segment, plus 1
from b to a) that a car may not drive in that order. The count has the number of its hours above the
lowest byte: 0 is always, n is entry n - 1 of `hours` in the index, a list of [days, from, to] with a
bit for each day from Monday and minutes that go past 1440 into the next day.

The index has for each file its bytes, first node, nodes, first segment and segments, and its MD5.
"""

import argparse
import hashlib
import json
import math
import re
import struct
import sys
from array import array
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "mobile" / "assets" / "roads"
# west, south, east, north
AREA = (-122.55, 36.40, -121.20, 37.85)
CAMPUS = (-122.072, 36.974, -122.045, 37.004)
# Santa Cruz County and the hills beside it, where service roads are kept too
COUNTY = [(-122.35, 37.12), (-122.16, 37.29), (-122.02, 37.17), (-121.93, 37.13), (-121.76, 37.02),
          (-121.70, 36.98), (-121.57, 36.90), (-121.70, 36.85), (-121.83, 36.84), (-122.10, 36.93)]
GRID = (-122.65, 36.35, 0.25)
MAGIC = 0x31445257

FORWARD, BACK, ROUNDABOUT, LINK, PRIVATE, LOCAL, FREEWAY, SERVICE = (1 << i for i in range(8))

# mph where no limit is posted, and the share of the limit that a free road gives over its length
CLASSES = {
    "motorway": (65, 0.98), "trunk": (55, 0.95), "primary": (40, 0.88), "secondary": (35, 0.85), "tertiary": (30, 0.85),
    "unclassified": (30, 0.8), "residential": (25, 0.8), "living_street": (15, 0.8), "service": (15, 0.7),
    "motorway_link": (45, 0.85), "trunk_link": (40, 0.85), "primary_link": (30, 0.85), "secondary_link": (30, 0.85),
    "tertiary_link": (25, 0.85),
}
FRAME = {"motorway", "trunk", "primary", "secondary", "tertiary",
         "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
SHUT = {"no", "emergency", "forestry", "agricultural", "delivery", "psv", "bus", "official", "designated", "military"}
VISIT = {"destination", "customers"}
OWN = {"private", "permit", "residents"}
DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
OPEN_BARRIERS = {"gate", "lift_gate", "swing_gate", "cattle_grid", "toll_booth", "entrance", "kerb", "height_restrictor",
                 "no", "border_control", "sally_port", "arch", "bump_gate", "sliding_gate"}
WAY_TAGS = {"highway", "name", "ref", "oneway", "junction", "maxspeed", "access", "motor_vehicle", "motorcar", "vehicle",
            "service", "destination", "destination:ref", "destination:street"}
NODE_TAGS = {"highway", "barrier", "access", "motor_vehicle", "motorcar", "vehicle"}


def metres(a, b):
    r = 6371008.8
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def bearing(a, b):
    """The direction from a to b in 256ths of a turn, clockwise from north."""
    x = (b[1] - a[1]) * math.cos(math.radians(a[0]))
    return round(math.degrees(math.atan2(x, b[0] - a[0])) / 360 * 256) % 256


def offset(p, a, b):
    kx, ky = math.cos(math.radians(p[0])) * 111320, 110540
    ax, ay, bx, by = (a[1] - p[1]) * kx, (a[0] - p[0]) * ky, (b[1] - p[1]) * kx, (b[0] - p[0]) * ky
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    u = 0 if l2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / l2))
    return math.hypot(ax + u * dx, ay + u * dy)


def simplify(points, tol=3.0):
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        worst, at = -1.0, -1
        for i in range(a + 1, b):
            d = offset(points[i], points[a], points[b])
            if d > worst:
                worst, at = d, i
        if worst > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(points, keep) if k]


def within(p, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > p[0]) != (y2 > p[0]) and p[1] < (x2 - x1) * (p[0] - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def in_box(p, box):
    return box[1] <= p[0] <= box[3] and box[0] <= p[1] <= box[2]


def rule(tags):
    """Whether a car may use a way or gate: 'open', 'visit', 'private' or 'shut'. The most exact tag decides."""
    for key in ("motorcar", "motor_vehicle", "vehicle", "access"):
        value = tags.get(key, "").strip().lower()
        if not value or value in ("unknown", "discouraged"):
            continue
        if value in SHUT:
            return "shut"
        return "private" if value in OWN else "visit" if value in VISIT else "open"
    return "open"


def blocked(tags):
    barrier = tags.get("barrier")
    return barrier is not None and (barrier not in OPEN_BARRIERS or rule(tags) in ("shut", "private"))


def speed(tags):
    """km/h on a free road."""
    default, share = CLASSES[tags["highway"]]
    posted = re.match(r"\s*(\d+)\s*(mph)?\s*(;|$)", tags.get("maxspeed", ""))
    mph = int(posted[1]) if posted and 5 <= int(posted[1]) <= 80 else default
    return max(5, round(mph * 1.609 * share))


def label(tags):
    """The street name, or for a ramp where its sign points, after a '>'."""
    if tags["highway"].endswith("_link"):
        sign = tags.get("destination:ref") or tags.get("destination:street") or tags.get("destination")
        if sign:
            return ">" + sign.split(";")[0].strip()
    return tags.get("name", "").strip()


def wanted(way, coords):
    tags = way.get("tags", {})
    if tags.get("highway") not in CLASSES:
        return False
    access = rule(tags)
    if access == "shut" or tags.get("service") in ("emergency_access", "slipway"):
        return False
    if tags["highway"] != "service":
        return True
    middle = coords[way["nodes"][len(way["nodes"]) // 2]]
    if in_box(middle, CAMPUS):
        return tags.get("service") != "driveway" and access != "private"
    return within(middle, COUNTY) and tags.get("service") in (None, "alley") and access != "private"


def direction(tags):
    oneway = tags.get("oneway", "")
    if oneway in ("-1", "reverse"):
        return BACK
    # A lane that changes direction with the hour is left as it is signed for neither side.
    if oneway in ("reversible", "alternating"):
        return FORWARD | BACK if oneway == "alternating" else 0
    if oneway in ("yes", "true", "1"):
        return FORWARD
    if oneway != "no" and (tags.get("junction") in ("roundabout", "circular") or tags["highway"] == "motorway"):
        return FORWARD
    return FORWARD | BACK


class Segment:
    __slots__ = ("way", "nodes", "metres", "speed", "flags", "name", "ref", "frame", "id")

    def __init__(self, way, nodes, length):
        tags = way["tags"]
        hw = tags["highway"]
        access = rule(tags)
        self.way, self.nodes, self.metres, self.speed = way["id"], nodes, length, speed(tags)
        self.flags = (direction(tags)
                      | (ROUNDABOUT if tags.get("junction") in ("roundabout", "circular") else 0)
                      | (LINK if hw.endswith("_link") else 0)
                      | (PRIVATE if access == "private" else 0)
                      | (LOCAL if access == "visit" else 0)
                      | (FREEWAY if hw == "motorway" else 0)
                      | (SERVICE if hw in ("service", "living_street") else 0))
        self.name = label(tags)
        self.ref = tags.get("ref", "").split(";")[0].strip()
        self.frame = hw in FRAME
        self.id = -1


def split(osm):
    """Segments between junctions, the node positions, and the junctions with a signal."""
    coords, tagged = {}, {}
    for e in osm["elements"]:
        if e["type"] == "node":
            coords[e["id"]] = (e["lat"], e["lon"])
            if e.get("tags"):
                tagged[e["id"]] = e["tags"]
    ways = []
    for e in osm["elements"]:
        if e["type"] != "way":
            continue
        e = {**e, "nodes": [n for i, n in enumerate(e["nodes"]) if n in coords and (i == 0 or n != e["nodes"][i - 1])]}
        if len(e["nodes"]) >= 2 and wanted(e, coords) and direction(e["tags"]):
            ways.append(e)
    uses = Counter()
    for w in ways:
        for i, n in enumerate(w["nodes"]):
            uses[n] += 2 if i in (0, len(w["nodes"]) - 1) else 1
    stop = {n for n, t in tagged.items() if blocked(t)}
    lights = {n for n, t in tagged.items() if t.get("highway") == "traffic_signals"}
    signal, segments = set(), []
    for w in ways:
        ids, start, length, lit = w["nodes"], 0, 0.0, None
        for i in range(1, len(ids)):
            length += metres(coords[ids[i - 1]], coords[ids[i]])
            n = ids[i]
            if n in lights:
                lit = (n, length)
            if uses[n] < 2 and n not in stop:
                continue
            if ids[start] not in stop and n not in stop:
                segments.append(Segment(w, ids[start:i + 1], length))
                if lit:
                    # A light at a stop line belongs to the junction next to it.
                    signal.add(ids[start] if lit[1] < length / 2 else n)
            start, length, lit = i, 0.0, None
        if ids[0] in lights:
            signal.add(ids[0])
    return coords, segments, signal


def ends(s):
    """The directed uses of a segment as (from, to)."""
    if s.flags & FORWARD:
        yield s.nodes[0], s.nodes[-1]
    if s.flags & BACK:
        yield s.nodes[-1], s.nodes[0]


def reach(starts, step):
    seen, stack = set(starts), list(starts)
    while stack:
        for m in step.get(stack.pop(), ()):
            if m not in seen:
                seen.add(m)
                stack.append(m)
    return seen


def connected(segments):
    """Roads that a car can come to and leave again, and the private ones that lead out to them."""
    out, back = defaultdict(list), defaultdict(list)
    for s in segments:
        if not s.flags & PRIVATE:
            for a, b in ends(s):
                out[a].append(b)
                back[b].append(a)
    hub = Counter()
    for s in segments:
        if s.flags & FREEWAY or s.frame:
            hub[s.nodes[0]] += 1
    core = set()
    for n, _ in hub.most_common(20):
        both = reach([n], out) & reach([n], back)
        if len(both) > len(core):
            core = both
    private = defaultdict(list)
    for s in segments:
        if s.flags & PRIVATE:
            for a, b in ends(s):
                private[b].append(a)
    leads = reach(core, private)
    keep = []
    for s in segments:
        if s.flags & PRIVATE:
            if any(a in leads and b in leads for a, b in ends(s)):
                keep.append(s)
        elif s.nodes[0] in core and s.nodes[-1] in core:
            keep.append(s)
    return keep


def enclose(segments):
    """Marks the streets that only visitor roads lead to as visitor roads."""
    public = [s for s in segments if not s.flags & (LOCAL | PRIVATE)]
    open_ = {id(s) for s in connected(public)}
    for s in public:
        if id(s) not in open_:
            s.flags |= LOCAL


def tile_of(s, coords):
    a, b = coords[s.nodes[0]], coords[s.nodes[-1]]
    west, south, size = GRID
    row = int(((a[0] + b[0]) / 2 - south) // size)
    col = int(((a[1] + b[1]) / 2 - west) // size)
    return f"{chr(97 + row)}{col}"


def hours_of(text):
    """When a sign applies, as (days, from, to), or () for always. What is not understood makes it longer, never shorter."""
    found = []
    for part in re.split(r"[;,]", text.strip().strip("()")):
        part = re.sub(r"^\s*[A-Z][a-z]{2} ?\d+ ?- ?[A-Z][a-z]{2} ?\d+:?", "", part).strip()
        if not part or re.fullmatch(r"(PH|SH)( off)?", part):
            continue
        m = re.fullmatch(r"(?:([A-Z][a-z])(?: ?- ?([A-Z][a-z]))?)? ?(?:(\d\d?):(\d\d) ?- ?(\d\d?):(\d\d))?", part)
        if not m or any(d and d not in DAYS for d in m.group(1, 2)):
            return ()
        if m[1]:
            first, last = DAYS.index(m[1]), DAYS.index(m[2] or m[1])
            days = sum(1 << (first + i) % 7 for i in range((last - first) % 7 + 1))
        else:
            days = found[-1][0] if found else 127
        begin, end = (int(m[3]) * 60 + int(m[4]), int(m[5]) * 60 + int(m[6])) if m[3] else (0, 1440)
        found.append((days, begin, end if end > begin else end + 1440))
    return tuple(found)


def kinds_of(tags):
    """What a restriction forbids or demands for cars, each with its hours."""
    always = tags.get("restriction") or tags.get("restriction:motorcar")
    if always:
        yield always, ()
    for kind, when in re.findall(r"((?:no|only)_\w+)\s*@\s*(\([^)]*\)|[^;]+)", tags.get("restriction:conditional", "")):
        yield kind, hours_of(when)


def bans_of(osm, segments):
    """Turns that signs forbid, as (directed segments, hours)."""
    by_way, leaving, arriving = defaultdict(list), defaultdict(list), defaultdict(list)
    for s in segments:
        by_way[s.way].append(s)
        for k, flag in ((0, FORWARD), (1, BACK)):
            if s.flags & flag:
                leaving[s.nodes[-k]].append(2 * s.id + k)
                arriving[s.nodes[k - 1]].append(2 * s.id + k)
    bans, only, skipped = set(), defaultdict(lambda: defaultdict(set)), Counter()

    def demand(path, hours):
        """Each junction on the path has one way on."""
        for i in range(1, len(path)):
            only[path[:i]][hours].add(path[i])

    for r in osm["elements"]:
        if r["type"] != "relation":
            continue
        tags = r["tags"]
        kinds = list(kinds_of(tags))
        if not kinds or "motorcar" in tags.get("except", "") or "motor_vehicle" in tags.get("except", ""):
            continue
        part = lambda role, sort: [m["ref"] for m in r["members"] if m["role"] == role and m["type"] == sort]  # noqa: E731
        first, last, node, middle = part("from", "way"), part("to", "way"), part("via", "node"), part("via", "way")
        mine = lambda table, n, ways: [d for d in table.get(n, ()) if any(s.id == d // 2 for w in ways for s in by_way.get(w, ()))]  # noqa: E731
        paths = []
        if len(node) == 1 and not middle:
            come, go = mine(arriving, node[0], first), mine(leaving, node[0], last)
            if len(come) == 1 or first != last:
                paths = [(c, g) for c in come for g in go]
            if len(come) != 1 and any(kind.startswith("only_") for kind, _ in kinds):
                paths = []
        elif middle and not node:
            inside = {2 * s.id + k for w in middle for s in by_way.get(w, ()) for k, f in ((0, FORWARD), (1, BACK)) if s.flags & f}
            for n in {n for w in middle for s in by_way.get(w, ()) for n in (s.nodes[0], s.nodes[-1])}:
                stack = [(c,) for c in mine(arriving, n, first)]
                while stack:
                    path = stack.pop()
                    s = segments[path[-1] // 2]
                    at = s.nodes[0] if path[-1] & 1 else s.nodes[-1]
                    if len(path) > 1:
                        paths += [path + (g,) for g in mine(leaving, at, last)]
                    if len(path) < 8:
                        stack += [path + (d,) for d in leaving[at] if d in inside and d not in path and d ^ 1 not in path]
        if not paths:
            skipped["via way" if middle else "unclear"] += 1
        for kind, hours in kinds:
            for path in paths:
                if kind.startswith("only_"):
                    demand(path, hours)
                elif kind.startswith("no_"):
                    bans.add((path, hours))
    for path, demands in only.items():
        s = segments[path[-1] // 2]
        allowed = set().union(*demands.values())
        for hours in demands:
            bans.update((path + (d,), hours) for d in leaving[s.nodes[0] if path[-1] & 1 else s.nodes[-1]]
                        if d not in allowed and d != path[-1] ^ 1)
    return bans, skipped


def pack(segments, own, node_id, coords, signal, bans, first_node, first_segment):
    names, index = [""], {"": 0}

    def text(t):
        if t not in index:
            index[t] = len(names)
            names.append(t)
        return index[t]

    lat = array("i", (round(coords[n][0] * 1e5) for n in own))
    lon = array("i", (round(coords[n][1] * 1e5) for n in own))
    a, b, length, first = array("I"), array("I"), array("f"), array("I", [0])
    bends, name, ref, kmh, flags, start, end = array("h"), array("H"), array("H"), array("B"), array("B"), array("B"), array("B")
    for s in segments:
        pts = [coords[n] for n in s.nodes]
        a.append(node_id[s.nodes[0]])
        b.append(node_id[s.nodes[-1]])
        length.append(max(0.5, s.metres))
        thin = simplify(pts)
        if s.nodes[0] == s.nodes[-1] and len(thin) < 4:
            thin = pts
        fine = [(round(la * 1e5), round(lo * 1e5)) for la, lo in thin]
        at = fine[0]
        for p in fine[1:-1]:
            # A step of int16 is 36 km, longer than any stretch between two bends here.
            bends.extend((p[0] - at[0], p[1] - at[1]))
            at = p
        first.append(len(bends) // 2)
        name.append(text(s.name))
        ref.append(text(s.ref))
        kmh.append(s.speed)
        flags.append(s.flags)
        start.append(bearing(pts[0], ahead(pts, 20)))
        end.append(bearing(ahead(pts[::-1], 20), pts[-1]))
    ban = array("I", (x for seq, hours in bans for x in (len(seq) | hours << 8, *seq)))
    blob = json.dumps(names, separators=(",", ":")).encode("ascii")
    head = struct.pack("<8I", MAGIC, len(own), len(segments), len(bends) // 2, len(ban), len(blob), first_node, first_segment)
    body = b"".join(x.tobytes() for x in (lat, lon, a, b, length, first, ban, bends, name, ref, kmh, flags, start, end))
    return head + body + bytes(1 if n in signal else 0 for n in own) + blob


def ahead(points, far):
    """The point `far` metres along the points, or the last one."""
    left = far
    for p, q in zip(points, points[1:]):
        d = metres(p, q)
        if d >= left:
            u = left / d
            return p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])
        left -= d
    return points[-1]


def build(osm, source, date):
    coords, segments, signal = split(osm)
    segments = connected(segments)
    if not segments:
        sys.exit("no roads in the input")
    enclose(segments)
    groups = defaultdict(list)
    for s in segments:
        groups["frame" if s.frame else tile_of(s, coords)].append(s)
    for g in [g for g in groups if g != "frame" and len(groups[g]) < 300]:
        groups["frame"] += groups.pop(g)
    order = ["frame"] + sorted(g for g in groups if g != "frame")
    owner = {}
    for g in order:
        for s in groups[g]:
            for n in (s.nodes[0], s.nodes[-1]):
                owner[n] = g if owner.get(n, g) == g else "frame"
    own = defaultdict(list)
    for n in sorted(owner):
        own[owner[n]].append(n)
    node_id, ordered = {}, []
    for g in order:
        for n in own[g]:
            node_id[n] = len(node_id)
        groups[g].sort(key=lambda s: (s.way, node_id[s.nodes[0]]))
        for s in groups[g]:
            s.id = len(ordered)
            ordered.append(s)
    bans, skipped = bans_of(osm, ordered)
    file_of = {s.id: g for g in order for s in groups[g]}
    ban_of = defaultdict(list)
    times = sorted({hours for _, hours in bans if hours})
    for seq, hours in sorted(bans):
        # With its last segment's file: without that file the turn is not on the phone either.
        places = [file_of[d // 2] for d in seq]
        ban_of[next((p for p in places if p != "frame"), "frame")].append((seq, times.index(hours) + 1 if hours else 0))
    files, tiles, sizes, node, segment = {}, [], {}, 0, 0
    for g in order:
        files[g] = pack(groups[g], own[g], node_id, coords, signal, ban_of[g], node, segment)
        if g != "frame":
            west, south, size = GRID
            row, col = ord(g[0]) - 97, int(g[1:])
            tiles.append({"id": g, "box": [round(west + col * size, 4), round(south + row * size, 4),
                                           round(west + (col + 1) * size, 4), round(south + (row + 1) * size, 4)]})
        sizes[g] = [len(files[g]), node, len(own[g]), segment, len(groups[g])]
        node += len(own[g])
        segment += len(groups[g])
    index = {"source": source, "date": date, "area": AREA, "nodes": node, "segments": segment, "tiles": tiles, "files": sizes, "hours": times,
             "md5": {g: hashlib.md5(files[g]).hexdigest() for g in order}}
    return index, files, {"bans": len(bans), "skipped": dict(skipped), "signals": len(signal), "sizes": {g: (len(groups[g]), len(files[g])) for g in order}}


def from_extract(path):
    import osmium

    west, south, east, north = AREA
    ways, relations, coords, tags = [], [], {}, {}
    for o in osmium.FileProcessor(path).with_locations():
        if o.is_node():
            if len(o.tags) and west <= o.lon <= east and south <= o.lat <= north:
                kept = {t.k: t.v for t in o.tags if t.k in NODE_TAGS}
                if "barrier" in kept or kept.get("highway") == "traffic_signals":
                    tags[o.id] = kept
        elif o.is_way():
            if o.tags.get("highway") not in CLASSES:
                continue
            points = [(n.ref, n.lat, n.lon) for n in o.nodes if n.location.valid()]
            if any(west <= p[2] <= east and south <= p[1] <= north for p in points):
                coords.update((i, (round(la, 7), round(lo, 7))) for i, la, lo in points)
                ways.append({"type": "way", "id": o.id, "nodes": [p[0] for p in points],
                             "tags": {t.k: t.v for t in o.tags if t.k in WAY_TAGS}})
        elif (o.tags.get("type") or "").startswith("restriction"):
            kinds = {"n": "node", "w": "way", "r": "relation"}
            relations.append({"type": "relation", "id": o.id, "tags": {t.k: t.v for t in o.tags},
                              "members": [{"type": kinds[m.type], "ref": m.ref, "role": m.role} for m in o.members]})
    ids = {w["id"] for w in ways}
    relations = [r for r in relations if any(m["type"] == "way" and m["ref"] in ids for m in r["members"])]
    nodes = [{"type": "node", "id": i, "lat": p[0], "lon": p[1], **({"tags": tags[i]} if i in tags else {})} for i, p in coords.items()]
    return {"elements": nodes + ways + relations}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    given = ap.add_mutually_exclusive_group(required=True)
    given.add_argument("--pbf")
    given.add_argument("--osm")
    ap.add_argument("--save", help="write the roads read from --pbf in Overpass form")
    ap.add_argument("--date", required=True, help="date of the extract, YYYY-MM-DD")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    osm = from_extract(args.pbf) if args.pbf else json.loads(Path(args.osm).read_text())
    if args.save:
        Path(args.save).write_text(json.dumps(osm, separators=(",", ":")))
    index, files, facts = build(osm, "OpenStreetMap contributors, ODbL", args.date)
    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob("*.bin"):
        old.unlink()
    for name, data in files.items():
        (args.out / f"{name}.bin").write_bytes(data)
    (args.out / "index.json").write_text(json.dumps(index, separators=(",", ":")) + "\n")
    print(json.dumps(facts, indent=1))
    print(sum(map(len, files.values())) / 1e6, "MB", index["nodes"], "nodes", index["segments"], "segments")


if __name__ == "__main__":
    main()
