"""The traffic archive reader and the scoring rules (no network, made-up sensors)."""

import gzip
import subprocess
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import evaluate_traffic as E  # noqa: E402
import traffic_data as T  # noqa: E402

VDS = '<vds id="{}" name="x" type="{}" county_id="87" freeway_id="1" freeway_dir="N" lanes="2" abs_pm="{}" latitude="36.9" longitude="-122"/>'


def road(miles=(360.0, 361.0, 362.0), way="N", district="5"):
    found = [T.Station(f"{district}{i}", "1", way, m, 36.9, -122.0, 2, "x") for i, m in enumerate(miles)]
    return E.Road(found, np.full((len(miles), 14, T.SLOTS), 60.0))


class TestArchive(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        (self.dir / "dev").mkdir()
        (self.dir / "sealed").mkdir()
        for day in T.days(T.FIRST, date(2026, 12, 14)):
            self.write("dev", day, [])

    def write(self, folder, day, rows):
        with gzip.open(self.dir / folder / f"d05_text_station_5min_{day:%Y_%m_%d}.txt.gz", "wt") as f:
            f.writelines(f"{day:%m/%d/%Y} {t}:00,{s},5,1,N,ML,.3,20,{seen},{flow},.05,{v},1\n" for t, s, seen, flow, v in rows)

    def test_reads_rows_into_their_slot(self):
        self.write("dev", T.FIRST, [("07:55", "9", 100, 50, 61.5), ("07:55", "8", 100, 50, 30)])
        dates, raw = T.load(self.dir, [T.Station("9", "1", "N", 1, 0, 0, 2, "x")])
        self.assertEqual((dates[0], dates[-1]), (date(2026, 11, 1), date(2026, 12, 14)))
        self.assertAlmostEqual(float(raw["speed"][0, 0, 95]), 61.5)
        self.assertEqual(int(np.isfinite(raw["speed"]).sum()), 1)

    def test_sealed_days_stay_closed(self):
        self.write("dev", T.FIRST, [("07:55", "9", 100, 50, 61.5)])
        self.write("sealed", T.SEAL, [("07:55", "9", 100, 50, 20)])
        (self.dir / "vds.xml").write_text(VDS.format("9", "ML", "360"))
        opened = []
        real = gzip.open
        with mock.patch.object(T.gzip, "open", lambda p, *a, **k: opened.append(str(p)) or real(p, *a, **k)):
            _, raw = T.load(self.dir, T.stations(self.dir / "vds.xml"))
        self.assertEqual(int(np.isfinite(raw["speed"]).sum()), 1)
        self.assertEqual([p for p in opened if "sealed" in p], [])

    def test_a_missing_day_is_an_error(self):
        (self.dir / "dev" / "d05_text_station_5min_2026_11_20.txt.gz").unlink()
        with self.assertRaises(FileNotFoundError):
            T.load(self.dir, [])

    def test_final_needs_its_flag(self):
        with mock.patch.object(E, "final") as final, mock.patch.object(E, "validate") as validate:
            with mock.patch.object(sys, "argv", ["x", "--archive", "a"]):
                E.main()
            self.assertEqual((final.called, validate.called), (False, True))
            with mock.patch.object(sys, "argv", ["x", "--archive", "a", "--open-final"]):
                E.main()
            self.assertTrue(final.called)

    def test_help(self):
        self.assertEqual(subprocess.run([sys.executable, ROOT / "evaluate_traffic.py", "--help"], capture_output=True).returncode, 0)

    def test_only_real_measurements(self):
        shape = (1, 1, T.SLOTS)
        raw = {"speed": np.arange(T.SLOTS, dtype=float).reshape(shape) % 7 + 60, "flow": np.full(shape, 40.0), "observed": np.full(shape, 100.0)}
        raw["observed"][0, 0, 5] = 0
        raw["flow"][0, 0, 6] = 0
        raw["speed"][0, 0, 7] = 120
        raw["speed"][0, 0, 100:112] = 65
        raw["speed"][0, 0, 200:211] = 65.5
        bad = np.flatnonzero(np.isnan(T.measured(raw)[0, 0]))
        self.assertEqual(bad.tolist(), [5, 6, 7, *range(100, 112)])

    def test_one_station_for_a_place(self):
        s = [T.Station(str(i), "1", "S", m, 0, 0, lanes, "x") for i, (m, lanes) in enumerate([(368.43, 1), (368.43, 2), (366.0, 2)])]
        speed = np.full((3, 2, T.SLOTS), 60.0)
        speed[2, :, :200] = np.nan
        self.assertEqual(T.usable(s, speed), [1])


class TestCalendar(unittest.TestCase):
    def test_day_types(self):
        wanted = {date(2026, 11, 2): 0, date(2026, 11, 6): 1, date(2026, 11, 7): 2, date(2026, 11, 8): 3, date(2026, 11, 11): 3, date(2026, 11, 26): 3, date(2026, 11, 27): 3, date(2026, 12, 25): 3, date(2027, 1, 18): 3, date(2027, 5, 31): 3, date(2027, 9, 6): 3, date(2027, 9, 13): 0}
        self.assertEqual({d: T.day_type(d) for d in wanted}, wanted)


class TestScore(unittest.TestCase):
    def test_minutes_by_hand(self):
        r = road()
        pace = np.ones((3, 1, T.SLOTS))
        _, _, miles, bare = r.parts[0]
        np.testing.assert_allclose(miles, [1.1, 1.0, 1.1])
        np.testing.assert_allclose(bare, 0)
        self.assertAlmostEqual(E.drive(r, r.parts[0], pace)[0][0, 0], 3.2)
        pace[1, 0, 60] = 4
        self.assertAlmostEqual(E.drive(r, r.parts[0], pace)[0][0, 0], 6.2)

    def test_the_clock_moves_along_the_road(self):
        r = road()
        pace = np.ones((3, 1, T.SLOTS))
        pace[0, 0, 60] = 5
        pace[2, 0, 61] = 3
        self.assertAlmostEqual(E.drive(r, r.parts[0], pace)[0][0, 0], 1.1 * 5 + 1 + 1.1 * 3)

    def test_southbound_meets_the_far_station_first(self):
        r = road(way="S")
        self.assertEqual(r.parts[0][1], [2, 1, 0])

    def test_missing_station_counts_for_nobody(self):
        r = road(tuple(355 + 0.5 * k for k in range(14)))
        pace = np.ones((14, 1, T.SLOTS))
        pace[3] = np.nan
        guess = np.full((14, 1, T.SLOTS), 2.0)
        score = E.Score(r, pace)
        e = score.errors(guess)
        self.assertAlmostEqual(e[0, 0, 0, 0], score.true[0][0, 0])
        pace[4] = np.nan
        self.assertTrue(np.isnan(E.Score(r, pace).true[0][0, 0]))

    def test_no_forecast_sees_what_the_feed_does_not_have_yet(self):
        rng = np.random.default_rng(0)
        pace, base = 1 + rng.random((3, 2, T.SLOTS)), np.full((3, 2, T.SLOTS), 1.2)
        weights = rng.random((E.LEADS, 5))
        o = 20
        for district, newest in (("5", 3), ("4", 5)):
            r = road(district=district)
            for f in (lambda p, r=r: E.persist(r, p, base), lambda p, r=r: E.fade(r, p, base, 30), lambda p, r=r: E.use_ridge(r, p, base, weights)):
                changed = pace.copy()
                changed[:, :, E.ORIGINS[o] - newest + 1 :] = 9
                np.testing.assert_array_equal(f(pace)[:, :, : o + 1], f(changed)[:, :, : o + 1])
                changed[:, :, E.ORIGINS[o] - newest] = 9
                self.assertFalse(np.array_equal(f(pace)[:, :, o], f(changed)[:, :, o]))

    def test_left_out_day_is_not_in_its_average(self):
        pace = np.ones((1, 4, T.SLOTS))
        pace[0, 2] = 5
        out = E.plain(pace, [0, 0, 0, 0], "mean", [0, 1, 2, 3], [0, 1, 2, 3], leave_out=True)
        np.testing.assert_allclose(out[0, :, 0], [7 / 3, 7 / 3, 1, 7 / 3])

    def test_fade_reaches_the_average(self):
        pace, base = np.full((1, 1, T.SLOTS), 3.0), np.ones((1, 1, T.SLOTS))
        got = E.fade(road((360.0,)), pace, base, 30)[0, 0, 0]
        self.assertAlmostEqual(got[0], 1 + 2 * np.exp(-0.5))
        self.assertAlmostEqual(got[6], 1 + 2 * np.exp(-1.5))

    def test_a_win_needs_ten_percent_every_day(self):
        base = np.ones((10, 1, 5, 4))
        slow = np.ones(base.shape, bool)
        good = E.compare({"average": base, "ridge": base * 0.8}, slow, range(10))["methods"]["ridge"]
        self.assertTrue(good["wins"])
        self.assertAlmostEqual(good["reduction"], 0.2)
        close = E.compare({"average": base, "ridge": base * 0.95}, slow, range(10))["methods"]["ridge"]
        self.assertFalse(close["wins"])
        uneven = base * 1.1
        uneven[0] = 0
        self.assertFalse(E.compare({"average": base, "ridge": uneven}, slow, range(10))["methods"]["ridge"]["wins"])


if __name__ == "__main__":
    unittest.main()
