import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from fetch_facilities import ring_centroid  # noqa: E402

ROOT = HERE.parents[1]


class Centres(unittest.TestCase):
    def test_a_small_outline_keeps_its_centre(self):
        lon, lat, d = -122.0612345, 36.9987654, 0.00004
        ring = [(lon - d, lat - d), (lon + d, lat - d), (lon + d, lat + d), (lon - d, lat + d)]
        x, y = ring_centroid(ring + ring[:1])
        self.assertAlmostEqual(x, lon, places=7)
        self.assertAlmostEqual(y, lat, places=7)

    def test_a_line_falls_back_to_the_mean(self):
        x, y = ring_centroid([(-122.0, 37.0), (-122.0002, 37.0), (-122.0, 37.0)])
        self.assertAlmostEqual(y, 37.0)
        self.assertTrue(-122.0002 <= x <= -122.0)

    def test_every_home_sits_inside_its_outline(self):
        rows = json.loads((ROOT / "data" / "housing.json").read_text(encoding="utf-8"))["buildings"]
        for r in rows:
            lats, lons = zip(*r["approach"])
            with self.subTest(r["name"]):
                self.assertTrue(min(lats) - 1e-4 <= r["lat"] <= max(lats) + 1e-4)
                self.assertTrue(min(lons) - 1e-4 <= r["lon"] <= max(lons) + 1e-4)


if __name__ == "__main__":
    unittest.main()
