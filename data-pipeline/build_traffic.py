"""Build web/public/data/traffic.json: the usual speeds on Highways 1 and 17 near Santa Cruz.

Usage:
    python build_traffic.py --archive <folder> [--cases ../web/tests/fixtures/traffic_cases.json]

The forecast is the best baseline of evaluate_traffic.py: the median pace of a station for the day
type and quarter hour, and the last measured pace fading into it. It uses 1 November to 14 December
2026; the sealed days after that are not read. Speeds are stored as percent of the free speed.
"""

import argparse
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np

import evaluate_traffic as E
import traffic_data as T

FADES = (*E.FADES, 480, 720)


def fade_minutes(road, pace, types):
    """The fade time with the lowest error over the rolling validation days."""
    tests = [(list(range(a)), list(range(a, b))) for a, b in E.FOLDS]
    total = np.zeros(len(FADES))
    for train, test in tests:
        base, score = E.plain(pace, types, "median", train, test), E.Score(road, pace[:, test])
        total += [np.nansum(np.abs(score.errors(E.fade(road, pace[:, test], base, m)))) for m in FADES]
    return FADES[int(np.argmin(total))], (total / total.min()).round(4).tolist()


def bearing(a, b):
    p, q, d = math.radians(a.lat), math.radians(b.lat), math.radians(b.lng - a.lng)
    return round(math.degrees(math.atan2(math.sin(d) * math.cos(q), math.cos(p) * math.sin(q) - math.sin(p) * math.cos(q) * math.cos(d))) % 360)


def directions(road):
    """The way that traffic runs past each station, from its neighbours."""
    out = []
    for i, s in enumerate(road.stations):
        line = sorted((o for o in road.stations if (o.ref, o.dir) == (s.ref, s.dir)), key=lambda o: o.mile, reverse=s.dir == "S")
        k = line.index(s)
        out.append(bearing(line[max(0, k - 1)], line[min(len(line) - 1, k + 1)]))
    return out


def cases(file, road, pace, dates, count=300):
    """Forecasts of the evaluation code for the app's reader to repeat."""
    rng = np.random.default_rng(7)
    base, minutes = E.shipped(road, file, [T.day_type(d) for d in dates])
    guess = E.fade(road, pace, base, minutes)
    known, age = E.last_known(road, pace)
    rows, way = [], directions(road)
    busy = np.argwhere(np.isfinite(known) & (known > 1.2))
    for s, d, o in busy[rng.choice(len(busy), count, replace=False)]:
        lead = int(rng.integers(0, 24))
        if E.ORIGINS[o] + lead >= T.SLOTS:
            continue
        midnight = datetime(*dates[d].timetuple()[:3], 8, tzinfo=timezone.utc)
        now = midnight + timedelta(minutes=5 * int(E.ORIGINS[o]))
        st = road.stations[s]
        rows.append({
            "id": st.id, "ref": st.ref, "lat": st.lat, "lng": st.lng, "bearing": way[s],
            "now": now.isoformat().replace("+00:00", "Z"),
            "measured": (now - timedelta(minutes=5 * float(age[s, d, o]))).isoformat().replace("+00:00", "Z"),
            "mph": round(float(road.free[s] / known[s, d, o]), 2),
            "at": (now + timedelta(minutes=5 * lead)).isoformat().replace("+00:00", "Z"),
            "factor": round(float(1 / guess[s, d, o, lead]), 3),
            "average": round(float(1 / base[s, d, E.ORIGINS[o] + lead]), 3),
        })
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--archive", type=Path, required=True)
    ap.add_argument("--cases", type=Path, help="also write forecasts for the test of the app's reader")
    args = ap.parse_args()
    road, pace, dates = E.prepare(args.archive)
    types = [T.day_type(d) for d in dates]
    minutes, marks = fade_minutes(road, pace, types)
    table = E.average(pace, types, "median", list(range(len(dates))), E.THREE)
    way = directions(road)
    file = {
        "source": "Caltrans PeMS station archive, District 5 and 4",
        "days": [dates[0].isoformat(), dates[-1].isoformat()],
        "fadeMinutes": minutes,
        "holidays": [d.isoformat() for y in range(2026, 2036) for d in T.days(date(y, 1, 1), date(y, 12, 31)) if T.holiday(d)],
        "stations": [
            {"id": s.id, "ref": s.ref, "lat": s.lat, "lng": s.lng, "bearing": way[i], "free": round(float(road.free[i]), 1),
             "average": np.clip(np.round(100 / table[i]), 1, 100).astype(int).tolist()}
            for i, s in enumerate(road.stations)
        ],
    }
    E.SHIPPED.write_text(json.dumps(file, separators=(",", ":")) + "\n")
    print(f"{len(road.stations)} stations, fade {minutes} min {dict(zip(FADES, marks))}, {E.SHIPPED.stat().st_size} bytes")
    if args.cases:
        args.cases.write_text(json.dumps(cases(file, road, pace, dates), separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
