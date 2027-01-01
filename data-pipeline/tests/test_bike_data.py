"""The bike network and the racks from a small invented town (run: python -m unittest discover tests)."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import build_bike_data as bike  # noqa: E402

LAT, LON = 37.0, -122.0


def node(i, x, y):
    return {"type": "node", "id": i, "lat": LAT + y / 1000, "lon": LON + x / 1000}


def way(i, nodes, highway, **tags):
    return {"type": "way", "id": i, "nodes": nodes, "tags": {"highway": highway, **{k.replace("__", ":"): v for k, v in tags.items()}}}


def graph(*ways):
    nodes = [node(1, 0, 0), node(2, 1, 0), node(3, 2, 0), node(4, 0, 1), node(5, 1, 1), node(8, 9, 9), node(9, 9, 8)]
    return bike.network({"elements": [*nodes, *ways]}, lambda points: [0] * len(points))



class Ride(unittest.TestCase):
    def test_kinds(self):
        for tags, kind in [
            ({"highway": "residential"}, bike.ROAD),
            ({"highway": "cycleway"}, bike.PATH),
            ({"highway": "footway"}, bike.WALK),
            ({"highway": "footway", "bicycle": "yes"}, bike.PATH),
            ({"highway": "path", "bicycle": "no"}, bike.WALK),
            ({"highway": "path"}, bike.TRAIL),
            ({"highway": "path", "surface": "asphalt"}, bike.PATH),
            ({"highway": "residential", "bicycle": "dismount"}, bike.WALK),
        ]:
            self.assertEqual(bike.ride(tags)[0], kind, tags)

    def test_closed(self):
        self.assertIsNone(bike.ride({"highway": "service", "access": "private"}))
        self.assertIsNone(bike.ride({"highway": "primary", "bicycle": "no"}))
        self.assertIsNone(bike.ride({"highway": "path", "bicycle": "no", "foot": "no"}))
        self.assertIsNone(bike.ride({"highway": "residential", "bicycle": "dismount", "foot": "no"}))
        self.assertIsNotNone(bike.ride({"highway": "service", "access": "private", "bicycle": "yes"}))

    def test_one_way(self):
        for tags, way_ in [
            ({"oneway": "yes"}, 1), ({"oneway": "-1"}, -1), ({"junction": "roundabout"}, 1), ({}, 0),
            ({"oneway": "yes", "oneway:bicycle": "no"}, 0), ({"oneway": "yes", "cycleway": "opposite_lane"}, 0),
        ]:
            self.assertEqual(bike.ride({"highway": "residential", **tags})[1], way_, tags)


class Network(unittest.TestCase):
    def test_keeps_the_largest_part_with_names(self):
        g = graph(way(1, [1, 2], "residential", name="Bay Street"), way(2, [2, 3], "footway"), way(3, [8, 9], "residential"))
        self.assertEqual(len(g["lat"]), 3)
        self.assertEqual([g["edges"][3], g["edges"][7]], [bike.ROAD, bike.WALK])
        self.assertEqual((g["names"], g["name"]), (["Bay Street"], [0, -1]))

    def test_one_way_against_the_drawing_is_turned(self):
        g = graph(way(1, [1, 2], "residential", oneway="-1"), way(2, [2, 3], "residential"))
        self.assertEqual(g["oneway"], [0])
        self.assertEqual(g["edges"][:2], [1, 0])

    def test_nobody_walks_back_where_walking_is_closed(self):
        g = graph(way(1, [1, 2], "residential", oneway="yes", bicycle="yes", foot="no"), way(2, [2, 3], "residential", oneway="yes"))
        self.assertEqual((g["oneway"], g["noback"]), ([0, 1], [0]))

    def test_rides_rather_than_walks_between_the_same_junctions(self):
        g = graph(way(1, [1, 2], "footway"), way(2, [1, 5, 2], "residential"), way(3, [2, 3], "residential"))
        self.assertEqual(g["edges"][3], bike.ROAD)
        self.assertEqual(g["shapes"]["off"], [0, 1])


class Places(unittest.TestCase):
    def test_racks(self):
        found = bike.racks({"elements": [
            {"type": "node", "id": 2, "lat": LAT, "lon": LON, "tags": {"capacity": "12", "covered": "yes"}},
            {"type": "way", "id": 1, "center": {"lat": LAT, "lon": LON}, "tags": {"capacity": "many"}},
            {"type": "node", "id": 3, "lat": LAT, "lon": LON, "tags": {"access": "private"}},
            {"type": "node", "id": 4, "lat": LAT, "lon": LON, "tags": {"bicycle_parking": "lockers"}},
        ]}, lambda at: "the Library")
        self.assertEqual(found, [
            {"id": "rack-n2", "lat": LAT, "lon": LON, "near": "the Library", "spaces": 12, "covered": True},
            {"id": "rack-w1", "lat": LAT, "lon": LON, "near": "the Library"},
        ])

    def test_stations_lose_their_number(self):
        found = bike.stations({"data": {"stations": [{"station_id": "a", "name": "12 -  Bay  & Mission", "lat": LAT, "lon": LON}]}})
        self.assertEqual(found, [{"id": "a", "name": "Bay & Mission", "lat": LAT, "lon": LON}])

    def test_the_files_agree(self):
        g = json.loads(bike.NETWORK.read_text())
        places = json.loads(bike.PLACES.read_text())
        streets_ = len(g["edges"]) // 4
        self.assertEqual(len(g["name"]), streets_)
        self.assertEqual({len(g["lat"])}, {len(g["lon"]), len(g["ele"])})
        self.assertLess(max(g["oneway"]), streets_)
        self.assertGreater(len(places["racks"]), 300)
        self.assertGreater(len(places["stations"]), 50)
        ids = [p["id"] for p in places["racks"] + places["stations"]]
        self.assertEqual(len(ids), len(set(ids)))


if __name__ == "__main__":
    unittest.main()
