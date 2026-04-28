#!/usr/bin/env python3
"""
Enrich best-months climatology for every kite spot in Liste de Spots.xlsx.

For each spot:
  1. Fetch 3 years of hourly historical wind from Open-Meteo Archive API (ERA5)
  2. Compute mean daytime (8-18 local) wind speed per calendar month
  3. Derive bestMonths via rank-based rule: months where the monthly mean is
     >= 80% of the spot's peak month, with a floor of top 4 months always
     counted (so every spot stays searchable in its peak window)

Why rank-based, not %-above-15-kt: ERA5 is a coarse-grid reanalysis (~30 km)
that systematically smooths out coastal acceleration, sea-breeze venturi
effects, and spot-level micro-climates. La Ventana ("the window" between
mountains, 18-25 kt in winter reality) shows only 7-9 kt mean in ERA5.
Absolute thresholds therefore mis-rank spots, but *relative* monthly patterns
are preserved — Mui Ne still shows a clear Nov-Mar peak, Naxos still shows
the summer Meltemi. Comparing each month to its own spot's peak fixes the
calibration bias.

Output: data/kitespots/spot-climatology.json — committed reference data, idempotent.

Run (from kite-app/):
  python scripts/enrich_best_months.py             # resume from existing JSON
  python scripts/enrich_best_months.py --force     # refetch all spots
  python scripts/enrich_best_months.py --limit 5   # smoke-test with 5 spots
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import openpyxl
import urllib.request
import urllib.parse
import urllib.error


SCRIPT_DIR = Path(__file__).resolve().parent     # kite-app/scripts/
KITE_APP = SCRIPT_DIR.parent                     # kite-app/
XLSX_PATH = KITE_APP / "data" / "kitespots" / "Liste de Spots.xlsx"
CLIMATOLOGY_PATH = KITE_APP / "data" / "kitespots" / "spot-climatology.json"

# Date window: 3 calendar years. Open-Meteo Archive lags real-time by ~5 days,
# so anchoring to 2022-2024 gives a stable, fully-published 3-year sample.
START_DATE = "2022-01-01"
END_DATE = "2024-12-31"

# bestMonths derivation: a month counts as "best" when its mean daytime wind
# speed is >= PEAK_RATIO_THRESHOLD * (the spot's peak month). A floor ensures
# every spot stays searchable in at least its top BEST_MONTH_FLOOR months.
PEAK_RATIO_THRESHOLD = 0.80
BEST_MONTH_FLOOR = 4

# Be polite to the free API: ~3 req/s. 368 spots / 3 = ~2 minutes.
REQUEST_DELAY_SEC = 0.35
REQUEST_TIMEOUT_SEC = 30


def _clean_coord(raw: Any) -> float | None:
    """Strip invisible Unicode (LRM, RTM, BOM, newlines) and parse to float."""
    if raw is None:
        return None
    s = str(raw)
    for ch in ("‎", "‏", "﻿", "‪", "‬", "\n", "\r", "\t"):
        s = s.replace(ch, "")
    s = s.strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_xlsx_spots(xlsx_path: Path) -> list[dict[str, Any]]:
    """
    Walk the XLSX, returning one dict per real spot with sourceId, name, lat, lon.
    Most rows lack DB Spot ID (only ~54 of 368), so sourceId falls back to
    1-based row number — stable and unique within this file.
    """
    wb = openpyxl.load_workbook(str(xlsx_path), read_only=True, data_only=True)
    ws = wb["Feuil1"]

    spots: list[dict[str, Any]] = []
    for row_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
        # row[0] = section header (continent/country) — populated only on header rows
        # row[2] = DB Spot ID (sparse)
        # row[4] = Spot Windguru (name)
        # row[5] = Latitude (string, may have Unicode noise)
        # row[6] = Longitude
        name_raw = row[4]
        if not name_raw:
            continue
        name = str(name_raw).strip()
        # Skip the header row (first occurrence of literal "Spot Windguru") and
        # placeholder rows that contain just "None" or whitespace.
        if not name or name in ("Spot Windguru", "None") or name.lower() == "none":
            continue
        lat = _clean_coord(row[5])
        lon = _clean_coord(row[6])
        if lat is None or lon is None:
            print(f"  SKIP {name} (row {row_idx}): bad coords ({row[5]!r}, {row[6]!r})", file=sys.stderr)
            continue

        # Use rowIndex as the canonical unique key (DB Spot ID is sparse and
        # may collide across countries). Capture the original DB Spot ID
        # separately for round-tripping into the generated TS.
        explicit_id = row[2]
        db_spot_id: int | None = None
        if isinstance(explicit_id, (int, float)) and not isinstance(explicit_id, bool):
            db_spot_id = int(explicit_id)

        spots.append({
            "sourceId": row_idx,        # canonical, unique
            "dbSpotId": db_spot_id,     # optional, from XLSX col C
            "rowIndex": row_idx,
            "name": name,
            "lat": lat,
            "lon": lon,
        })
    wb.close()
    return spots


def fetch_climatology(lat: float, lon: float) -> dict[str, Any] | None:
    """
    Hit Open-Meteo Archive API for 3 years of hourly wind speed in knots.
    Returns {"kiteableHoursByMonth": [12 floats], "totalHoursByMonth": [...]}
    or None on failure.
    """
    params = {
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "start_date": START_DATE,
        "end_date": END_DATE,
        "hourly": "wind_speed_10m",
        "wind_speed_unit": "kn",
        "timezone": "auto",
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
    try:
        with urllib.request.urlopen(url, timeout=REQUEST_TIMEOUT_SEC) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
        print(f"    ERROR fetching ({lat}, {lon}): {e}", file=sys.stderr)
        return None

    times = payload.get("hourly", {}).get("time", [])
    speeds = payload.get("hourly", {}).get("wind_speed_10m", [])
    if not times or not speeds or len(times) != len(speeds):
        return None

    # Bucket daytime hours (8-18 local) by calendar month. Compute mean wind
    # speed per month — robust to ERA5's coastal-acceleration smoothing bias
    # (absolute thresholds would mis-rank, but month-to-month *relative*
    # patterns survive).
    sum_by_month = [0.0] * 12
    count_by_month = [0] * 12
    for t, s in zip(times, speeds):
        if s is None:
            continue
        # t = "2022-01-01T00:00" — month is chars 5-7, hour is chars 11-13
        hour = int(t[11:13])
        if hour < 8 or hour > 18:
            continue
        idx = int(t[5:7]) - 1
        sum_by_month[idx] += s
        count_by_month[idx] += 1

    mean_by_month = [
        round(sum_by_month[i] / count_by_month[i], 2) if count_by_month[i] else 0.0
        for i in range(12)
    ]
    return {
        "meanKtsByMonth": mean_by_month,
        "totalDaytimeHoursByMonth": count_by_month,
    }


def derive_best_months(mean_by_month: list[float]) -> list[int]:
    """
    Rank-based rule: months with mean wind >= PEAK_RATIO_THRESHOLD * peak month
    are "best", with a floor of BEST_MONTH_FLOOR top months always counted.
    Returns 1-indexed month numbers, sorted ascending.

    Rationale: every spot stays searchable in at least its top-N peak window;
    flat-windy spots (Cabarete) surface for many months; sharply-seasonal spots
    (Mui Ne) correctly tighten to their peak season. Comparing each month to
    the spot's own peak removes ERA5's absolute calibration bias.
    """
    peak = max(mean_by_month) if mean_by_month else 0.0
    if peak <= 0.0:
        return []
    threshold = peak * PEAK_RATIO_THRESHOLD
    threshold_indices = {i for i, m in enumerate(mean_by_month) if m >= threshold}
    # Top-N by mean, breaking ties on month index for determinism.
    indexed = sorted(enumerate(mean_by_month), key=lambda x: (-x[1], x[0]))
    floor_indices = {idx for idx, _ in indexed[:BEST_MONTH_FLOOR]}
    months = sorted(idx + 1 for idx in (threshold_indices | floor_indices))
    return months


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="Refetch even if already cached")
    parser.add_argument("--limit", type=int, default=None, help="Process only first N spots")
    parser.add_argument("--force-ids", type=str, default="", help="Comma-separated sourceIds to force-refetch")
    args = parser.parse_args()

    if not XLSX_PATH.exists():
        print(f"FATAL: XLSX not found at {XLSX_PATH}", file=sys.stderr)
        return 1

    # Load existing climatology so we can resume from interrupted runs.
    existing: dict[str, Any] = {}
    if CLIMATOLOGY_PATH.exists() and not args.force:
        existing = json.loads(CLIMATOLOGY_PATH.read_text())
        print(f"Resuming from {CLIMATOLOGY_PATH} ({len(existing)} spots already cached)")

    force_ids = set()
    if args.force_ids:
        force_ids = {int(s.strip()) for s in args.force_ids.split(",") if s.strip()}

    spots = parse_xlsx_spots(XLSX_PATH)
    print(f"Found {len(spots)} spots in XLSX")
    if args.limit:
        spots = spots[: args.limit]

    fetched = 0
    skipped = 0
    failed: list[dict[str, Any]] = []
    for i, spot in enumerate(spots, 1):
        key = str(spot["sourceId"])
        if key in existing and spot["sourceId"] not in force_ids and not args.force:
            skipped += 1
            continue

        print(f"[{i}/{len(spots)}] {spot['name']} ({spot['lat']}, {spot['lon']}) ...", flush=True)
        result = fetch_climatology(spot["lat"], spot["lon"])
        if result is None:
            failed.append(spot)
            time.sleep(REQUEST_DELAY_SEC)
            continue

        best_months = derive_best_months(result["meanKtsByMonth"])
        existing[key] = {
            "name": spot["name"],
            "dbSpotId": spot.get("dbSpotId"),
            "lat": spot["lat"],
            "lon": spot["lon"],
            "meanKtsByMonth": result["meanKtsByMonth"],
            "bestMonths": best_months,
            "yearsSampled": 3,
            "peakRatioThreshold": PEAK_RATIO_THRESHOLD,
            "bestMonthFloor": BEST_MONTH_FLOOR,
            "windowYears": [START_DATE[:4], END_DATE[:4]],
        }
        fetched += 1

        # Persist every 25 spots so a crash mid-run isn't catastrophic.
        if fetched % 25 == 0:
            CLIMATOLOGY_PATH.write_text(json.dumps(existing, indent=2, sort_keys=True) + "\n")
            print(f"  ... checkpoint: {fetched} fetched, {skipped} skipped, {len(failed)} failed")

        time.sleep(REQUEST_DELAY_SEC)

    CLIMATOLOGY_PATH.write_text(json.dumps(existing, indent=2, sort_keys=True) + "\n")
    print(f"\nDone. fetched={fetched} skipped={skipped} failed={len(failed)} total={len(existing)}")
    print(f"Wrote {CLIMATOLOGY_PATH}")

    if failed:
        print("\nFailed spots (re-run to retry):")
        for s in failed[:20]:
            print(f"  {s['sourceId']}\t{s['name']}\t({s['lat']}, {s['lon']})")
        if len(failed) > 20:
            print(f"  ... and {len(failed) - 20} more")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
