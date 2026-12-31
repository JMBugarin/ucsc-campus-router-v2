"""Read the Caltrans 5-minute station archive for Highways 1 and 17 near Santa Cruz.

The archive is public (https://pems.dot.ca.gov/feeds/clhouse/) and stays outside the repository:
one folder with `vds_config.xml` (the sensor list), `dev/` and `sealed/`. `sealed/` holds the last
14 days, 2026-12-15 to 2026-12-28; only `load(..., sealed=True)` opens it.
"""

import gzip
import re
from datetime import date, timedelta
from pathlib import Path
from typing import NamedTuple

import numpy as np

FIRST = date(2026, 11, 1)
SEAL = date(2026, 12, 15)
LAST = date(2026, 12, 28)
SLOTS = 288
MIN_OBSERVED = 50
STUCK = 12
MIN_USABLE = 0.6
SAME_PLACE = 0.05
# Highway 17 as far as Highway 85, by absolute mile
REACH = {"1": (351.0, 369.0), "17": (0.0, 22.2)}


class Station(NamedTuple):
    id: str
    ref: str
    dir: str
    mile: float
    lat: float
    lng: float
    lanes: int
    name: str


def stations(vds: Path) -> list[Station]:
    text = vds.read_text(encoding="utf-8")
    out = []
    for tag in re.findall(r"<vds [^>]*>", text):
        a = dict(re.findall(r'(\w+)="([^"]*)"', tag))
        reach = REACH.get(a["freeway_id"])
        if a["type"] != "ML" or a["county_id"] not in ("85", "87") or not reach:
            continue
        mile = float(a["abs_pm"])
        if reach[0] <= mile <= reach[1]:
            out.append(Station(a["id"], a["freeway_id"], a["freeway_dir"], mile, float(a["latitude"]), float(a["longitude"]), int(a["lanes"]), a["name"]))
    return sorted(set(out), key=lambda s: (s.ref, s.dir, s.mile, s.id))


def days(first: date, last: date) -> list[date]:
    return [first + timedelta(d) for d in range((last - first).days + 1)]


def load(archive: Path, found: list[Station], sealed: bool = False) -> tuple[list[date], dict[str, np.ndarray]]:
    """speed, flow, occupancy and percent observed as [station, day, slot]; NaN where there is no row."""
    span = days(SEAL, LAST) if sealed else days(FIRST, SEAL - timedelta(1))
    row = {s.id: i for i, s in enumerate(found)}
    shape = (len(found), len(span), SLOTS)
    out = {k: np.full(shape, np.nan, np.float32) for k in ("speed", "flow", "occ", "observed")}
    for d, day in enumerate(span):
        for district in ("05", "04"):
            path = archive / ("sealed" if sealed else "dev") / f"d{district}_text_station_5min_{day:%Y_%m_%d}.txt.gz"
            seen = set()
            with gzip.open(path, "rt", encoding="ascii", errors="replace") as lines:
                for line in lines:
                    c = line.split(",", 12)
                    i = row.get(c[1])
                    if i is None or c[0][:10] != f"{day:%m/%d/%Y}":
                        continue
                    t = int(c[0][11:13]) * 12 + int(c[0][14:16]) // 5
                    if (c[1], t) in seen:
                        raise ValueError(f"{path.name} has two rows for {c[1]} at {c[0]}")
                    seen.add((c[1], t))
                    for key, col in (("observed", 8), ("flow", 9), ("occ", 10), ("speed", 11)):
                        if c[col]:
                            out[key][i, d, t] = float(c[col])
    return span, out


def heard(raw: dict[str, np.ndarray]) -> np.ndarray:
    """Speeds that the live reader would take: each row is judged by itself, because the rest is not known yet."""
    v = raw["speed"]
    return np.where((raw["observed"] >= MIN_OBSERVED) & (v >= 3) & (v <= 90) & (raw["flow"] > 0), v, np.nan)


def measured(raw: dict[str, np.ndarray]) -> np.ndarray:
    """What `heard` takes and later rows confirm: not frozen for an hour. For the truth and the averages only."""
    v = raw["speed"]
    s, d, _ = v.shape
    same = np.zeros((s, d * SLOTS), bool)
    a, f = v.reshape(s, -1), raw["flow"].reshape(s, -1)
    same[:, 1:] = (a[:, 1:] == a[:, :-1]) & (f[:, 1:] == f[:, :-1])
    frozen = np.zeros_like(same)
    for i in range(s):
        start = 0
        for t in range(1, d * SLOTS + 1):
            if t == d * SLOTS or not same[i, t]:
                if t - start >= STUCK:
                    frozen[i, start:t] = True
                start = t
    return np.where(frozen.reshape(v.shape), np.nan, heard(raw))


def usable(found: list[Station], speed: np.ndarray) -> list[int]:
    """The stations worth using, one for each place and direction."""
    share = np.isfinite(speed).mean(axis=(1, 2))
    keep: list[int] = []
    for i in sorted(range(len(found)), key=lambda i: (-found[i].lanes, -share[i])):
        s = found[i]
        near = any(found[j].ref == s.ref and found[j].dir == s.dir and abs(found[j].mile - s.mile) < SAME_PLACE for j in keep)
        if share[i] >= MIN_USABLE and not near:
            keep.append(i)
    return sorted(keep)


def nth(year: int, month: int, weekday: int, n: int) -> date:
    """The nth weekday (Monday 0) of a month; n = -1 is the last."""
    if n < 0:
        end = date(year + month // 12, month % 12 + 1, 1) - timedelta(1)
        return end - timedelta((end.weekday() - weekday) % 7)
    start = date(year, month, 1)
    return start + timedelta((weekday - start.weekday()) % 7 + 7 * (n - 1))


def holiday(day: date) -> bool:
    """US federal holidays on their own date, and the day after Thanksgiving."""
    y = day.year
    fixed = {(1, 1), (6, 19), (7, 4), (11, 11), (12, 25)}
    thanks = nth(y, 11, 3, 4)
    moving = {nth(y, 1, 0, 3), nth(y, 2, 0, 3), nth(y, 5, 0, -1), nth(y, 9, 0, 1), nth(y, 10, 0, 2), thanks, thanks + timedelta(1)}
    return (day.month, day.day) in fixed or day in moving


def day_type(day: date) -> int:
    """0 Monday to Thursday, 1 Friday, 2 Saturday, 3 Sunday or holiday."""
    if holiday(day) or day.weekday() == 6:
        return 3
    return {4: 1, 5: 2}.get(day.weekday(), 0)
