"""The road network from a small invented town (run: python -m unittest discover tests)."""

import hashlib
import json
import struct
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import build_road_graph as roads  # noqa: E402

LAT, LON = 37.3, -121.9


def node(i, x, y, **tags):
    return {"type": "node", "id": i, "lat": LAT + y / 1000, "lon": LON + x / 1000, **({"tags": tags} if tags else {})}


def way(i, nodes, highway="tertiary", **tags):
    return {"type": "way", "id": i, "nodes": nodes, "tags": {"highway": highway, **{k.replace("__", ":"): v for k, v in tags.items()}}}


def turn(i, kind, *members, **tags):
    return {"type": "relation", "id": i, "tags": {"type": "restriction", "restriction": kind, **tags},
            "members": [{"role": r, "type": t, "ref": n} for r, t, n in members]}


def town(*extra):
    # 1-2-3 along the bottom, 4-5-6 along the top, joined by 1-4, 2-5 and 3-6
    return {"elements": [node(1, 0, 0), node(2, 1, 0), node(3, 2, 0), node(4, 0, 1), node(5, 1, 1), node(6, 2, 1),
                         way(10, [1, 2], name="Low Street"), way(11, [2, 3], name="Low Street"), way(12, [4, 5, 6], name="Top Street"),
                         way(13, [1, 4]), way(14, [2, 5], name="Mid Street"), way(15, [3, 6]), *extra]}


def made(osm):
    coords, segments, signal = roads.split(osm)
    segments = roads.connected(segments)
    for i, s in enumerate(segments):
        s.id = i
    return segments, signal


class TestRoadGraph(unittest.TestCase):
    def test_access_most_exact_tag_wins(self):
        self.assertEqual(roads.rule({"access": "no", "motor_vehicle": "destination"}), "visit")
        self.assertEqual(roads.rule({"access": "no", "psv": "yes"}), "shut")
        self.assertEqual(roads.rule({"access": "permissive"}), "open")
        self.assertEqual(roads.rule({"access": "private", "motor_vehicle": "yes"}), "open")
        self.assertEqual(roads.rule({"access": "permit"}), "private")

    def test_bus_roads_and_shut_gates_are_left_out(self):
        ways = {s.way for s in made(town(way(20, [1, 5], access="no", psv="yes")))[0]}
        self.assertNotIn(20, ways)
        gate = node(7, 0.5, 0.5, barrier="gate", access="no")
        self.assertNotIn(21, {s.way for s in made(town(gate, way(21, [1, 7, 5])))[0]})
        for barrier in ({"barrier": "gate"}, {"barrier": "cattle_grid"}):
            self.assertIn(21, {s.way for s in made(town(node(7, 0.5, 0.5, **barrier), way(21, [1, 7, 5])))[0]})
        self.assertNotIn(21, {s.way for s in made(town(node(7, 0.5, 0.5, barrier="bollard"), way(21, [1, 7, 5])))[0]})

    def test_private_road_is_kept_when_it_leads_out(self):
        osm = town(node(7, 3, 3), node(8, 9, 9), node(9, 9.5, 9), way(20, [6, 7], "residential", access="private"),
                   way(21, [8, 9], "residential", access="private"))
        kept = {s.way: s.flags for s in made(osm)[0]}
        self.assertTrue(kept[20] & roads.PRIVATE)
        self.assertNotIn(21, kept)

    def test_one_way_and_speed(self):
        self.assertEqual(roads.direction({"highway": "motorway"}), roads.FORWARD)
        self.assertEqual(roads.direction({"highway": "primary", "oneway": "-1"}), roads.BACK)
        self.assertEqual(roads.direction({"highway": "tertiary", "junction": "roundabout"}), roads.FORWARD)
        self.assertEqual(roads.direction({"highway": "tertiary", "oneway": "reversible"}), 0)
        self.assertEqual(roads.speed({"highway": "motorway", "maxspeed": "50 mph"}), round(50 * 1.609 * 0.98))
        self.assertEqual(roads.speed({"highway": "residential", "maxspeed": "walk"}), round(25 * 1.609 * 0.8))

    def test_dead_end_one_way_is_dropped(self):
        ways = {s.way for s in made(town(node(7, 5, 5), way(20, [6, 7], oneway="yes")))[0]}
        self.assertNotIn(20, ways)

    def test_turn_bans(self):
        no = turn(30, "no_left_turn", ("from", "way", 10), ("via", "node", 2), ("to", "way", 14))
        only = turn(31, "only_straight_on", ("from", "way", 11), ("via", "node", 2), ("to", "way", 10))
        bus = turn(32, "no_left_turn", ("from", "way", 14), ("via", "node", 2), ("to", "way", 11), **{"except": "motorcar"})
        round_the_block = turn(33, "no_u_turn", ("from", "way", 10), ("via", "way", 14), ("to", "way", 12))
        osm = town(no, only, bus, round_the_block)
        segments, _ = made(osm)
        bans, _ = roads.bans_of(osm, segments)
        named = sorted(tuple(segments[d // 2].way for d in seq) for seq, _ in bans)
        self.assertEqual(named, [(10, 14), (10, 14, 12), (10, 14, 12), (11, 14)])

    def ways_of(self, *extra):
        osm = town(*extra)
        segments, _ = made(osm)
        return {(tuple(segments[d // 2].way for d in seq), hours) for seq, hours in roads.bans_of(osm, segments)[0]}

    def test_a_demanded_turn_over_a_middle_road_forbids_every_other_exit(self):
        over = turn(30, "only_right_turn", ("from", "way", 10), ("via", "way", 14), ("to", "way", 21))
        self.assertEqual(self.ways_of(way(21, [5, 3]), over), {((10, 11), ()), ((10, 14, 12), ())})

    def test_two_demands_from_one_road_allow_both(self):
        both = (turn(30, "only_straight_on", ("from", "way", 10), ("via", "node", 2), ("to", "way", 11)),
                turn(31, "only_left_turn", ("from", "way", 10), ("via", "node", 2), ("to", "way", 14)))
        self.assertEqual(self.ways_of(*both), set())
        self.assertEqual(self.ways_of(both[0]), {((10, 14), ())})

    def test_a_ban_keeps_its_hours(self):
        timed = turn(30, None, ("from", "way", 10), ("via", "node", 2), ("to", "way", 14))
        del timed["tags"]["restriction"]
        timed["tags"]["restriction:conditional"] = "no_left_turn @ (Mo-Fr 07:00-09:00)"
        self.assertEqual(self.ways_of(timed), {((10, 14), ((31, 420, 540),))})

    def test_hours(self):
        self.assertEqual(roads.hours_of("(Mo-Fr 07:00-09:00, 16:00-18:00)"), ((31, 420, 540), (31, 960, 1080)))
        self.assertEqual(roads.hours_of("(Sa 5:00-23:59;Su 12:00-21:00)"), ((32, 300, 1439), (64, 720, 1260)))
        self.assertEqual(roads.hours_of("(Fr-Mo 10:00-02:00; PH off)"), ((113, 600, 1560),))
        self.assertEqual(roads.hours_of("(Sa-Su)"), ((96, 0, 1440),))
        self.assertEqual(roads.hours_of("15:00-18:00"), ((127, 900, 1080),))
        self.assertEqual(roads.hours_of("(Aug15-Jun15: Mo-Fr 07:30-09:30, 13:30-15:30)"), ((31, 450, 570), (31, 810, 930)))
        self.assertEqual(roads.hours_of('("After ball park events")'), ())

    def test_streets_behind_visitor_roads_are_visitor_roads(self):
        osm = town(node(7, 4, 4), node(8, 5, 4), way(20, [6, 7], access="destination"), way(21, [7, 8]))
        segments, _ = made(osm)
        roads.enclose(segments)
        self.assertEqual({s.way for s in segments if s.flags & roads.LOCAL}, {20, 21})

    def test_signal_before_a_junction_belongs_to_it(self):
        osm = town()
        osm["elements"].insert(0, node(7, 0.9, 0, highway="traffic_signals"))
        next(e for e in osm["elements"] if e["id"] == 10)["nodes"] = [1, 7, 2]
        self.assertEqual(made(osm)[1], {2})

    def test_ramp_is_called_after_its_sign(self):
        self.assertEqual(roads.label({"highway": "motorway_link", "destination:ref": "CA 17 South;CA 1", "destination": "Santa Cruz"}), ">CA 17 South")
        self.assertEqual(roads.label({"highway": "primary", "name": "Bay Street"}), "Bay Street")

    def test_file_layout(self):
        index, files, _ = roads.build(town(), "test", "2026-01-01")
        self.assertEqual(index["segments"], 7)
        head = struct.unpack_from("<8I", files["frame"])
        magic, nodes, segments, bends, bans, names = head[:6]
        self.assertEqual(magic, roads.MAGIC)
        self.assertEqual((nodes, segments, head[6], head[7]), (6, 7, 0, 0))
        size = 32 + 8 * nodes + 12 * segments + 4 * (segments + 1) + 4 * bans + 4 * bends + 4 * segments + 4 * segments + nodes + names
        self.assertEqual(len(files["frame"]), size)
        self.assertIn("Low Street", json.loads(files["frame"][-names:]))


class TestBundledRoads(unittest.TestCase):
    def test_size_and_index(self):
        index = json.loads((roads.OUT / "index.json").read_text())
        files = sorted(p.stem for p in roads.OUT.glob("*.bin"))
        self.assertEqual(files, sorted(["frame", *(t["id"] for t in index["tiles"])]))
        self.assertLess(sum(p.stat().st_size for p in roads.OUT.glob("*.bin")), 15e6)
        self.assertEqual({p.stem: hashlib.md5(p.read_bytes()).hexdigest() for p in roads.OUT.glob("*.bin")}, index["md5"])
        heads = [struct.unpack("<8I", p.read_bytes()[:32]) for p in roads.OUT.glob("*.bin")]
        self.assertEqual({p.stem: p.stat().st_size for p in roads.OUT.glob("*.bin")}, {g: f[0] for g, f in index["files"].items()})
        self.assertEqual(sum(h[1] for h in heads), index["nodes"])
        self.assertEqual(sum(h[2] for h in heads), index["segments"])


if __name__ == "__main__":
    unittest.main()
