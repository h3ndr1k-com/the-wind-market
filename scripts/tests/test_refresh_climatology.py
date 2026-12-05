"""Run: python3 -m unittest discover -s scripts/tests"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import refresh_climatology_from_ts as rc  # noqa: E402

BLOCK = """  {
    id: "la-ventana",
    name: "La Ventana",
    lat: 24.0468,
    lon: -109.9871,
    bestMonths: [1, 2, 3, 11, 12],
    meanWindKtsByMonth: [7.57, 8, 8, 7, 6, 5, 5, 5, 5, 6, 7, 7],
    kiteableHoursByMonth: [1.06, 1, 1, 1, 0.5, 0.3, 0.28, 0.2, 0.2, 0.5, 1, 1],
    climatologyThresholdKts: 12,
    meanAirTempCByMonth: [19, 19, 20, 22, 24, 27, 29, 30, 29, 27, 23, 20],
  },"""


class ParseSpot(unittest.TestCase):
    def test_old_method_needs_migration_and_is_not_refreshed(self):
        s = rc.parse_spot(BLOCK)
        self.assertTrue(s["needs_migration"])
        self.assertFalse(s["refreshed"])
        self.assertEqual(s["old_hours"][0], 1.06)
        self.assertEqual(s["best_months"], [1, 2, 3, 11, 12])

    def test_current_method_is_refreshed(self):
        block = rc.set_sample_point(BLOCK, {"lat": 24.15, "lon": -109.89})
        s = rc.parse_spot(block)
        self.assertFalse(s["needs_migration"])
        self.assertTrue(s["refreshed"])


class SamplePoint(unittest.TestCase):
    spot = {"id": "la-ventana", "lat": 24.0468, "lon": -109.9871}

    def test_override_wins(self):
        o = {"la-ventana": {"lat": 24.15, "lon": -109.89, "reason": "Cerralvo channel"}}
        r = rc.resolve_sample_point(self.spot, o, snap=lambda *_: self.fail("snap called"))
        self.assertEqual((r["source"], r["lat"], r["lon"]), ("override", 24.15, -109.89))

    def test_marine_snap_within_cap(self):
        r = rc.resolve_sample_point(self.spot, {}, snap=lambda *_: (24.0417, -109.7917))
        self.assertEqual(r["source"], "marine-snap")
        self.assertLess(r["km"], rc.MAX_SNAP_KM)

    def test_snap_too_far_falls_back_and_flags(self):
        r = rc.resolve_sample_point(self.spot, {}, snap=lambda *_: (25.0, -109.0))
        self.assertEqual(r["source"], "spot")
        self.assertTrue(r["flags"][0].startswith("water-cell-"))

    def test_no_water_cell_falls_back_and_flags(self):
        r = rc.resolve_sample_point(self.spot, {}, snap=lambda *_: None)
        self.assertEqual((r["source"], r["flags"]), ("spot", ["no-water-cell"]))


class Writes(unittest.TestCase):
    def test_sample_fields_written_once_and_replaced(self):
        b = rc.set_sample_point(BLOCK, {"lat": 24.1, "lon": -109.9})
        b = rc.set_sample_point(b, {"lat": 24.15, "lon": -109.89})
        self.assertEqual(b.count("climatologyLat:"), 1)
        self.assertIn("climatologyLat: 24.15,", b)
        self.assertIn(f'climatologyMethod: "{rc.METHOD}",', b)

    def test_review_flags(self):
        spot = rc.parse_spot(BLOCK)
        new = [6.0] + [1.0] * 11
        flags = rc.review_flags(spot, new, {"flags": []})
        self.assertIn("moved-4.9h", flags)
        self.assertIn("best-month-under-2h:2/3/11/12", flags)

    def test_bad_override_rejected(self):
        p = Path(self.id().replace(".", "_") + ".json")
        p.write_text('{"points": {"x": {"lat": 1, "lon": 2}}}')
        try:
            with self.assertRaises(ValueError):
                rc.load_sample_points(p)
        finally:
            p.unlink()


class FetchParams(unittest.TestCase):
    def test_archive_request_pins_ecmwf_ifs_2017_2024(self):
        seen = {}

        def fake_urlopen(url, timeout=0):
            seen["url"] = url
            raise rc.urllib.error.URLError("stop")

        with mock.patch.object(rc.urllib.request, "urlopen", fake_urlopen), \
                mock.patch.object(rc.time, "sleep", lambda *_: None):
            rc.fetch_climatology(24.0, -110.0)
        self.assertIn("models=ecmwf_ifs", seen["url"])
        self.assertIn("start_date=2017-01-01", seen["url"])
        self.assertIn("end_date=2024-12-31", seen["url"])


class CiGuard(unittest.TestCase):
    def test_refuses_migration_in_ci_without_flag(self):
        before = rc.TS_PATH.read_text()
        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true"}), \
                mock.patch.object(sys, "argv", ["x"]), \
                mock.patch.object(rc, "fetch_climatology", side_effect=AssertionError("fetched")), \
                mock.patch.object(rc, "marine_snap", side_effect=AssertionError("snapped")):
            self.assertEqual(rc.main(), 0)
        self.assertEqual(rc.TS_PATH.read_text(), before)


if __name__ == "__main__":
    unittest.main()
