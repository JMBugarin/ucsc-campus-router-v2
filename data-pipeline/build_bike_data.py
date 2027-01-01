"""Build what the phone app needs for a trip by bike: the network, the racks and the rental stations.

Usage (from data-pipeline/):
    python build_bike_data.py                 # fetch everything, then build
    python build_bike_data.py --cache         # build again from the last replies in cache/

Writes two files:
- web/public/data/bike.json: the map's graph format with each street once ("undirected": true), heights,
  street names, and the edges that a bike may ride only as drawn ("oneway"). The other way along those,
  and along paths for walkers, the rider walks the bike, except where nobody may walk ("noback"). kind is 0 bike path, 1 walk the bike, 2 road,
  3 trail. Steps, motorways and private ways are left out.
- mobile/assets/data/bikes.json: public racks from OpenStreetMap, and the Santa Cruz BCycle stations,
  where people rent electric bikes. How many bikes a station has now comes from BCycle's live feed.
Standard library only.
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from build_town_graph import OVERPASS, ROADS, USER_AGENT, metres, simplify
from fetch_elevation import fetch_elevations

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(__file__).resolve().parent / "cache"
NETWORK = ROOT / "web" / "public" / "data" / "bike.json"
PLACES = ROOT / "mobile" / "assets" / "data" / "bikes.json"
GBFS = "https://gbfs.bcycle.com/bcycle_santacruz/station_information.json"
# west, south, east, north: the town network, and the whole campus
BBOX = (-122.085, 36.945, -121.93, 37.065)
WAYS = ("cycleway|path|track|footway|pedestrian|residential|living_street|service|unclassified|road|tertiary|"
        "tertiary_link|secondary|secondary_link|primary|primary_link")
ALLOWED = {"yes", "designated", "permissive"}
CLOSED = {"no", "private"}
PATH, WALK, ROAD, TRAIL = range(4)


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=300) as resp:
        return json.loads(resp.read().decode("utf-8"))


def overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode()
    last = None
    for attempt in range(4):
        try:
            return get(OVERPASS[attempt % len(OVERPASS)], data)
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
            print(f"overpass: {e}; retrying", file=sys.stderr)
            time.sleep(20 * (attempt + 1))
    raise last


def saved(name, cached, fetch):
    path = CACHE / name
    if cached and path.exists():
        return json.loads(path.read_text())
    reply = fetch()
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(reply))
    return reply


def ride(tags):
    """(kind, one way) of a way: one way is 1 as drawn, -1 against it, 0 both. None where no bike goes."""
    highway = tags.get("highway", "")
    bicycle = tags.get("bicycle", "")
    for_walkers = highway in ("footway", "pedestrian", "path")
    if tags.get("access") in ("private", "no") and bicycle not in ALLOWED:
        return None
    if bicycle in ("no", "private") and not for_walkers:
        return None
    if bicycle in ("no", "private", "dismount") or (highway in ("footway", "pedestrian") and bicycle not in ALLOWED):
        return None if tags.get("foot") in CLOSED else (WALK, 0)
    if highway in ROADS and highway != "track":
        kind = ROAD
    elif highway == "track" or (highway == "path" and bicycle != "designated" and tags.get("surface") not in ("asphalt", "concrete", "paved")):
        kind = TRAIL
    else:
        kind = PATH
    way = tags.get("oneway:bicycle") or tags.get("oneway") or ("yes" if tags.get("junction") in ("roundabout", "circular") else "no")
    if tags.get("cycleway", "").startswith("opposite"):
        way = "no"
    return kind, {"yes": 1, "true": 1, "1": 1, "-1": -1, "reverse": -1}.get(way, 0)


def network(osm, heights):
    coords = {e["id"]: (e["lat"], e["lon"]) for e in osm["elements"] if e["type"] == "node"}
    ways = [(w["tags"], [n for n in w["nodes"] if n in coords], r) for w in osm["elements"]
            if w["type"] == "way" and (r := ride(w.get("tags", {})))]
    uses = {}
    for _, ids, _ in ways:
        for i, n in enumerate(ids):
            uses[n] = uses.get(n, 0) + (2 if i in (0, len(ids) - 1) else 1)
    edges = {}
    for tags, ids, (kind, oneway) in ways:
        start = 0
        for i in range(1, len(ids)):
            if uses[ids[i]] < 2:
                continue
            seg = ids[start:i + 1]
            start = i
            if oneway < 0:
                seg.reverse()
            if seg[0] == seg[-1]:
                continue
            length = sum(metres(coords[a], coords[b]) for a, b in zip(seg, seg[1:]))
            key = (min(seg[0], seg[-1]), max(seg[0], seg[-1]))
            # Of two ways between the same junctions, the one to ride, then the shorter one.
            rank = (kind == WALK, length)
            if key not in edges or rank < edges[key][0]:
                edges[key] = (rank, seg, kind, bool(oneway), tags.get("foot") in CLOSED, tags.get("name") or tags.get("ref") or "")
    ids = sorted(largest(edges))
    index = {n: i for i, n in enumerate(ids)}
    out = {"edges": [], "oneway": [], "noback": [], "names": [], "name": []}
    pairs, off, pts = [], [0], []
    named = {"": -1}
    for (a, _), (rank, seg, kind, oneway, no_walk, name) in sorted(edges.items()):
        if a not in index:
            continue
        first, last = index[seg[0]], index[seg[-1]]
        if oneway:
            out["oneway"].append(len(out["edges"]) // 4)
            if no_walk:
                out["noback"].append(len(out["edges"]) // 4)
        out["edges"] += [first, last, round(rank[1]), kind]
        if name not in named:
            named[name] = len(out["names"])
            out["names"].append(name)
        out["name"].append(named[name])
        line = simplify([coords[n] for n in seg])[1:-1]
        if line:
            pairs += [min(first, last), max(first, last)]
            for lat, lon in line if first < last else reversed(line):
                pts += [round(lat, 5), round(lon, 5)]
            off.append(len(pts) // 2)
    lat = [round(coords[n][0], 5) for n in ids]
    lon = [round(coords[n][1], 5) for n in ids]
    return {
        "source": "OpenStreetMap ways via the Overpass API (ODbL). Heights: USGS 3DEP 10 m via OpenTopoData",
        "fetched": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "undirected": True,
        "lat": lat, "lon": lon, "ele": heights(list(zip(lat, lon))),
        **out,
        "shapes": {"pairs": pairs, "off": off, "pts": pts},
    }


def largest(edges):
    """The junctions of the largest connected part."""
    near = {}
    for a, b in edges:
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    seen, best = set(), set()
    for n in near:
        if n in seen:
            continue
        part, stack = {n}, [n]
        while stack:
            for m in near[stack.pop()]:
                if m not in part:
                    part.add(m)
                    stack.append(m)
        seen |= part
        best = max(best, part, key=len)
    return best


def beside(places, graph):
    """Names a point after the nearest place within 90 m, or else after the nearest street."""
    known = [(p["lat"], p["lon"], p.get("short") or p["name"]) for p in places if p["kind"] not in ("room", "parking", "transit")]
    streets = [(graph["lat"][a], graph["lon"][a], graph["names"][n]) for a, n in zip(graph["edges"][::4], graph["name"]) if n >= 0]

    def name(at):
        for options, reach in ((known, 90), (streets, 250)):
            far, best = min((metres(at, (lat, lon)), text) for lat, lon, text in options)
            if far <= reach:
                return best
        return None
    return name


def racks(osm, name):
    found = []
    for e in osm["elements"]:
        tags = e.get("tags", {})
        at = e.get("center", e)
        if tags.get("access", "yes") not in ("yes", "permissive", "public") or tags.get("bicycle_parking") in ("lockers", "shed"):
            continue
        capacity = tags.get("capacity", "")
        found.append({
            "id": f"rack-{e['type'][0]}{e['id']}", "lat": round(at["lat"], 6), "lon": round(at["lon"], 6),
            **({"near": near} if (near := name((at["lat"], at["lon"]))) else {}),
            **({"spaces": int(capacity)} if capacity.isdigit() else {}),
            **({"covered": True} if tags.get("covered") == "yes" else {}),
        })
    return sorted(found, key=lambda r: r["id"])


def stations(reply):
    return sorted(({"id": s["station_id"], "name": " ".join(s["name"].split(" - ", 1)[-1].split()), "lat": round(s["lat"], 6), "lon": round(s["lon"], 6)}
                   for s in reply["data"]["stations"]), key=lambda s: s["name"])


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--cache", action="store_true", help="use the last replies")
    args = ap.parse_args()
    west, south, east, north = BBOX
    box = f"({south},{west},{north},{east})"
    ways = saved("bike-ways.json", args.cache, lambda: overpass(
        f'[out:json][timeout:180];way["highway"~"^({WAYS})$"]["service"!~"^(parking_aisle|driveway|drive-through)$"]'
        f'["footway"!~"^(sidewalk|crossing)$"]{box};out body;>;out skel qt;'))
    parking = saved("bike-racks.json", args.cache, lambda: overpass(f'[out:json][timeout:60];nwr["amenity"="bicycle_parking"]{box};out center;'))
    rental = saved("bcycle.json", args.cache, lambda: get(GBFS))

    def heights(points):
        keyed = saved("bike-heights.json", True, dict)
        missing = [p for p in points if f"{p[0]},{p[1]}" not in keyed]
        for i in range(0, len(missing), 1000):
            part = missing[i:i + 1000]
            keyed.update({f"{a},{b}": h for (a, b), h in zip(part, fetch_elevations(part))})
            (CACHE / "bike-heights.json").write_text(json.dumps(keyed))
            print(f"heights: {i + len(part)} of {len(missing)}", file=sys.stderr)
            time.sleep(1.1)
        return [keyed[f"{a},{b}"] for a, b in points]

    graph = network(ways, heights)
    NETWORK.write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")))
    places = {
        "source": {"racks": "OpenStreetMap (ODbL)", "stations": "Santa Cruz BCycle, GBFS feed"},
        "fetched": graph["fetched"],
        "racks": racks(parking, beside(json.loads((NETWORK.parent / "places.json").read_text())["places"], graph)),
        "stations": stations(rental),
    }
    PLACES.write_text(json.dumps(places, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"bike: {len(graph['lat'])} junctions, {len(graph['edges']) // 4} streets, {len(places['racks'])} racks, "
          f"{len(places['stations'])} stations", file=sys.stderr)


if __name__ == "__main__":
    main()
