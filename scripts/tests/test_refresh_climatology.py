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
        block = rc.set_sample_point(BLOCK, {"cell_lat": 24.15, "cell_lon": -109.89})
        s = rc.parse_spot(block)
        self.assertFalse(s["needs_migration"])
        self.assertTrue(s["refreshed"])


class SamplePoint(unittest.TestCase):
    spot = {"id": "la-ventana", "lat": 24.0468, "lon": -109.9871}

    def test_override_moves_request_point(self):
        o = {"la-ventana": {"lat": 24.15, "lon": -109.89, "reason": "Cerralvo channel"}}
        r = rc.resolve_sample_point(self.spot, o)
        self.assertEqual((r["source"], r["lat"], r["lon"]), ("override", 24.15, -109.89))

    def test_default_is_spot(self):
        r = rc.resolve_sample_point(self.spot, {})
        self.assertEqual((r["source"], r["lat"]), ("spot", 24.0468))

    def test_records_model_cell_and_flags_far_cells(self):
        near = rc.finish_sample(self.spot, rc.resolve_sample_point(self.spot, {}), (24.0773, -109.9682))
        self.assertEqual((near["cell_lat"], near["flags"]), (24.0773, []))
        far = rc.finish_sample(self.spot, rc.resolve_sample_point(self.spot, {}), (24.5, -109.9))
        self.assertTrue(far["flags"][0].startswith("sea-cell-"))


class Writes(unittest.TestCase):
    def test_sample_fields_written_once_and_replaced(self):
        b = rc.set_sample_point(BLOCK, {"cell_lat": 24.1, "cell_lon": -109.9})
        b = rc.set_sample_point(b, {"cell_lat": 24.15, "cell_lon": -109.89})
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
        self.assertIn("cell_selection=sea", seen["url"])
        self.assertIn("start_date=2017-01-01", seen["url"])
        self.assertIn("end_date=2024-12-31", seen["url"])


def _catalog(n_current: int, n_old: int) -> str:
    """A minimal spots-data.ts with n_current spots on the current method and
    n_old on an older one."""
    blocks = []
    for i in range(n_current + n_old):
        b = BLOCK.replace('id: "la-ventana"', f'id: "spot-{i}"')
        if i < n_current:
            b = b.replace("    climatologyThresholdKts: 12,\n",
                          f"    climatologyThresholdKts: 12,\n    climatologyMethod: \"{rc.METHOD}\",\n")
        blocks.append(b)
    return "export const KITE_SPOTS: KiteSpot[] = [\n" + "\n".join(blocks) + "\n];\n"


class CiGuard(unittest.TestCase):
    def _run(self, text: str, argv=("x",)):
        import tempfile
        d = Path(tempfile.mkdtemp())
        ts = d / "spots-data.ts"
        ts.write_text(text)
        fetched: list = []

        def fake_fetch(lat, lon):
            fetched.append((lat, lon))
            raise rc.RateLimited()

        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true"}), \
                mock.patch.object(sys, "argv", list(argv)), \
                mock.patch.object(rc, "TS_PATH", ts), \
                mock.patch.object(rc, "DRY_OUT_PATH", d / "dry.ts"), \
                mock.patch.object(rc, "PROGRESS_PATH", d / "progress.json"), \
                mock.patch.object(rc, "REVIEW_PATH", d / "review.csv"), \
                mock.patch.object(rc, "fetch_climatology", side_effect=fake_fetch):
            code = rc.main()
        return code, fetched, ts.read_text()

    def test_refuses_a_migration_in_ci_and_fails_loudly(self):
        text = _catalog(n_current=0, n_old=20)
        code, fetched, after = self._run(text)
        self.assertEqual(code, 1)
        self.assertEqual(fetched, [])
        self.assertEqual(after, text)

    def test_samples_a_few_new_spots_in_ci(self):
        # 1 of 40 without the current method (2.5%) is a new spot, not a migration.
        code, fetched, _ = self._run(_catalog(n_current=39, n_old=1))
        self.assertEqual(code, 0)
        self.assertEqual(len(fetched), 1)

    def test_flag_allows_the_migration(self):
        code, fetched, _ = self._run(_catalog(n_current=0, n_old=20), argv=("x", "--allow-method-migration"))
        self.assertEqual(code, 0)
        self.assertEqual(len(fetched), 1)


class MethodTag(unittest.TestCase):
    def test_default_window(self):
        self.assertEqual(rc.METHOD, "ifs9-2017-2024-sea-v1")

    def test_shorter_window_gets_its_own_tag(self):
        with mock.patch.object(rc, "START_DATE", "2021-01-01"):
            self.assertEqual(rc.method_tag(), "ifs9-2021-2024-sea-v1")


if __name__ == "__main__":
    unittest.main()
