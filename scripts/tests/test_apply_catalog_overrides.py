"""Run: python3 -m unittest discover -s scripts/tests"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import apply_catalog_overrides as ac  # noqa: E402

TS = '''export const KITE_SPOTS: KiteSpot[] = [
  {
    id: "keep-me",
    name: "Keeper",
    lat: -23.1, // wrong: inland
    destinationId: "cpt",
  },
{
    id: "better",
    name: "Better {braces} in a string",
    lat: -33.1,
    catalogTier: "A",
  },
  {
    id: "ala\\u00e7ati-dup",
    name: "Dup",
    lat: 1,
  },
];
'''

MERGES = [
    {"keep": "keep-me", "drop": ["better"], "bodyFrom": "better"},
    {"keep": "better-nope", "drop": []},
]


class Merges(unittest.TestCase):
    def test_parser_finds_every_block_and_decodes_escaped_ids(self):
        self.assertEqual(set(ac.spot_blocks(TS)), {"keep-me", "better", "alaçati-dup"})

    def test_body_from_keeps_slug_and_destination(self):
        out, missing = ac.apply_merges(TS, MERGES)
        self.assertEqual(missing, ["better-nope"])
        blocks = ac.spot_blocks(out)
        self.assertEqual(set(blocks), {"keep-me", "alaçati-dup"})
        kept = out[slice(*blocks["keep-me"])]
        self.assertIn("lat: -33.1", kept)
        self.assertIn('destinationId: "cpt"', kept)
        self.assertIn('catalogTier: "A"', kept)

    def test_idempotent(self):
        once, _ = ac.apply_merges(TS, MERGES[:1])
        twice, _ = ac.apply_merges(once, MERGES[:1])
        self.assertEqual(once, twice)

    def test_escaped_id_can_be_dropped(self):
        out, _ = ac.apply_merges(TS, [{"keep": "keep-me", "drop": ["alaçati-dup"]}])
        self.assertNotIn("u00e7ati-dup", out)

    def test_destination_taken_from_dropped_when_keeper_has_none(self):
        out, _ = ac.apply_merges(TS, [{"keep": "better", "drop": ["keep-me"]}])
        self.assertIn('destinationId: "cpt"', out[slice(*ac.spot_blocks(out)["better"])])


class KeyedFiles(unittest.TestCase):
    TS_MAP = (
        "export const X = {\n"
        "  // comment for a\n"
        '  "keep-me": { v: 1 },\n'
        '  "better": { v: 2 },\n'
        "  // comment for c\n"
        '  "other": { v: 3 },\n'
        "};\n"
    )

    def test_adopt_takes_body_from_entry_with_its_comment_order_kept(self):
        out = ac.merge_keys(self.TS_MAP, MERGES[:1], adopt=True)
        self.assertIn('"keep-me": { v: 2 }', out)
        self.assertNotIn('"better"', out)
        self.assertIn("// comment for c", out)

    def test_no_adopt_only_drops(self):
        out = ac.merge_keys('{\n  "keep-me": 1,\n  "better": 2\n}\n', MERGES[:1], adopt=False)
        self.assertEqual(out, '{\n  "keep-me": 1\n}\n')

    def test_round_trip_without_merges_is_identity(self):
        self.assertEqual(ac.merge_keys(self.TS_MAP, [{"keep": "zz", "drop": []}]), self.TS_MAP)


TS2 = '''export const KITE_SPOTS: KiteSpot[] = [
  {
    id: "resort",
    locationSlug: "wrong-town",
    name: "Resort",
    lat: 18.6,
    lon: 120.7,
    nearestAirport: "MNL",
    transfer: {
      fromAirport: "MNL",
      notes: "a } brace in {a} string",
    },
    closestCity: "Wrong Town",
  },
  {
    id: "not-a-spot",
    name: "Lee shore",
    lat: 1,
  },
  {
    id: "target",
    name: "Target",
    lat: 2,
  },
];
'''


class BlockOverrides(unittest.TestCase):
    OV = {
        "coordinates": {"resort": {"lat": 18.63, "lon": 120.8, "source": "OSM"}},
        "fields": {"resort": {"closestCity": "Pagudpud", "nearestAirport": "LAO", "transfer": None, "locationSlug": "pagudpud"}},
        "removals": [{"id": "not-a-spot", "redirectTo": "target", "reason": "lee coast"}],
    }

    def test_fields_coordinates_and_removal(self):
        out, missing = ac.apply_overrides(TS2, self.OV)
        self.assertEqual(missing, [])
        blocks = ac.spot_blocks(out)
        self.assertEqual(set(blocks), {"resort", "target"})
        r = out[slice(*blocks["resort"])]
        for s in ("lat: 18.63,", "lon: 120.8,", 'closestCity: "Pagudpud",', 'nearestAirport: "LAO",', 'locationSlug: "pagudpud",'):
            self.assertIn(s, r)
        self.assertNotIn("transfer", r)
        self.assertNotIn("fromAirport", r)
        self.assertNotIn("brace", r)

    def test_idempotent(self):
        once, _ = ac.apply_overrides(TS2, self.OV)
        twice, _ = ac.apply_overrides(once, self.OV)
        self.assertEqual(once, twice)

    def test_missing_field_is_added_and_missing_id_reported(self):
        out, missing = ac.apply_overrides(TS2, {"fields": {"target": {"closestCity": "X"}, "ghost": {"closestCity": "Y"}}})
        self.assertEqual(missing, ["ghost"])
        self.assertIn('closestCity: "X"', out[slice(*ac.spot_blocks(out)["target"])])

    def test_transfer_object_replaces_and_adds_without_duplication(self):
        transfer = {"fromAirport": "BZE", "mode": "ferry", "approxDurationHours": 0.75}
        overrides = {"fields": {"resort": {"transfer": transfer}, "target": {"transfer": transfer}}}
        out, missing = ac.apply_overrides(TS2, overrides)

        self.assertEqual(missing, [])
        self.assertEqual(out.count(f"transfer: {json.dumps(transfer)},"), 2)
        self.assertNotIn("brace", out)
        self.assertEqual(ac.apply_overrides(out, overrides), (out, []))

    def test_coordinates_need_a_source(self):
        with self.assertRaises(ValueError):
            ac.apply_overrides(TS2, {"coordinates": {"resort": {"lat": 1, "lon": 2}}})

    def test_fields_cannot_set_identity_or_position(self):
        for f in ("id", "name", "lat", "lon"):
            with self.assertRaises(ValueError):
                ac.apply_overrides(TS2, {"fields": {"resort": {f: "x"}}})

    def test_removal_never_hands_data_to_its_redirect_target(self):
        ts = TS2.replace('name: "Lee shore",', 'name: "Lee shore",\n    destinationId: "dom",')
        out, _ = ac.apply_overrides(ts, {"removals": self.OV["removals"]})
        self.assertNotIn("destinationId", out)
        keyed = '{"not-a-spot": {"v": 1}, "other": {"v": 2}}'
        self.assertEqual(json.loads(ac.rename_keys(keyed, {"removals": self.OV["removals"]}, adopt=True)), {"other": {"v": 2}})


class RealCatalog(unittest.TestCase):
    def test_overrides_are_applied_to_the_repo_files(self):
        text = ac.SPOTS_TS.read_text(encoding="utf-8")
        out, missing = ac.apply_overrides(text)
        self.assertEqual(missing, [])
        self.assertEqual(out, text)


if __name__ == "__main__":
    unittest.main()
