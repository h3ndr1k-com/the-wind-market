#!/usr/bin/env python3
"""
Refresh climatology for every spot in src/lib/spots-data.ts using a 10-year
historical window (2015-01-01 → 2024-12-31) from Open-Meteo Archive API.

Writes TWO fields per spot per calendar month:
  - meanWindKtsByMonth: number[12]   — mean daytime (8-18 local) wind in knots
  - kiteableHoursByMonth: number[12] — avg hours/day where wind >= 15 kts

Self-contained — does NOT depend on the XLSX or legacy climatology JSON.
Parses spots directly from the TS file (id + lat + lon), fetches archive wind,
and writes both fields back in-place.

Run (from kite-app/):
  python scripts/refresh_climatology_from_ts.py --limit 3       # smoke test
  python scripts/refresh_climatology_from_ts.py --dry           # write to .tmp
  python scripts/refresh_climatology_from_ts.py                 # full pass, in-place
  python scripts/refresh_climatology_from_ts.py --force         # ignore progress cache
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
DRY_OUT_PATH = KITE_APP / ".tmp" / "spots-data.refreshed.ts"
PROGRESS_PATH = KITE_APP / ".tmp" / "climatology-refresh-progress.json"

START_DATE = "2015-01-01"
END_DATE = "2024-12-31"
YEARS_SAMPLED = 10

REQUEST_DELAY_SEC = 6.5          # Open-Meteo archive: ~600 calls/hour hard cap
REQUEST_TIMEOUT_SEC = 60
RATE_LIMIT_BACKOFF_SEC = 300.0   # On 429, wait 5 min before retrying (hourly bucket)
MAX_RETRIES = 4

KITEABLE_THRESHOLD_KTS = 15.0    # hours/day above this count toward kiteableHoursByMonth

KITE_SPOTS_HEADER = "export const KITE_SPOTS: KiteSpot[] = ["
KITE_SPOTS_FOOTER_PATTERN = re.compile(r"^\];", re.MULTILINE)


def slice_kite_spots(content: str) -> tuple[int, int]:
    """Return (start, end) char offsets bounding the KITE_SPOTS array body."""
    header_idx = content.find(KITE_SPOTS_HEADER)
    if header_idx < 0:
        raise RuntimeError("Could not locate KITE_SPOTS header in spots-data.ts")
    body_start = header_idx + len(KITE_SPOTS_HEADER)
    m = KITE_SPOTS_FOOTER_PATTERN.search(content, body_start)
    if not m:
        raise RuntimeError("Could not locate KITE_SPOTS closing `];`")
    return body_start, m.start()


def find_spot_blocks(content: str, lo: int, hi: int) -> list[tuple[int, int]]:
    """Return list of (start, end) offsets for each `{ ... },` spot block in the slice."""
    blocks: list[tuple[int, int]] = []
    depth = 0
    i = lo
    block_start = -1
    while i < hi:
        ch = content[i]
        if ch == "{":
            if depth == 0:
                block_start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and block_start >= 0:
                end = i + 1
                j = end
                while j < hi and content[j] in " \t":
                    j += 1
                if j < hi and content[j] == ",":
                    j += 1
                blocks.append((block_start, j))
                block_start = -1
                i = j
                continue
        i += 1
    return blocks


ID_RE = re.compile(r'id:\s*"([^"]+)"')
LAT_RE = re.compile(r"lat:\s*(-?\d+(?:\.\d+)?)")
LON_RE = re.compile(r"lon:\s*(-?\d+(?:\.\d+)?)")

MEAN_WIND_RE = re.compile(r"meanWindKtsByMonth:\s*\[([^\]]*)\]")
KIT_HOURS_RE = re.compile(r"kiteableHoursByMonth:\s*\[([^\]]*)\]")


def parse_spot(block: str) -> dict | None:
    id_m = ID_RE.search(block)
    lat_m = LAT_RE.search(block)
    lon_m = LON_RE.search(block)
    if not (id_m and lat_m and lon_m):
        return None
    has_new_fields = bool(KIT_HOURS_RE.search(block))
    return {
        "id": id_m.group(1),
        "lat": float(lat_m.group(1)),
        "lon": float(lon_m.group(1)),
        "has_new_fields": has_new_fields,
    }


def fetch_climatology(lat: float, lon: float) -> dict | None:
    """
    Returns dict with:
      'mean_wind_kts': list[float]  — 12 monthly mean daytime wind speeds in knots
      'kiteable_hours_per_day': list[float]  — 12 monthly avg hours/day >= KITEABLE_THRESHOLD_KTS
    Or None on failure.
    """
    params = {
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "start_date": START_DATE,
        "end_date": END_DATE,
        "hourly": "wind_speed_10m,temperature_2m",
        "wind_speed_unit": "kn",
        "timezone": "auto",
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
    payload = None
    for attempt in range(MAX_RETRIES):
        try:
            with urllib.request.urlopen(url, timeout=REQUEST_TIMEOUT_SEC) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < MAX_RETRIES - 1:
                backoff = RATE_LIMIT_BACKOFF_SEC * (attempt + 1)
                print(f"    429 — sleeping {backoff:.0f}s (attempt {attempt + 1}/{MAX_RETRIES})", file=sys.stderr)
                time.sleep(backoff)
                continue
            print(f"    ERROR fetching ({lat}, {lon}): {e}", file=sys.stderr)
            return None
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            print(f"    ERROR fetching ({lat}, {lon}): {e}", file=sys.stderr)
            return None
    if payload is None:
        return None

    times = payload.get("hourly", {}).get("time", [])
    speeds = payload.get("hourly", {}).get("wind_speed_10m", [])
    # Same request, no extra API call: daytime air temperature for the
    # warm-first ranking on /deals (COLD_TRIP_C in src/lib/scoring.ts).
    temps = payload.get("hourly", {}).get("temperature_2m", []) or [None] * len(times)
    if not times or not speeds or len(times) != len(speeds):
        return None

    # Per-month accumulators
    sum_by_month = [0.0] * 12
    count_by_month = [0] * 12          # daytime-hour count (for mean)
    kiteable_hours_by_month = [0] * 12  # count of hours >= threshold
    # Days with at least one daytime hour, per month (for hours/day denominator)
    days_by_month: list[set[str]] = [set() for _ in range(12)]
    temp_sum_by_month = [0.0] * 12
    temp_count_by_month = [0] * 12

    for t, s, temp in zip(times, speeds, temps):
        if s is None:
            continue
        # 9-18 local-time window (10 hours = 9am-6pm). Open-Meteo returns
        # times in the spot's local timezone because the request sets
        # `timezone=auto`. Pre-9am and post-6pm hours are when kiters aren't
        # on the water even if wind is good, so excluding them prevents
        # overnight trade winds from inflating "kiteable hours per day".
        # Theoretical max per day is therefore 10.
        hour = int(t[11:13])
        if hour < 9 or hour > 18:
            continue
        idx = int(t[5:7]) - 1
        day_str = t[:10]  # "YYYY-MM-DD"
        sum_by_month[idx] += s
        count_by_month[idx] += 1
        if temp is not None:
            temp_sum_by_month[idx] += temp
            temp_count_by_month[idx] += 1
        days_by_month[idx].add(day_str)
        if s >= KITEABLE_THRESHOLD_KTS:
            kiteable_hours_by_month[idx] += 1

    mean_wind_kts = [
        round(sum_by_month[i] / count_by_month[i], 2) if count_by_month[i] else 0.0
        for i in range(12)
    ]
    kiteable_hours_per_day = [
        round(kiteable_hours_by_month[i] / len(days_by_month[i]), 2) if days_by_month[i] else 0.0
        for i in range(12)
    ]

    mean_air_temp_c = [
        round(temp_sum_by_month[i] / temp_count_by_month[i], 1) if temp_count_by_month[i] else None
        for i in range(12)
    ]

    return {
        "mean_wind_kts": mean_wind_kts,
        "kiteable_hours_per_day": kiteable_hours_per_day,
        "mean_air_temp_c": mean_air_temp_c if all(v is not None for v in mean_air_temp_c) else None,
    }


def fmt_array(values: list[float]) -> str:
    return "[" + ", ".join(str(v) for v in values) + "]"


AIR_TEMP_RE = re.compile(r"\n[ \t]*meanAirTempCByMonth:\s*\[[^\]]*\],")


def set_air_temp(block: str, temps: list[float] | None) -> str:
    """Write meanAirTempCByMonth on the line after kiteableHoursByMonth."""
    if not temps:
        return block
    block = AIR_TEMP_RE.sub("", block)
    m = KIT_HOURS_RE.search(block)
    if not m:
        return block
    line_start = block.rfind("\n", 0, m.start()) + 1
    indent = block[line_start:m.start()]
    eol = block.find("\n", m.end())
    if eol < 0:
        return block
    return block[:eol] + f"\n{indent}meanAirTempCByMonth: {fmt_array(temps)}," + block[eol:]


def replace_or_insert_fields(block: str, mean_wind: list[float], kiteable_hours: list[float]) -> str:
    """
    Replace/insert both fields. Three cases:
      1. kiteableHoursByMonth already present (+ optional meanWindKtsByMonth) → update values
      2. Only meanWindKtsByMonth present → update it, insert kiteableHoursByMonth after
      3. Neither present → insert both before closing brace
    """
    mean_str = f"meanWindKtsByMonth: {fmt_array(mean_wind)}"
    kit_str = f"kiteableHoursByMonth: {fmt_array(kiteable_hours)}"

    # Measured hours replace the estimate written by
    # scripts/fix_legacy_knots_climatology.mjs — drop its marker.
    block = re.sub(r"\n[ \t]*climatologyEstimated: true,", "", block)

    has_mean = bool(MEAN_WIND_RE.search(block))
    has_kit = bool(KIT_HOURS_RE.search(block))

    if has_kit:
        # Field already exists — update its value (and mean if present).
        # If mean is missing, insert it on the line above kiteableHours.
        block = KIT_HOURS_RE.sub(kit_str, block, count=1)
        if has_mean:
            block = MEAN_WIND_RE.sub(mean_str, block, count=1)
        else:
            kit_match = KIT_HOURS_RE.search(block)
            if kit_match:
                line_start = block.rfind("\n", 0, kit_match.start()) + 1
                indent = ""
                for ch in block[line_start:]:
                    if ch in " \t":
                        indent += ch
                    else:
                        break
                block = block[:line_start] + f"{indent}{mean_str},\n" + block[line_start:]
        return block

    if has_mean:
        # Only mean wind present — update it, then insert kiteableHoursByMonth on next line
        block = MEAN_WIND_RE.sub(mean_str, block, count=1)
        mean_match = MEAN_WIND_RE.search(block)
        if mean_match:
            newline_pos = block.find("\n", mean_match.end())
            if newline_pos < 0:
                newline_pos = len(block)
            line_start = block.rfind("\n", 0, mean_match.start()) + 1
            indent = ""
            for ch in block[line_start:]:
                if ch in " \t":
                    indent += ch
                else:
                    break
            block = block[:newline_pos] + f"\n{indent}{kit_str}," + block[newline_pos:]
        return block

    # Neither field present — insert both before closing brace
    close_idx = block.rfind("}")
    if close_idx < 0:
        return block
    line_start = block.rfind("\n", 0, close_idx) + 1
    close_indent = block[line_start:close_idx]
    inner_indent = close_indent + "  "
    insertion = (
        f"{inner_indent}{mean_str},\n"
        f"{inner_indent}{kit_str},\n"
    )
    return block[:line_start] + insertion + block[line_start:]


def load_progress() -> dict:
    if PROGRESS_PATH.exists():
        try:
            return json.loads(PROGRESS_PATH.read_text())
        except json.JSONDecodeError:
            return {}
    return {}


def save_progress(progress: dict) -> None:
    PROGRESS_PATH.parent.mkdir(parents=True, exist_ok=True)
    PROGRESS_PATH.write_text(json.dumps(progress, indent=2, sort_keys=True) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=None, help="Process only first N spots")
    parser.add_argument(
        "--dry",
        action="store_true",
        help="Write to .tmp/spots-data.refreshed.ts instead of overwriting in-place",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Refetch even spots already marked completed in progress cache",
    )
    parser.add_argument(
        "--ids",
        type=str,
        default=None,
        help="Comma-separated spot IDs to refresh (overrides progress cache for these)",
    )
    args = parser.parse_args()

    id_filter: set[str] | None = None
    if args.ids:
        id_filter = {x.strip() for x in args.ids.split(",") if x.strip()}

    if not TS_PATH.exists():
        print(f"FATAL: spots-data.ts not found at {TS_PATH}", file=sys.stderr)
        return 1

    content = TS_PATH.read_text()
    lo, hi = slice_kite_spots(content)
    blocks = find_spot_blocks(content, lo, hi)
    print(f"Found {len(blocks)} spot blocks in KITE_SPOTS")

    parsed = []
    for start, end in blocks:
        block = content[start:end]
        spot = parse_spot(block)
        if spot is None:
            print(f"  SKIP unparsable block at offset {start}", file=sys.stderr)
            continue
        spot["start"] = start
        spot["end"] = end
        parsed.append(spot)

    if id_filter is not None:
        parsed = [s for s in parsed if s["id"] in id_filter]
        missing = id_filter - {s["id"] for s in parsed}
        if missing:
            print(f"WARN: --ids not found in spots-data.ts: {sorted(missing)}", file=sys.stderr)
        print(f"--ids filter: {len(parsed)} spots selected")

    if args.limit:
        parsed = parsed[: args.limit]

    progress = load_progress()
    completed = set(progress.get("completed", [])) if not args.force else set()

    updates: dict[tuple[int, int], str] = {}
    fetched = 0
    failed: list[str] = []
    skipped_resume = 0
    total = len(parsed)
    all_kiteable: list[float] = []

    for i, spot in enumerate(parsed, 1):
        if id_filter is not None and spot["id"] in id_filter:
            pass  # --ids overrides resume cache
        elif spot["id"] in completed and spot["has_new_fields"]:
            # Skip only if the progress cache says done AND the field is actually
            # present in the live file. If the field is missing (e.g. file was
            # regenerated from Notion after the scrape), re-fetch anyway.
            skipped_resume += 1
            continue
        result = fetch_climatology(spot["lat"], spot["lon"])
        if result is None:
            failed.append(spot["id"])
            time.sleep(REQUEST_DELAY_SEC)
            continue

        all_kiteable.extend(result["kiteable_hours_per_day"])

        block = content[spot["start"]:spot["end"]]
        new_block = replace_or_insert_fields(block, result["mean_wind_kts"], result["kiteable_hours_per_day"])
        new_block = set_air_temp(new_block, result.get("mean_air_temp_c"))
        updates[(spot["start"], spot["end"])] = new_block
        completed.add(spot["id"])
        fetched += 1

        if i == 1 or fetched % 25 == 0:
            print(
                f"Processed {i}/{total} — {spot['id']} "
                f"mean={result['mean_wind_kts'][0]}kts kit_hrs={result['kiteable_hours_per_day'][0]}h/day",
                flush=True,
            )
            progress["completed"] = sorted(completed)
            progress["failed"] = sorted(set(failed))
            save_progress(progress)

        time.sleep(REQUEST_DELAY_SEC)

    if not updates:
        print("No updates to write.")
        progress["completed"] = sorted(completed)
        progress["failed"] = sorted(set(failed))
        save_progress(progress)
        if failed:
            print(f"Failed: {len(failed)}")
            for fid in failed:
                print(f"  {fid}")
        return 1 if failed else 0

    # Apply updates in reverse order to preserve offsets.
    new_content = content
    for (start, end), new_block in sorted(updates.items(), key=lambda kv: -kv[0][0]):
        new_content = new_content[:start] + new_block + new_content[end:]

    if args.dry:
        DRY_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        DRY_OUT_PATH.write_text(new_content)
        print(f"\nDRY: wrote {DRY_OUT_PATH}")
    else:
        TS_PATH.write_text(new_content)
        print(f"\nWrote {TS_PATH}")

    if all_kiteable:
        print(f"kiteableHoursByMonth range: {min(all_kiteable):.2f} – {max(all_kiteable):.2f} h/day")

    progress["completed"] = sorted(completed)
    progress["failed"] = sorted(set(failed))
    progress["last_run"] = {
        "fetched": fetched,
        "skipped_resume": skipped_resume,
        "failed": len(failed),
        "total": total,
        "years_sampled": YEARS_SAMPLED,
        "window": [START_DATE, END_DATE],
    }
    save_progress(progress)

    print(f"\nDone. fetched={fetched} skipped_resume={skipped_resume} failed={len(failed)} total={total}")
    if failed:
        print("Failed spots:")
        for fid in failed:
            print(f"  {fid}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
