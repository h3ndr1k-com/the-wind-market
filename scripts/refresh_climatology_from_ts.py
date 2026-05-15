#!/usr/bin/env python3
"""
Refresh climatology for every spot in src/lib/spots-data.ts using a 10-year
historical window (2015-01-01 → 2024-12-31) from Open-Meteo Archive API.

Writes TWO fields per spot per calendar month:
  - meanWindKtsByMonth: number[12]         — mean daytime (8-18 local) wind in knots
  - kiteableHoursPerDayByMonth: number[12] — avg hours/day where wind >= 15 kts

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

KITEABLE_THRESHOLD_KTS = 15.0    # hours/day above this count toward kiteableHoursPerDayByMonth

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

# Matches the old field name (to detect and replace)
OLD_KIT_RE = re.compile(r"kiteableHoursByMonth:\s*\[([^\]]*)\]")
# Matches the new mean wind field
MEAN_WIND_RE = re.compile(r"meanWindKtsByMonth:\s*\[([^\]]*)\]")
# Matches the new kiteable hours field
KIT_HOURS_RE = re.compile(r"kiteableHoursPerDayByMonth:\s*\[([^\]]*)\]")


def parse_spot(block: str) -> dict | None:
    id_m = ID_RE.search(block)
    lat_m = LAT_RE.search(block)
    lon_m = LON_RE.search(block)
    if not (id_m and lat_m and lon_m):
        return None
    has_new_fields = bool(MEAN_WIND_RE.search(block)) and bool(KIT_HOURS_RE.search(block))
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
        "hourly": "wind_speed_10m",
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
    if not times or not speeds or len(times) != len(speeds):
        return None

    # Per-month accumulators
    sum_by_month = [0.0] * 12
    count_by_month = [0] * 12          # daytime-hour count (for mean)
    kiteable_hours_by_month = [0] * 12  # count of hours >= threshold
    # Days with at least one daytime hour, per month (for hours/day denominator)
    days_by_month: list[set[str]] = [set() for _ in range(12)]

    for t, s in zip(times, speeds):
        if s is None:
            continue
        hour = int(t[11:13])
        if hour < 8 or hour > 18:
            continue
        idx = int(t[5:7]) - 1
        day_str = t[:10]  # "YYYY-MM-DD"
        sum_by_month[idx] += s
        count_by_month[idx] += 1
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

    return {
        "mean_wind_kts": mean_wind_kts,
        "kiteable_hours_per_day": kiteable_hours_per_day,
    }


def fmt_array(values: list[float]) -> str:
    return "[" + ", ".join(str(v) for v in values) + "]"


def replace_or_insert_fields(block: str, mean_wind: list[float], kiteable_hours: list[float]) -> str:
    """
    Replace/insert both new fields. Handles three cases:
      1. Both old kiteableHoursByMonth AND new fields present → replace old with meanWindKtsByMonth, update kiteableHoursPerDayByMonth
      2. Only old field present → replace it with meanWindKtsByMonth, insert kiteableHoursPerDayByMonth after
      3. Neither present → insert both before closing brace
    """
    mean_str = f"meanWindKtsByMonth: {fmt_array(mean_wind)}"
    kit_str = f"kiteableHoursPerDayByMonth: {fmt_array(kiteable_hours)}"

    has_old = bool(OLD_KIT_RE.search(block))
    has_mean = bool(MEAN_WIND_RE.search(block))
    has_kit = bool(KIT_HOURS_RE.search(block))

    if has_mean and has_kit:
        # Both new fields already exist — just update their values
        block = MEAN_WIND_RE.sub(mean_str, block, count=1)
        block = KIT_HOURS_RE.sub(kit_str, block, count=1)
        return block

    if has_old:
        # Replace old field with meanWindKtsByMonth
        block = OLD_KIT_RE.sub(mean_str + ",", block, count=1)
        if has_kit:
            block = KIT_HOURS_RE.sub(kit_str, block, count=1)
        else:
            # Insert kiteableHoursPerDayByMonth right after meanWindKtsByMonth
            # Find the new field we just inserted and add after its line
            mean_match = MEAN_WIND_RE.search(block)
            if mean_match:
                insert_pos = mean_match.end()
                # Find end of this line
                newline_pos = block.find("\n", insert_pos)
                if newline_pos < 0:
                    newline_pos = len(block)
                # Determine indentation from the meanWindKtsByMonth line
                line_start = block.rfind("\n", 0, mean_match.start()) + 1
                indent = ""
                for ch in block[line_start:]:
                    if ch in " \t":
                        indent += ch
                    else:
                        break
                insertion = f"\n{indent}{kit_str},"
                block = block[:newline_pos] + insertion + block[newline_pos:]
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
    args = parser.parse_args()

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
        if spot["id"] in completed:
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
        print(f"kiteableHoursPerDayByMonth range: {min(all_kiteable):.2f} – {max(all_kiteable):.2f} h/day")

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
