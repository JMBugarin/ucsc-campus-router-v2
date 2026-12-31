import copy
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import fetch_parking as fp  # noqa: E402
from fetch_facilities import ring_centroid  # noqa: E402

SAMPLE = json.loads((HERE / "parking_sample.json").read_text())
WEEKDAYS = {"days": "weekdays", "from": 420, "to": 1230}


def build(change=None, **kw):
    s = copy.deepcopy(SAMPLE)
    if change:
        change(s)
    return fp.build(s["layer"], s["zones"], s["page"], s["roads"], kw.get("read", "2026-12-30"), fewest=kw.get("fewest", 10))


def properties(s, num):
    return next(f["properties"] for f in s["layer"]["features"] if f["properties"]["NUM"] == num)


class Reading(unittest.TestCase):
    def test_hours_of_the_layer_and_of_the_table(self):
        self.assertEqual(fp.hours("Mon-Fri, 7:00am-8:30pm"), WEEKDAYS)
        self.assertEqual(fp.hours("Mon--Fri \n7:00a--8:30p"), WEEKDAYS)
        self.assertEqual(fp.hours("Daily\n4:30--8:30p"), {"days": "all", "from": 990, "to": 1230})
        self.assertEqual(fp.hours("Daily, 24 hours"), fp.ALWAYS)
        for bad in ("Mon-Sat, 7:00am-8:30pm", "Daily, 9:00pm-7:00am", "Mon-Fri, 24 hours", "", None):
            with self.assertRaises(fp.ShapeError, msg=str(bad)):
                fp.hours(bad)

    def test_noon_and_midnight(self):
        self.assertEqual([fp.minutes(t) for t in ("12am", "12:30pm", "6am")], [0, 750, 360])

    def test_permits(self):
        self.assertEqual(fp.permits("101", "A, C 111A, Mobile Pay, R Permits after 5:00 p.m. only"), (["A", "C111A", "R"], {"R": 1020}))
        self.assertEqual(fp.permits("162", "A, C"), (["A", "C162"], {}))
        with self.assertRaises(fp.ShapeError):
            fp.permits("101", "A, Z9")


class Lots(unittest.TestCase):
    def setUp(self):
        self.data = build()
        self.lots = {x["id"]: x for x in self.data["lots"]}

    def test_a_lot_with_everything(self):
        lot = self.lots["lot-101"]
        self.assertEqual(lot["name"], "Lot 101 Hahn Student Services")
        self.assertEqual(lot["permits"], ["A", "N", "NC", "MC", "Medical", "R"])
        self.assertEqual(lot["permitFrom"], {"R": 1020})
        self.assertEqual(lot["hours"], WEEKDAYS)
        self.assertEqual(lot["pay"], {"hourly": 180, "hours": WEEKDAYS, "flat": True})
        self.assertEqual(lot["spaces"], {"permit": 122, "pay": 43, "disabled": 3, "medical": 3, "motorcycle": 8})
        self.assertNotIn("status", lot)

    def test_pay_hours(self):
        self.assertEqual(self.lots["lot-112"]["pay"], {"hours": WEEKDAYS, "flat": True})
        self.assertEqual(self.lots["lot-103a"]["pay"]["hours"]["from"], 480)
        self.assertEqual(self.lots["lot-103a"]["hours"]["from"], 465)
        self.assertEqual(self.lots["lot-134"]["pay"]["hours"], {"days": "weekdays", "from": 420, "to": 1020})
        self.assertEqual(self.lots["lot-134"]["hours"], fp.ALWAYS)
        self.assertEqual(self.lots["lot-164"]["pay"]["hours"], {"days": "all", "from": 420, "to": 1230})

    def test_the_shorter_limit_counts(self):
        data = build(lambda s: properties(s, "101").update(PARKMOBILE_INFORMATION="30 Minutes"))
        self.assertEqual(next(x for x in data["lots"] if x["id"] == "lot-101")["pay"]["hourly"], 30)

    def test_status(self):
        self.assertEqual({k: self.lots[k].get("status") for k in ("lot-143", "lot-207", "lot-302", "lot-113")},
                         {"lot-143": "unsure", "lot-207": "visitors", "lot-302": "construction", "lot-113": None})
        self.assertEqual(self.lots["lot-203"]["noParking"], [0, 360])

    def test_an_entrance_only_where_one_road_goes_in(self):
        self.assertAlmostEqual(self.lots["lot-103a"]["entrance"]["lat"], 36.9947, places=3)
        self.assertNotIn("entrance", self.lots["lot-101"])


class Shape(unittest.TestCase):
    def test_a_bent_lot_is_marked_inside(self):
        bent = [[0, 0], [10, 0], [10, 1], [1, 1], [1, 10], [0, 10], [0, 0]]
        lon, lat = fp.middle(bent)
        self.assertTrue(0 < lon < 1 and 0 < lat < 10)

    def test_the_centroid_of_a_small_shape_far_from_zero(self):
        ring = [(-122.055, 36.995), (-122.05499, 36.995), (-122.05499, 36.99501), (-122.055, 36.99501), (-122.055, 36.995)]
        lon, lat = ring_centroid(ring)
        self.assertAlmostEqual(lon, -122.054995, places=7)
        self.assertAlmostEqual(lat, 36.995005, places=7)


class ChangedSources(unittest.TestCase):
    def fails(self, change, message, **kw):
        with self.assertRaisesRegex(fp.ShapeError, message):
            build(change, **kw)

    def test_each_change_stops_the_step(self):
        self.fails(lambda s: properties(s, "101").pop("ENFORCEMENT"), "ENFORCEMENT")
        self.fails(lambda s: properties(s, "101").update(ENFORCEMENT="Weekdays"), "unreadable hours")
        self.fails(lambda s: properties(s, "101").update(PERMIT_SPACES="many"), "number of spaces")
        self.fails(lambda s: properties(s, "203").update(NOTES="No parking overnight"), "unreadable note")
        self.fails(lambda s: s["layer"].update(type="Error"), "unexpected lot layer")
        self.fails(lambda s: s["layer"].update(exceededTransferLimit=True), "unexpected lot layer")
        self.fails(lambda s: s["layer"]["features"][0].update(geometry=None), "no outline")
        self.fails(lambda s: s["layer"]["features"].append(s["layer"]["features"][0]), "numbers")
        self.fails(lambda s: s["layer"]["features"].pop(), "zones without a lot|lots", fewest=len(SAMPLE["layer"]["features"]))
        self.fails(lambda s: s.update(zones=s["zones"].replace("Hourly", "Weekly")), "other columns")
        self.fails(lambda s: s.update(zones=s["zones"].replace("3 hours", "a while")), "unreadable zone")
        self.fails(lambda s: s.update(zones=s["zones"].replace("Lot 101", "Lot 999")), "zones without a lot")
        self.fails(lambda s: s.update(page=s["page"].replace("$2.75", "$3.00")), "no longer says")
        self.fails(lambda s: s["roads"].update(elements=[]), "no roads")
        self.fails(None, "HOLIDAYS", read="2027-12-01")


class ShippedData(unittest.TestCase):
    def test_every_lot_is_there_and_near_campus(self):
        data = json.loads(fp.OUT.read_text())
        self.assertGreaterEqual(len(data["lots"]), fp.FEWEST_LOTS)
        self.assertEqual(data["rates"], fp.RATES)
        self.assertEqual((data["holidays"], data["holidaysTo"]), (fp.HOLIDAYS, fp.HOLIDAYS[-1]))
        for x in data["lots"]:
            self.assertTrue(36.94 < x["lat"] < 37.01 and -122.08 < x["lng"] < -122.04, x["id"])
            if "entrance" in x:
                self.assertLess(abs(x["entrance"]["lat"] - x["lat"]) + abs(x["entrance"]["lng"] - x["lng"]), 0.0015, x["id"])


if __name__ == "__main__":
    unittest.main()
