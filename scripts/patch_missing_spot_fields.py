#!/usr/bin/env python3
"""
Patch the 29 spots in spots-data.ts that are missing `closestCity` and
`bestMonths`. These were added to Notion without the corresponding fields
being filled in; this script injects sensible defaults derived from
kitesurfing domain knowledge per spot.

The values here SHOULD also be backfilled into Notion so future
regenerations from `npm run spots:from-notion` don't drop them. See the
companion Notion-update script for that.

Run from kite-app/:
  python3 scripts/patch_missing_spot_fields.py --dry   # preview to .tmp/
  python3 scripts/patch_missing_spot_fields.py         # write in-place
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
DRY_OUT_PATH = KITE_APP / ".tmp" / "spots-data.patched.ts"

# spot_id -> { closestCity, bestMonths }
# Values are from kitesurfing domain knowledge:
#   - closestCity: the town/city kitesurfers actually base themselves in
#   - bestMonths: months with reliable kiteable wind (1=Jan..12=Dec)
PATCHES: dict[str, dict] = {
    # ─── Europe / Black Sea (NH summer kite season) ──────────────────────
    "sozopol-bulgaria":      {"closestCity": "Sozopol",            "bestMonths": [5, 6, 7, 8, 9]},
    "hanko-finland":         {"closestCity": "Hanko",              "bestMonths": [6, 7, 8]},
    "kos-greece":            {"closestCity": "Kos Town",           "bestMonths": [5, 6, 7, 8, 9]},
    "lanzarote":             {"closestCity": "Costa Teguise",      "bestMonths": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]},
    "lefkada-vassiliki-greece": {"closestCity": "Vassiliki",       "bestMonths": [5, 6, 7, 8, 9]},
    "liepaja-latvia":        {"closestCity": "Liepāja",       "bestMonths": [5, 6, 7, 8, 9]},
    "palanga-lithuania":     {"closestCity": "Palanga",            "bestMonths": [5, 6, 7, 8, 9]},
    "parnu-estonia":         {"closestCity": "Pärnu",         "bestMonths": [5, 6, 7, 8]},
    "constanta-romania":     {"closestCity": "Constanța",     "bestMonths": [5, 6, 7, 8, 9]},
    "ulcinj-montenegro":     {"closestCity": "Ulcinj",             "bestMonths": [5, 6, 7, 8, 9]},

    # ─── Africa ──────────────────────────────────────────────────────────
    "cape-verde-boa-vista":  {"closestCity": "Sal Rei",            "bestMonths": [1, 2, 3, 4, 11, 12]},
    "cape-verde-sao-vicente":{"closestCity": "Mindelo",            "bestMonths": [1, 2, 3, 4, 11, 12]},
    "dakar-senegal":         {"closestCity": "Dakar",              "bestMonths": [12, 1, 2, 3, 4, 5]},
    "dakhla-morocco":        {"closestCity": "Dakhla",             "bestMonths": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]},
    "essaouira-morocco":     {"closestCity": "Essaouira",          "bestMonths": [4, 5, 6, 7, 8, 9]},
    "luderitz-namibia":      {"closestCity": "Lüderitz",      "bestMonths": [10, 11, 12, 1, 2, 3]},
    "reunion-island":        {"closestCity": "Saint-Pierre",       "bestMonths": [6, 7, 8, 9, 10]},

    # ─── Asia / Pacific ──────────────────────────────────────────────────
    "oahu-hawaii":           {"closestCity": "Kailua",             "bestMonths": [4, 5, 6, 7, 8, 9, 10]},
    "cebu-philippines":      {"closestCity": "Cebu City",          "bestMonths": [12, 1, 2, 3, 4]},
    "hokkaido-japan":        {"closestCity": "Sapporo",            "bestMonths": [6, 7, 8, 9]},
    "jeju-south-korea":      {"closestCity": "Jeju City",          "bestMonths": [5, 6, 7, 8, 9, 10]},
    "kyushu-fukuoka-japan":  {"closestCity": "Fukuoka",            "bestMonths": [5, 6, 7, 8, 9, 10]},
    "lombok-indonesia":      {"closestCity": "Kuta (Lombok)",      "bestMonths": [6, 7, 8, 9, 10]},
    "palawan-philippines":   {"closestCity": "El Nido",            "bestMonths": [12, 1, 2, 3, 4]},
    "siargao-philippines":   {"closestCity": "General Luna",       "bestMonths": [12, 1, 2, 3, 4]},
    "tokyo-kanagawa-japan":  {"closestCity": "Zushi",              "bestMonths": [4, 5, 6, 9, 10]},

    # ─── South Pacific (austral winter) ──────────────────────────────────
    "fiji-mamanuca":         {"closestCity": "Nadi",               "bestMonths": [5, 6, 7, 8, 9, 10]},
    "french-polynesia-tahiti": {"closestCity": "Papeete",          "bestMonths": [5, 6, 7, 8, 9, 10]},
    "new-caledonia-noumea":  {"closestCity": "Nouméa",        "bestMonths": [5, 6, 7, 8, 9, 10, 11]},
}


def find_spot_block(content: str, spot_id: str) -> tuple[int, int] | None:
    """Return (start, end) char offsets of the spot's `{ ... }` block."""
    # Match the opening `id: "spot-id"` then expand outward to the surrounding braces.
    id_match = re.search(rf'id:\s*"{re.escape(spot_id)}"', content)
    if not id_match:
        return None
    # Walk backwards to find the opening `{`
    start = content.rfind("{", 0, id_match.start())
    if start < 0:
        return None
    # Walk forward with brace counting to find the matching `}`
    depth = 0
    i = start
    while i < len(content):
        c = content[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return (start, i + 1)
        i += 1
    return None


def patch_spot_block(block: str, closest_city: str, best_months: list[int]) -> str:
    """Inject closestCity (if missing) and replace bestMonths value."""
    # bestMonths is required so the line always exists; replace its value
    months_str = "[" + ", ".join(str(m) for m in best_months) + "]"
    new_block, n = re.subn(
        r"bestMonths:\s*\[[^\]]*\]",
        f"bestMonths: {months_str}",
        block,
        count=1,
    )
    if n != 1:
        raise RuntimeError("could not find bestMonths line in block")

    # closestCity is optional — inject only if missing
    if "closestCity:" not in new_block:
        # Insert after `bestMonths: [...]` on its own line
        bm_line_end = re.search(r"bestMonths:\s*\[[^\]]*\],", new_block)
        if bm_line_end:
            # Detect indentation from this line
            line_start = new_block.rfind("\n", 0, bm_line_end.start()) + 1
            indent = ""
            for ch in new_block[line_start:]:
                if ch in " \t":
                    indent += ch
                else:
                    break
            insertion = f'\n{indent}closestCity: "{closest_city}",'
            new_block = (
                new_block[: bm_line_end.end()] + insertion + new_block[bm_line_end.end():]
            )
    return new_block


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="Write to .tmp/ instead of in-place")
    args = parser.parse_args()

    if not TS_PATH.exists():
        print(f"FATAL: spots-data.ts not found at {TS_PATH}", file=sys.stderr)
        return 1

    content = TS_PATH.read_text()
    patched_count = 0
    skipped: list[str] = []
    failures: list[str] = []

    # Apply patches in reverse offset order to preserve positions
    spot_offsets: list[tuple[int, int, str]] = []
    for spot_id in PATCHES:
        block_range = find_spot_block(content, spot_id)
        if not block_range:
            failures.append(f"{spot_id}: spot not found in spots-data.ts")
            continue
        spot_offsets.append((*block_range, spot_id))

    spot_offsets.sort(key=lambda x: -x[0])

    for start, end, spot_id in spot_offsets:
        original = content[start:end]
        patch = PATCHES[spot_id]
        try:
            patched = patch_spot_block(original, patch["closestCity"], patch["bestMonths"])
        except RuntimeError as e:
            failures.append(f"{spot_id}: {e}")
            continue
        if patched == original:
            skipped.append(spot_id)
            continue
        content = content[:start] + patched + content[end:]
        patched_count += 1

    if args.dry:
        DRY_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        DRY_OUT_PATH.write_text(content)
        print(f"DRY: wrote {DRY_OUT_PATH}")
    else:
        TS_PATH.write_text(content)
        print(f"Wrote {TS_PATH}")

    print(f"\nPatched: {patched_count} / {len(PATCHES)}")
    if skipped:
        print(f"Skipped (no change needed): {len(skipped)}")
        for s in skipped:
            print(f"  - {s}")
    if failures:
        print(f"\nFailures: {len(failures)}")
        for f in failures:
            print(f"  ✖ {f}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
