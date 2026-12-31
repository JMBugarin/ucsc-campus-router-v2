"""Score travel-time forecasts for Highways 1 and 17 against simple averages.

Usage:
    python evaluate_traffic.py --archive <folder>               # rolling validation, 1 Nov to 14 Dec 2026
    python evaluate_traffic.py --archive <folder> --open-final  # the final test, 15 to 28 Dec 2026, once

Without --open-final the sealed days are not read. The final test fits nothing: it scores the file
that the app reads, web/public/data/traffic.json, as build_traffic.py wrote it from the earlier days.
A method wins with at least 10 percent lower error than the reference, a 95 percent interval over
days that excludes zero, and no loss on the slowest tenth of trips.
Needs numpy; the reference model `trees` also needs scikit-learn and is skipped without it.
"""

import argparse
import json
import warnings
from pathlib import Path

import numpy as np

import traffic_data as T

SHIPPED = Path(__file__).resolve().parents[1] / "web" / "public" / "data" / "traffic.json"
# Age in slots of the newest row that the live feed has: District 5 appears 14 minutes after its
# label and District 4 21 minutes after. Only the newest file counts, as in the app.
LATE = {"05": 3, "04": 5}
LEADS = 36
LIVE_LEADS = 24  # the app uses live speeds up to two hours ahead
ORIGINS = np.arange(48, 265, 3)  # 04:00 to 22:00
DEPARTURES = np.arange(60, 265, 3)  # 05:00 to 22:00
AHEAD = (0, 3, 6, 9, 12)
HALF_CELL = 0.6
PIECE = 0.2
PARTS = [
    ("1", "N", 351.0, 362.2, "Hwy 1 N, Watsonville to State Park"),
    ("1", "N", 362.2, 369.0, "Hwy 1 N, Park Ave to Hwy 17"),
    ("1", "S", 362.2, 369.0, "Hwy 1 S, Hwy 17 to Park Ave"),
    ("1", "S", 351.0, 362.2, "Hwy 1 S, State Park to Watsonville"),
    ("17", "N", 0.0, 13.0, "Hwy 17 N, Santa Cruz to summit"),
    ("17", "S", 0.0, 13.0, "Hwy 17 S, summit to Santa Cruz"),
    ("17", "N", 13.0, 22.2, "Hwy 17 N, summit to Hwy 85"),
    ("17", "S", 13.0, 22.2, "Hwy 17 S, Hwy 85 to summit"),
]
FOLDS = [(14, 21), (21, 28), (28, 35), (35, 44)]
FREE_DAYS = 14
FADES = (10, 20, 30, 45, 60, 90, 120, 180, 240, 360)
RIDGES = (1.0, 10.0, 100.0, 1000.0, 10000.0)
PULLS = (3, 30, 300)
rng = np.random.default_rng(26)


class Road:
    """The stations in use, their free speeds and the parts that trips drive over."""

    def __init__(self, found, speed):
        self.stations = found
        self.late = np.array([LATE["04" if s.id.startswith("4") else "05"] for s in found])
        day = speed[:, :FREE_DAYS, 60:265]
        self.free = np.array([np.nanmedian(v[v >= 50]) if (v >= 50).any() else 65.0 for v in day])
        n = len(found)
        self.ahead, self.behind = np.full(n, -1), np.full(n, -1)
        self.parts = []
        for ref, way in {(s.ref, s.dir) for s in found}:
            line = sorted((i for i in range(n) if (found[i].ref, found[i].dir) == (ref, way)), key=lambda i: found[i].mile, reverse=way == "S")
            for a, b in zip(line, line[1:]):
                if abs(found[a].mile - found[b].mile) <= 2:
                    self.ahead[a], self.behind[b] = b, a
        for ref, way, lo, hi, name in PARTS:
            line = sorted((i for i in range(n) if (found[i].ref, found[i].dir) == (ref, way) and lo <= found[i].mile <= hi), key=lambda i: found[i].mile, reverse=way == "S")
            if not line:
                continue
            # Miles from the start of the part. The cell of a station ends half way to the next one, or where the part ends.
            m = np.array([hi - found[i].mile if way == "S" else found[i].mile - lo for i in line])
            half = (m[1:] + m[:-1]) / 2
            start = np.maximum(m - HALF_CELL, np.concatenate([[0], half]))
            end = np.minimum(m + HALF_CELL, np.concatenate([half, [hi - lo]]))
            bare = start - np.concatenate([[0], end[:-1]])
            count = np.maximum(1, np.ceil((end - start) / PIECE - 1e-9).astype(int))
            lead = np.zeros(count.sum())
            lead[np.concatenate([[0], np.cumsum(count)[:-1]])] = bare
            self.parts.append((name, np.repeat(line, count).tolist(), np.repeat((end - start) / count, count), lead))

    def pace(self, speed):
        """Minutes per mile over the free pace: 1 is free, 2 takes twice as long."""
        return 1 / np.minimum(1, speed / self.free[:, None, None])


def average(pace, types, kind, days, wanted):
    """[station, type, quarter hour] over the given days."""
    s = pace.shape[0]
    out = np.ones((s, len(wanted), 96), np.float64)
    warnings.filterwarnings("ignore", "(Mean of empty|All-NaN) slice")
    stat = np.nanmean if kind == "mean" else np.nanmedian
    for k, group in enumerate(wanted):
        pick = [d for d in days if types[d] in group]
        if not pick:
            pick = list(days)
        x = pace[:, pick].reshape(s, len(pick), 96, 3).transpose(0, 2, 1, 3).reshape(s, 96, -1)
        v = stat(x, axis=2)
        out[:, k] = np.where(np.isfinite(v), v, 1)
    return out


THREE = ((0, 1), (2,), (3,))
FOUR = ((0,), (1,), (2,), (3,))
COLUMN3 = np.array([0, 0, 1, 2])


def plain(pace, types, kind, days, targets, leave_out=False):
    """The average for each target day as [station, target, slot]."""
    if not leave_out:
        a = average(pace, types, kind, days, THREE)
        return np.stack([np.repeat(a[:, COLUMN3[types[d]]], 3, axis=1) for d in targets], axis=1)
    return np.concatenate([plain(pace, types, kind, [x for x in days if x != d], [d]) for d in targets], axis=1)


def smooth_table(pace, types, days, kind, pull, width):
    """[station, 4 day types, quarter hour]: Friday apart, pulled to the plain average, smoothed."""
    a3 = average(pace, types, kind, days, THREE)[:, COLUMN3]
    a4 = average(pace, types, kind, days, FOUR)
    count = np.array([sum(types[d] == k for d in days) for k in range(4)])[None, :, None]
    a = (a4 * count + a3 * pull) / np.maximum(count + pull, 1e-9)
    if width:
        w = 1 - np.abs(np.arange(-width, width + 1)) / (width + 1)
        padded = np.pad(a, ((0, 0), (0, 0), (width, width)), mode="edge")
        a = sum(w[j] * padded[:, :, j : j + 96] for j in range(2 * width + 1)) / w.sum()
    return a


def smooth(pace, types, days, targets, kind, pull, width):
    a = smooth_table(pace, types, days, kind, pull, width)
    return np.stack([np.repeat(a[:, types[d]], 3, axis=1) for d in targets], axis=1)


def last_known(road, dev, back=0):
    """The value in the newest file at each origin and its age in slots; NaN where that file has none."""
    age = np.broadcast_to(road.late[:, None, None], dev.shape[:2] + (len(ORIGINS),))
    return dev[np.arange(len(dev))[:, None], :, ORIGINS - road.late[:, None] - back].transpose(0, 2, 1), age


def spread(base):
    """[station, day, origin, lead] of a [station, day, slot] table."""
    slot = np.minimum(ORIGINS[:, None] + np.arange(LEADS), T.SLOTS - 1)
    return base[:, :, slot]


def persist(road, live, base):
    value, _ = last_known(road, live)
    return np.where(np.isfinite(value)[..., None], value[..., None], spread(base))


def fade(road, live, base, minutes):
    value, age = last_known(road, live - base)
    w = np.exp(-(age[..., None] + np.arange(LEADS)) * 5 / minutes) * (np.arange(LEADS) <= LIVE_LEADS)
    return np.maximum(1, spread(base) + np.nan_to_num(value)[..., None] * w)


def inputs(road, live, base):
    dev = live - base
    now = np.nan_to_num(last_known(road, dev)[0])
    before = np.nan_to_num(last_known(road, dev, 3)[0])
    none = np.zeros_like(now[:1])
    padded = np.concatenate([now, none])
    return np.stack([now, before, padded[road.ahead], padded[road.behind], np.ones_like(now)], axis=-1)


def fit_ridge(road, live, pace, base, strength, pull=None):
    """Weights [lead, input], or [station, lead, input] pulled to them."""
    x, dev = inputs(road, live, base), pace - base
    s, n = x.shape[0], x.shape[-1]
    common, own = np.zeros((LEADS, n)), np.zeros((s, LEADS, n))
    ridge = np.diag([strength] * (n - 1) + [1e-6])
    for k in range(LEADS):
        slot = ORIGINS + k
        inside = slot < T.SLOTS
        y = np.full(x.shape[:3], np.nan)
        y[:, :, inside] = dev[:, :, slot[inside]]
        ok = np.isfinite(y)
        a, b = x[ok], y[ok]
        common[k] = np.linalg.solve(a.T @ a + ridge, a.T @ b)
        if pull is not None:
            for i in range(s):
                a, b = x[i][ok[i]], y[i][ok[i]]
                own[i, k] = common[k] + np.linalg.solve(a.T @ a + pull * np.eye(n), a.T @ (b - a @ common[k]))
    return common if pull is None else own


def fit_absolute(road, live, pace, base, strength):
    """The common weights again, for the absolute error that the score uses."""
    x, dev = inputs(road, live, base), pace - base
    n = x.shape[-1]
    out = np.zeros((LEADS, n))
    ridge = np.diag([strength] * (n - 1) + [1e-6])
    for k in range(LEADS):
        slot = ORIGINS + k
        inside = slot < T.SLOTS
        a, b = x[:, :, inside].reshape(-1, n), dev[:, :, slot[inside]].reshape(-1)
        ok = np.isfinite(b)
        a, b = a[ok], b[ok]
        w = np.linalg.solve(a.T @ a + ridge, a.T @ b)
        for _ in range(12):
            h = a / np.maximum(0.02, np.abs(b - a @ w))[:, None]
            w = np.linalg.solve(h.T @ a + ridge, h.T @ b)
        out[k] = w
    return out


def use_ridge(road, live, base, weights):
    x = inputs(road, live, base)
    rule = "sdoi,ki->sdok" if weights.ndim == 2 else "sdoi,ski->sdok"
    return np.maximum(1, spread(base) + np.einsum(rule, x, weights))


def trees(road, live, pace, base, new_live, new_base, loss):
    from sklearn.ensemble import HistGradientBoostingRegressor

    def table(p, b):
        x = inputs(road, p, b)[..., :4]
        full = np.empty(x.shape[:3] + (LEADS, 8), np.float32)
        full[..., :4] = x[..., None, :]
        full[..., 4] = np.arange(LEADS)
        full[..., 5] = ORIGINS[:, None] + np.arange(LEADS)
        full[..., 6] = spread(b)
        full[..., 7] = np.arange(x.shape[0])[:, None, None, None]
        return full

    x = table(live, base)
    slot = ORIGINS[:, None] + np.arange(LEADS)
    y = np.where(slot < T.SLOTS, (pace - base)[:, :, np.minimum(slot, T.SLOTS - 1)], np.nan)
    ok = np.flatnonzero(np.isfinite(y.ravel()))
    pick = np.random.default_rng(1).choice(ok, min(len(ok), 400_000), replace=False)
    model = HistGradientBoostingRegressor(loss=loss, max_iter=120, max_leaf_nodes=15, learning_rate=0.08, min_samples_leaf=200, l2_regularization=10, random_state=1)
    model.fit(x.reshape(-1, 8)[pick], y.ravel()[pick])
    new = table(new_live, new_base)
    return np.maximum(1, new[..., 6] + model.predict(new.reshape(-1, 8)).reshape(new.shape[:-1]))


def drive(road, part, pace, seen=None, ahead=0):
    """Minutes over a part for each [day, departure], which pieces counted, and the clock at the end.

    The road is driven in pieces of at most PIECE miles. A piece takes the value of its station at the
    moment when the car enters the piece, as the app does for a piece of road.

    `pace` is what was measured, [station, day, slot], a forecast of that shape, or a forecast
    [station, day, origin, lead] made `ahead` slots before departure. A station without a
    measurement at that moment of the real drive counts for no method; `seen` carries that.
    """
    _, line, miles, bare = part
    days = np.arange(pace.shape[1])[:, None]
    clock = np.broadcast_to(DEPARTURES * 5.0, (pace.shape[1], len(DEPARTURES))).copy()
    total, counted = np.zeros_like(clock), []
    origin = (DEPARTURES - ahead - ORIGINS[0]) // 3
    for n, (i, mile, gap) in enumerate(zip(line, miles, bare)):
        clock += gap
        slot = np.minimum((clock // 5).astype(int), T.SLOTS - 1)
        if pace.ndim == 3:
            p = pace[i, days, slot]
        else:
            p = pace[i, days, origin, np.minimum(slot - (DEPARTURES - ahead), LEADS - 1)]
        ok = np.isfinite(p) if seen is None else seen[n]
        counted.append(ok)
        spent = np.where(ok, p, 1) * mile * 60 / road.free[i]
        total += np.where(ok, spent, 0)
        clock += spent
    return total, np.array(counted), clock


class Score:
    """Errors in minutes, [day, part, departure time ahead, departure]; NaN where the trip is dropped."""

    def __init__(self, road, pace):
        self.road, self.true, self.seen, self.long = road, [], [], 0
        for part in road.parts:
            t, seen, end = drive(road, part, pace)
            share = np.tensordot(part[2], seen, 1) / part[2].sum()
            # No forecast reaches past midnight or so far ahead.
            long = (end >= T.SLOTS * 5) | (end - DEPARTURES * 5 >= (LEADS - AHEAD[-1]) * 5)
            self.long += int(long.sum())
            self.true.append(np.where((share >= 0.9) & ~long, t, np.nan))
            self.seen.append(seen)

    def errors(self, guess):
        out = []
        for part, true, seen in zip(self.road.parts, self.true, self.seen):
            ways = AHEAD if guess.ndim == 4 else (0,)
            out.append(np.stack([drive(self.road, part, guess, seen, a)[0] - true for a in ways], axis=1))
        e = np.stack(out, axis=1)
        return e if guess.ndim == 4 else np.repeat(e, len(AHEAD), axis=2)

    def mae(self, guess):
        return np.nanmean(np.abs(self.errors(guess)))


def pick(options, make, score):
    """The option with the lowest error on the inner validation days."""
    marks = [score.mae(make(o)) for o in options]
    return options[int(np.argmin(marks))]


def forecasts(road, live, pace, types, train, test, score_of, with_trees):
    """Every method, tuned inside the training days and then fitted on all of them."""
    cut = len(train) - 7
    early, late = train[:cut], train[cut:]
    inner = score_of(late)
    kinds = ("mean", "median")
    chosen = {}

    def bases(fit_days, use_days, kind):
        return plain(pace, types, kind, fit_days, fit_days, True), plain(pace, types, kind, fit_days, use_days)

    kind = chosen["average"] = pick(kinds, lambda k: plain(pace, types, k, early, late), inner)
    options = [(k, m) for k in kinds for m in FADES]
    fk, fm = chosen["fade"] = pick(options, lambda o: fade(road, live[:, late], plain(pace, types, o[0], early, late), o[1]), inner)
    inside = {k: bases(early, late, k) for k in kinds}

    def ridge(o, days, new, pair):
        w = fit_ridge(road, live[:, days], pace[:, days], pair[0], o[1], o[2] if len(o) > 2 else None)
        return use_ridge(road, live[:, new], pair[1], w)

    rk = chosen["ridge"] = pick([(k, r) for k in kinds for r in RIDGES], lambda o: ridge(o, early, late, inside[o[0]]), inner)
    rs = chosen["ridge by station"] = pick([(*rk, p) for p in PULLS], lambda o: ridge(o, early, late, inside[o[0]]), inner)

    def steady(o, days, new, pair):
        return use_ridge(road, live[:, new], pair[1], fit_absolute(road, live[:, days], pace[:, days], pair[0], o))

    ra = chosen["ridge, absolute"] = pick((1.0, 100.0), lambda o: steady(o, early, late, inside["median"]), inner)
    options = [(k, p, w) for k in kinds for p in (0, 1, 2, 4, 8, 1000) for w in (0, 1, 2, 3)]
    sm = chosen["smooth average"] = pick(options, lambda o: smooth(pace, types, early, late, *o), inner)

    base = plain(pace, types, kind, train, test)
    whole = {k: bases(train, test, k) for k in {rk[0], rs[0], "median"}}
    soon = {
        "free": np.ones((*pace[:, test].shape[:2], len(ORIGINS), LEADS)),
        "average": spread(base),
        "last": persist(road, live[:, test], base),
        "fade": fade(road, live[:, test], plain(pace, types, fk, train, test), fm),
        "ridge": ridge(rk, train, test, whole[rk[0]]),
        "ridge by station": ridge(rs, train, test, whole[rs[0]]),
        "ridge, absolute": steady(ra, train, test, whole["median"]),
    }
    if with_trees:
        def grow(o, days, new, pair):
            return trees(road, live[:, days], pace[:, days], pair[0], live[:, new], pair[1], o)
        loss = chosen["trees"] = pick(("squared_error", "absolute_error"), lambda o: grow(o, early, late, inside[rk[0]]), inner)
        soon["trees"] = grow(loss, train, test, whole[rk[0]])
    later = {"free": np.ones_like(base), "average": base, "smooth average": smooth(pace, types, train, test, *sm)}
    return soon, later, chosen


BASELINES = ("free", "average", "last", "fade")


def compare(errors, slow, days, reference=None, judged=()):
    """A table of errors and the reduction against the reference: the best baseline unless it is named.

    Only the methods in `judged` can win, or all candidates when the reference is not named."""
    marks = {k: float(np.nanmean(np.abs(e))) for k, e in errors.items()}
    best = reference or min((k for k in marks if k in BASELINES), key=marks.get)
    out = {"reference": best, "days": len(days), "methods": {}}
    draw = rng.integers(0, len(days), (10_000, len(days)))
    by_day = {k: np.nansum(np.abs(e), axis=(1, 2, 3)) for k, e in errors.items()}
    for k, e in errors.items():
        a = np.abs(e)
        row = {
            "minutes": marks[k],
            "slowest tenth": float(np.nanmean(np.where(slow, a, np.nan))),
            "bias": float(np.nanmean(e)),
            "by minutes ahead": {str(5 * h): float(np.nanmean(a[:, :, j])) for j, h in enumerate(AHEAD)},
            "by part": [float(np.nanmean(a[:, p])) for p in range(a.shape[1])],
        }
        if k != best:
            ratio = 1 - by_day[k][draw].sum(1) / by_day[best][draw].sum(1)
            row["reduction"] = 1 - marks[k] / marks[best]
            row["interval"] = [float(x) for x in np.quantile(ratio, [0.025, 0.975])]
        if k in judged or not reference and k not in BASELINES:
            row["wins"] = bool(row["reduction"] >= 0.1 and row["interval"][0] > 0 and row["slowest tenth"] <= float(np.nanmean(np.where(slow, np.abs(errors[best]), np.nan))))
        out["methods"][k] = row
    return out


def show(title, result):
    print(f"\n{title}: {result['days']} days, compared with: {result['reference']}")
    print(f"{'':18}{'min':>7}{'slow':>7}{'bias':>7}  {'0 / 15 / 30 / 45 / 60 min ahead':34}reduction [95 %]")
    for k, r in result["methods"].items():
        ahead = " ".join(f"{v:.3f}" for v in r["by minutes ahead"].values())
        gain = f"{100 * r['reduction']:+.1f} % [{100 * r['interval'][0]:+.1f}, {100 * r['interval'][1]:+.1f}]" if "reduction" in r else ""
        print(f"{k:18}{r['minutes']:7.3f}{r['slowest tenth']:7.3f}{r['bias']:+7.3f}  {ahead:34}{gain}{'  WINS' if r.get('wins') else ''}")


def join(blocks):
    return {k: np.concatenate([b[k] for b in blocks]) for k in blocks[0]}


def prepare(folder, sealed=False):
    """The road, the pace as the live reader hears it, the true pace and the dates; free speeds and stations always come from the development days."""
    found = T.stations(folder / "vds.xml")
    dates, raw = T.load(folder / "archive", found)
    speed = T.measured(raw)
    keep = T.usable(found, speed)
    road = Road([found[i] for i in keep], speed[keep])
    live, pace = road.pace(T.heard(raw)[keep]), road.pace(speed[keep])
    if sealed:
        more, raw = T.load(folder / "archive", found, sealed=True)
        dates = dates + more
        live, pace = (np.concatenate([a, road.pace(f(raw)[keep])], axis=1) for a, f in ((live, T.heard), (pace, T.measured)))
    return road, live, pace, dates


def shipped(road, file, types):
    """The average of the app's file for the given day types, as [station, day, slot], and its fade time."""
    rows = {s["id"]: s for s in file["stations"]}
    column = [0, 0, 1, 2]
    table = np.array([[rows[s.id]["average"][column[t]] for t in types] for s in road.stations], float)
    return np.repeat(100 / table, 3, axis=2), file["fadeMinutes"]


def slow_trips(road, pace, n_dev, score):
    """Trips at or above the 90th percentile of their part on the development days."""
    limit = np.nanquantile(np.stack(Score(road, pace[:, :n_dev]).true, axis=1), 0.9, axis=(0, 2))
    true = np.stack(score.true, axis=1)
    return np.repeat((true >= limit[None, :, None])[:, :, None], len(AHEAD), axis=2), limit


def final(folder, out):
    road, live, pace, dates = prepare(folder, sealed=True)
    n_dev = (T.SEAL - T.FIRST).days
    live, test, days = live[:, n_dev:], pace[:, n_dev:], dates[n_dev:]
    base, minutes = shipped(road, json.loads(SHIPPED.read_text()), [T.day_type(d) for d in days])
    score = Score(road, test)
    slow, _ = slow_trips(road, pace, n_dev, score)
    soon = {"free": np.ones_like(spread(base)), "average": spread(base), "last": persist(road, live, base), "fade": fade(road, live, base, minutes)}
    later = {"free": np.ones_like(base), "average": base}
    result = {
        "soon": compare({k: score.errors(v) for k, v in soon.items()}, slow, days, "average", ("fade",)),
        "later": compare({k: score.errors(v) for k, v in later.items()}, slow, days, "free", ("average",)),
    }
    print(f"trips scored: {int(np.isfinite(np.array(score.true)).sum())}, too long: {score.long}")
    report(result, [p[0] for p in road.parts], out)


def validate(folder, with_trees, out):
    road, live, pace, dates = prepare(folder)
    types = [T.day_type(d) for d in dates]

    def score_of(which):
        return Score(road, pace[:, which])

    soon, later, tested, chosen = [], [], [], []
    for a, b in FOLDS:
        train, test = list(range(a)), list(range(a, b))
        s, l, c = forecasts(road, live, pace, types, train, test, score_of, with_trees)
        score = score_of(test)
        soon.append({k: score.errors(v) for k, v in s.items()})
        later.append({k: score.errors(v) for k, v in l.items()})
        tested += test
        chosen.append(c)
        print(f"{dates[a]} to {dates[b - 1]}: {c}", flush=True)
    slow, limit = slow_trips(road, pace, len(dates), score_of(tested))
    work = np.array([types[d] < 2 for d in tested])
    e, l = join(soon), join(later)
    days = [dates[d] for d in tested]
    print(f"\n{len(road.stations)} stations, trips scored: {int(np.isfinite(e['free']).sum())}, too long: {score_of(tested).long}")
    print("free minutes and slow limit:", {p[0]: (round(float((p[2] * 60 / road.free[p[1]]).sum()), 1), round(float(x), 1)) for p, x in zip(road.parts, limit)})
    result = {
        "soon": compare(e, slow, days),
        "soon, workdays": compare({k: v[work] for k, v in e.items()}, slow[work], [d for d, w in zip(days, work) if w]),
        "later": compare(l, slow, days),
    }
    report(result, [p[0] for p in road.parts], out)
    print("\nby fold, soon")
    for (a, _), block in zip(FOLDS, soon):
        print(dates[a], "  ".join(f"{k} {np.nanmean(np.abs(v)):.3f}" for k, v in block.items()))


def report(result, parts, out):
    for k, r in result.items():
        show(k, r)
    print("\nby part, soon")
    for j, p in enumerate(parts):
        print(f"{p:38}", "  ".join(f"{k} {r['by part'][j]:.3f}" for k, r in result["soon"]["methods"].items()))
    if out:
        out.write_text(json.dumps({"parts": parts, **result}, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--archive", type=Path, required=True)
    ap.add_argument("--open-final", action="store_true", help="read the sealed days and run the final test")
    ap.add_argument("--no-trees", action="store_true")
    ap.add_argument("--observed", type=int, help="validation with another lowest percent observed")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    if args.observed and args.open_final:
        ap.error("the final test has a fixed rule")
    if args.observed:
        T.MIN_OBSERVED = args.observed
    if args.open_final:
        return final(args.archive, args.out)
    try:
        import sklearn  # noqa: F401
        with_trees = not args.no_trees
    except ImportError:
        with_trees = False
    validate(args.archive, with_trees, args.out)


if __name__ == "__main__":
    main()
