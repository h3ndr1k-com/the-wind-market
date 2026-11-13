#!/usr/bin/env python3
"""
One-off repair: move ERA5 mean knots out of `kiteableHoursByMonth`.

Older runs of build_spots_data.py wrote `meanKtsByMonth` into
`kiteableHoursByMonth`. This script finds those spots in src/lib/spots-data.ts
and, per spot:
  - writes the knots array to `meanWindKtsByMonth` (if the spot has none yet)
  - replaces `kiteableHoursByMonth` with hours estimated from the knots
    (see climatology_hours_estimate.py)

A spot counts as "knots in the hours field" when its kiteableHoursByMonth
array exactly equals a `meanKtsByMonth` array in
data/kitespots/spot-climatology.json, or when it is in KNOWN_KTS_IDS (arrays
from an older climatology run that no longer match the JSON; every value
>= 8.9, which is impossible for hours >= 15 kt over a 10 h window when
the spot's mean wind is that calm, and they mirror sibling spots).

Idempotent: once migrated, the hours arrays no longer match the climatology
JSON, and KNOWN_KTS_IDS spots are re-estimated from meanWindKtsByMonth.

Run (from repo root):
  python3 scripts/migrate_kts_in_hours_field.py --dry   # report only
  python3 scripts/migrate_kts_in_hours_field.py         # rewrite in place

Real fix: run scripts/refresh_climatology_from_ts.py (needs Open-Meteo
archive access); it overwrites both fields with measured values.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from climatology_hours_estimate import estimate_kiteable_hours_by_month  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
TS_PATH = ROOT / "src" / "lib" / "spots-data.ts"
CLIM_PATH = ROOT / "data" / "kitespots" / "spot-climatology.json"
REPORT_PATH = ROOT / "data" / "kitespots" / "kts-hours-migration.json"

KNOWN_KTS_IDS = {"adicora", "ambergris-caye", "antigua", "antigua-jabberwock"}

HEADER = "export const KITE_SPOTS: KiteSpot[] = ["
ID_RE = re.compile(r'^    id: "([^"]+)",$', re.MULTILINE)
HOURS_RE = re.compile(r"^    kiteableHoursByMonth: (\[[^\]]*\]),$", re.MULTILINE)
MEAN_RE = re.compile(r"^    meanWindKtsByMonth: (\[[^\]]*\]),$", re.MULTILINE)


def array_key(arr: list[float]) -> tuple[float, ...]:
    return tuple(round(float(v), 4) for v in arr)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true", help="report only, no write")
    args = ap.parse_args()

    clim = json.loads(CLIM_PATH.read_text())
    clim_keys = {
        array_key(v["meanKtsByMonth"])
        for v in clim.values()
        if v.get("meanKtsByMonth")
    }

    content = TS_PATH.read_text()
    start = content.index(HEADER) + len(HEADER)
    end = re.compile(r"^\];", re.MULTILINE).search(content, start).start()
    body = content[start:end]

    # Split into spot blocks on the "{\n    id:" boundary.
    parts = re.split(r"(?=^\{\n    id: )", body, flags=re.MULTILINE)
    migrated: list[dict] = []
    out_parts: list[str] = []
    for part in parts:
        id_m = ID_RE.search(part)
        hours_m = HOURS_RE.search(part)
        if not id_m or not hours_m:
            out_parts.append(part)
            continue
        spot_id = id_m.group(1)
        hours = json.loads(hours_m.group(1))
        mean_m = MEAN_RE.search(part)
        mean = json.loads(mean_m.group(1)) if mean_m else None

        is_kts = array_key(hours) in clim_keys or spot_id in KNOWN_KTS_IDS
        if not is_kts:
            out_parts.append(part)
            continue

        kts = mean if mean is not None else hours
        est = estimate_kiteable_hours_by_month(kts)
        new_hours_line = f"    kiteableHoursByMonth: {json.dumps(est)},"
        replacement = new_hours_line
        if mean is None:
            replacement = f"    meanWindKtsByMonth: {json.dumps(hours)},\n" + new_hours_line
        new_part = part[: hours_m.start()] + replacement + part[hours_m.end():]
        if new_part != part:
            migrated.append({
                "id": spot_id,
                "meanWindKtsByMonth": kts,
                "oldKiteableHoursByMonth": hours,
                "estimatedKiteableHoursByMonth": est,
                "hadMeanWindKts": mean is not None,
            })
        out_parts.append(new_part)

    print(f"spots migrated: {len(migrated)}")
    if args.dry:
        for m in migrated[:10]:
            print(m["id"], m["oldKiteableHoursByMonth"][:3], "->", m["estimatedKiteableHoursByMonth"][:3])
        return 0

    TS_PATH.write_text(content[:start] + "".join(out_parts) + content[end:])
    if migrated:
        REPORT_PATH.write_text(json.dumps({
            "note": "kiteableHoursByMonth estimated from ERA5 mean kts "
                    "(scripts/climatology_hours_estimate.py). Replace with "
                    "scripts/refresh_climatology_from_ts.py when archive access exists.",
            "count": len(migrated),
            "spots": migrated,
        }, indent=2) + "\n")
        print(f"report: {REPORT_PATH.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
