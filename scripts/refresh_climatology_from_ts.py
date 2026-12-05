#!/usr/bin/env python3
"""
Refresh climatology for every spot in src/lib/spots-data.ts using an 8-year
window (2017-01-01 → 2024-12-31) of ECMWF IFS (~9 km) hourly wind from the
Open-Meteo Archive API, pinned with `models=ecmwf_ifs` so every year comes
from the same model (best_match fell back to coarser data before 2017).

Sample point (METHOD = "ifs9-2017-2024-water-v1"):
  1. a reviewed override in data/kitespots/climatology-sample-points.json
     ({id: {lat, lon, reason}}), else
  2. the nearest Open-Meteo marine-model cell (open water) within
     MAX_SNAP_KM of the spot, else
  3. the spot's own coordinate (flagged "no-water-cell" in the review list).
The spot's own coordinate often lands in a land/coast cell where the model
damps the wind (La Ventana read 1.06 h/day in January; open water 3–6).
The chosen point is written as climatologyLat/Lon + climatologyMethod.

Review list: every run writes .tmp/climatology-review.csv (old vs new hours,
sample point, flags). --review-only writes ONLY that file.

CI guard: under GitHub Actions the script refuses to start a method
migration (spots measured with an older method) unless
--allow-method-migration is passed, so the daily job can't rewrite live
numbers piecemeal with mixed methods.

Writes TWO fields per spot per calendar month:
  - meanWindKtsByMonth: number[12]   — mean daytime (8-18 local) wind in knots
  - kiteableHoursByMonth: number[12] — avg hours/day where wind >= 12 kts
    (the product's riding threshold; was 15 kt until 2026-11)

Self-contained — does NOT depend on the XLSX or legacy climatology JSON.
Parses spots directly from the TS file (id + lat + lon), fetches archive wind,
and writes both fields back in-place.

Run (from kite-app/):
  python scripts/refresh_climatology_from_ts.py --limit 3       # smoke test
  python scripts/refresh_climatology_from_ts.py --dry           # write to .tmp
  python scripts/refresh_climatology_from_ts.py                 # full pass, in-place
  python scripts/refresh_climatology_from_ts.py --force         # start over (clears progress)
  python scripts/refresh_climatology_from_ts.py --years 5       # cheaper requests
  python scripts/refresh_climatology_from_ts.py --max-minutes 300  # stop cleanly (CI)

Runs daily on GitHub Actions (.github/workflows/climatology-refresh.yml).
Spots that already have measured hours + temperatures are skipped, so each
run continues where the last one stopped.

Safe to interrupt: results are written to spots-data.ts every 10 spots and
on exit (Ctrl+C included). When Open-Meteo's free-tier limit is reached the
run saves and stops; rerun later WITHOUT --force to continue where it left
off. Estimated spots and spots without temperatures are refreshed first.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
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

START_DATE = "2017-01-01"
END_DATE = "2024-12-31"
YEARS_SAMPLED = 8
ARCHIVE_MODEL = "ecmwf_ifs"
METHOD = "ifs9-2017-2024-water-v1"
MAX_SNAP_KM = 25.0
SAMPLE_POINTS_PATH = KITE_APP / "data" / "kitespots" / "climatology-sample-points.json"
REVIEW_PATH = KITE_APP / ".tmp" / "climatology-review.csv"
MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"

REQUEST_DELAY_SEC = 6.5          # Open-Meteo archive: ~600 calls/hour hard cap
REQUEST_TIMEOUT_SEC = 30
NETWORK_RETRY_DELAY_SEC = 20.0   # TLS handshake timeouts seen from GitHub runners: retry once
RATE_LIMIT_BACKOFF_SEC = 300.0   # On 429, wait 5 min before retrying (hourly bucket)
MAX_RETRIES = 4

KITEABLE_THRESHOLD_KTS = 12.0    # hours/day above this count toward kiteableHoursByMonth (matches live ride_kts default)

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


METHOD_RE = re.compile(r'climatologyMethod:\s*"([^"]*)"')
BEST_MONTHS_RE = re.compile(r"bestMonths:\s*\[([^\]]*)\]")


def _num_list(m: re.Match | None) -> list[float] | None:
    if not m:
        return None
    try:
        return [float(x) for x in m.group(1).split(",") if x.strip()]
    except ValueError:
        return None


def parse_spot(block: str) -> dict | None:
    id_m = ID_RE.search(block)
    lat_m = LAT_RE.search(block)
    lon_m = LON_RE.search(block)
    if not (id_m and lat_m and lon_m):
        return None
    has_new_fields = bool(KIT_HOURS_RE.search(block))
    method_m = METHOD_RE.search(block)
    current_method = bool(method_m and method_m.group(1) == METHOD)
    return {
        "id": id_m.group(1),
        "lat": float(lat_m.group(1)),
        "lon": float(lon_m.group(1)),
        "has_new_fields": has_new_fields,
        "old_hours": _num_list(KIT_HOURS_RE.search(block)),
        "best_months": [int(x) for x in (_num_list(BEST_MONTHS_RE.search(block)) or [])],
        # Measured with an older method (or none): needs re-sampling.
        "needs_migration": has_new_fields and not current_method,
        # Estimated hours or no temperature yet → refresh these first, so a
        # run cut short by the API limit still fixes the spots that matter.
        "priority": "climatologyEstimated: true" in block or "meanAirTempCByMonth" not in block,
        # Measured hours + temperatures already written: nothing left to fetch.
        # Lets a fresh checkout (CI, no .tmp progress file) resume by itself.
        "refreshed": (
            current_method
            and "meanAirTempCByMonth" in block
            and "climatologyEstimated: true" not in block
        ),
    }


class RateLimited(Exception):
    """Open-Meteo kept answering 429 after every backoff (hourly/daily cap)."""


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180
    a = (
        math.sin((lat2 - lat1) * r / 2) ** 2
        + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    )
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def load_sample_points(path: Path = SAMPLE_POINTS_PATH) -> dict[str, dict]:
    """Reviewed sample-point overrides: {id: {lat, lon, reason}}."""
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    points = data.get("points", {})
    for spot_id, p in points.items():
        if not isinstance(p.get("lat"), (int, float)) or not isinstance(p.get("lon"), (int, float)):
            raise ValueError(f"sample point {spot_id}: lat/lon must be numbers")
        if not str(p.get("reason", "")).strip():
            raise ValueError(f"sample point {spot_id}: a reason is required")
    return points


def marine_snap(lat: float, lon: float) -> tuple[float, float] | None:
    """
    Nearest Open-Meteo marine-model cell. The API answers with the nearest
    grid cell even over land, so the snap only counts when that cell has
    wave data (= water). Returns None when it doesn't, or on any error.
    """
    params = {
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "hourly": "wave_height",
        "start_date": "2024-01-01",
        "end_date": "2024-01-02",
    }
    url = MARINE_URL + "?" + urllib.parse.urlencode(params)
    for attempt in range(MAX_RETRIES):
        try:
            with urllib.request.urlopen(url, timeout=REQUEST_TIMEOUT_SEC) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < MAX_RETRIES - 1:
                time.sleep(RATE_LIMIT_BACKOFF_SEC * (attempt + 1))
                continue
            if e.code == 429:
                raise RateLimited() from e
            return None
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            return None
    else:
        return None
    waves = payload.get("hourly", {}).get("wave_height") or []
    if not any(v is not None for v in waves):
        return None
    return float(payload["latitude"]), float(payload["longitude"])


def resolve_sample_point(
    spot: dict,
    overrides: dict[str, dict],
    snap=marine_snap,
) -> dict:
    """Pick where to read the wind for a spot. Pure apart from `snap`."""
    lat, lon = spot["lat"], spot["lon"]
    o = overrides.get(spot["id"])
    if o:
        return {
            "lat": float(o["lat"]), "lon": float(o["lon"]), "source": "override",
            "km": round(haversine_km(lat, lon, o["lat"], o["lon"]), 1), "flags": [],
        }
    snapped = snap(lat, lon)
    if snapped is None:
        return {"lat": lat, "lon": lon, "source": "spot", "km": 0.0, "flags": ["no-water-cell"]}
    km = haversine_km(lat, lon, snapped[0], snapped[1])
    if km > MAX_SNAP_KM:
        return {
            "lat": lat, "lon": lon, "source": "spot", "km": 0.0,
            "flags": [f"water-cell-{km:.0f}km-away"],
        }
    return {"lat": snapped[0], "lon": snapped[1], "source": "marine-snap", "km": round(km, 1), "flags": []}


def review_flags(spot: dict, new_hours: list[float] | None, sample: dict) -> list[str]:
    flags = list(sample.get("flags", []))
    old = spot.get("old_hours")
    if new_hours and old and len(old) == 12:
        worst = max(abs(n - o) for n, o in zip(new_hours, old))
        if worst >= 2:
            flags.append(f"moved-{worst:.1f}h")
    if new_hours:
        low_best = [m for m in spot.get("best_months", []) if 1 <= m <= 12 and new_hours[m - 1] < 2]
        if low_best:
            flags.append("best-month-under-2h:" + "/".join(str(m) for m in low_best))
    return flags


def write_review(rows: list[dict], path: Path = REVIEW_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cols = [
        "id", "spot_lat", "spot_lon", "sample_lat", "sample_lon", "sample_source", "snap_km",
        "old_jan_h", "new_jan_h", "old_jul_h", "new_jul_h", "flags",
    ]
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in cols})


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
        "models": ARCHIVE_MODEL,
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
    payload = None
    network_retried = False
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
            if e.code == 429:
                raise RateLimited() from e
            print(f"    ERROR fetching ({lat}, {lon}): {e}", file=sys.stderr)
            return None
        except (urllib.error.URLError, TimeoutError) as e:
            if not network_retried:
                network_retried = True
                print(f"    network error ({e}); retrying in {NETWORK_RETRY_DELAY_SEC:.0f}s", file=sys.stderr)
                time.sleep(NETWORK_RETRY_DELAY_SEC)
                continue
            print(f"    ERROR fetching ({lat}, {lon}): {e}", file=sys.stderr)
            return None
        except json.JSONDecodeError as e:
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


THRESHOLD_MARKER_RE = re.compile(r"\n[ \t]*climatologyThresholdKts: \d+,")
SAMPLE_FIELDS_RE = re.compile(
    r"\n[ \t]*(?:climatologyLat|climatologyLon): -?\d+(?:\.\d+)?,|\n[ \t]*climatologyMethod: \"[^\"]*\","
)


def set_sample_point(block: str, sample: dict | None) -> str:
    """Write climatologyLat/Lon + climatologyMethod after the threshold marker."""
    if not sample:
        return block
    block = SAMPLE_FIELDS_RE.sub("", block)
    m = THRESHOLD_MARKER_RE.search(block)
    if not m:
        return block
    indent = m.group(0)[1:].split("climatologyThresholdKts")[0]
    insertion = (
        f"\n{indent}climatologyLat: {round(sample['lat'], 4)},"
        f"\n{indent}climatologyLon: {round(sample['lon'], 4)},"
        f"\n{indent}climatologyMethod: {json.dumps(METHOD)},"
    )
    return block[: m.end()] + insertion + block[m.end():]


def replace_or_insert_fields(block: str, mean_wind: list[float], kiteable_hours: list[float]) -> str:
    """Write measured fields and mark the block as counted at KITEABLE_THRESHOLD_KTS."""
    block = _replace_or_insert_fields(block, mean_wind, kiteable_hours)
    block = THRESHOLD_MARKER_RE.sub("", block)
    kit_match = KIT_HOURS_RE.search(block)
    if not kit_match:
        return block
    eol = block.find("\n", kit_match.end())
    if eol < 0:
        return block
    line_start = block.rfind("\n", 0, kit_match.start()) + 1
    indent = block[line_start:kit_match.start()]
    return block[:eol] + f"\n{indent}climatologyThresholdKts: {int(KITEABLE_THRESHOLD_KTS)}," + block[eol:]


def _replace_or_insert_fields(block: str, mean_wind: list[float], kiteable_hours: list[float]) -> str:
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


FLUSH_EVERY = 10  # write spots-data.ts + progress after this many fetched spots


def apply_updates(results: dict[str, dict], target: Path) -> None:
    """Write fetched results into spots-data.ts by spot id (offset-independent)."""
    source = target if target.exists() else TS_PATH
    content = source.read_text()
    lo, hi = slice_kite_spots(content)
    blocks = find_spot_blocks(content, lo, hi)
    new_content = content
    for start, end in sorted(blocks, key=lambda b: -b[0]):
        block = content[start:end]
        spot = parse_spot(block)
        if spot is None or spot["id"] not in results:
            continue
        r = results[spot["id"]]
        new_block = replace_or_insert_fields(block, r["mean_wind_kts"], r["kiteable_hours_per_day"])
        new_block = set_air_temp(new_block, r.get("mean_air_temp_c"))
        new_block = set_sample_point(new_block, r.get("sample"))
        new_content = new_content[:start] + new_block + new_content[end:]
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(new_content)


def main() -> int:
    global START_DATE, YEARS_SAMPLED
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
        help="Start over: clear the progress cache once, then refetch every spot",
    )
    parser.add_argument(
        "--ids",
        type=str,
        default=None,
        help="Comma-separated spot IDs to refresh (overrides progress cache for these)",
    )
    parser.add_argument(
        "--max-minutes",
        type=float,
        default=None,
        help="Stop cleanly (everything saved) after this many minutes, e.g. before a CI job limit.",
    )
    parser.add_argument(
        "--years",
        type=int,
        default=YEARS_SAMPLED,
        help="Years of history per request (default 8, ending 2024; ECMWF IFS starts 2017).",
    )
    parser.add_argument(
        "--review-only",
        action="store_true",
        help="Fetch and write .tmp/climatology-review.csv only; never touch spots-data.ts or progress.",
    )
    parser.add_argument(
        "--allow-method-migration",
        action="store_true",
        help="Allow re-sampling spots measured with an older method when running in CI.",
    )
    args = parser.parse_args()
    if args.years > YEARS_SAMPLED:
        print(f"FATAL: ECMWF IFS archive starts 2017; --years max is {YEARS_SAMPLED}", file=sys.stderr)
        return 1
    if args.years != YEARS_SAMPLED:
        YEARS_SAMPLED = max(1, args.years)
        START_DATE = f"{int(END_DATE[:4]) - YEARS_SAMPLED + 1}-01-01"

    id_filter: set[str] | None = None
    if args.ids:
        id_filter = {x.strip() for x in args.ids.split(",") if x.strip()}

    if not TS_PATH.exists():
        print(f"FATAL: spots-data.ts not found at {TS_PATH}", file=sys.stderr)
        return 1
    target = DRY_OUT_PATH if args.dry else TS_PATH

    content = (DRY_OUT_PATH if args.dry and DRY_OUT_PATH.exists() else TS_PATH).read_text()
    lo, hi = slice_kite_spots(content)
    parsed = [s for s in (parse_spot(content[a:b]) for a, b in find_spot_blocks(content, lo, hi)) if s]
    print(f"Found {len(parsed)} spot blocks in KITE_SPOTS")

    if id_filter is not None:
        parsed = [s for s in parsed if s["id"] in id_filter]
        missing = id_filter - {s["id"] for s in parsed}
        if missing:
            print(f"WARN: --ids not found in spots-data.ts: {sorted(missing)}", file=sys.stderr)
        print(f"--ids filter: {len(parsed)} spots selected")

    # CI guard: never start a method migration from the daily job. Mixing
    # old- and new-method spots on the live site would make the ranking
    # compare different measurements. Run the migration locally, as one PR.
    in_ci = os.environ.get("GITHUB_ACTIONS") == "true"
    migrating = [s for s in parsed if s["needs_migration"]]
    if in_ci and migrating and not args.allow_method_migration and not args.review_only:
        print(
            f"{len(migrating)} spots were measured with an older climatology method "
            f"(current: {METHOD}). Refusing to migrate from CI; nothing written. "
            "Run locally with --dry, review .tmp/climatology-review.csv, then ship one PR.",
            file=sys.stderr,
        )
        return 0

    try:
        sample_overrides = load_sample_points()
    except (ValueError, json.JSONDecodeError) as e:
        print(f"FATAL: {SAMPLE_POINTS_PATH.name}: {e}", file=sys.stderr)
        return 1
    review_rows: list[dict] = []

    # Estimated / temperature-less spots first (stable within each group).
    parsed.sort(key=lambda s: 0 if s["priority"] else 1)
    if args.limit:
        parsed = parsed[: args.limit]

    progress = {} if (args.force or args.review_only) else load_progress()
    # `completed` only ever lists spots whose data is already WRITTEN to
    # spots-data.ts, so resuming can safely skip them.
    completed = set(progress.get("completed", []))
    failed: list[str] = []
    pending: dict[str, dict] = {}
    fetched = 0
    skipped_resume = 0
    rate_limited = False
    timed_out = False
    total = len(parsed)
    deadline = time.monotonic() + args.max_minutes * 60 if args.max_minutes else None

    def flush() -> None:
        if review_rows:
            write_review(review_rows)
        if args.review_only:
            pending.clear()
            return
        if pending:
            apply_updates(pending, target)
            completed.update(pending)
            pending.clear()
        progress["completed"] = sorted(completed)
        progress["failed"] = sorted(set(failed))
        progress["last_run"] = {
            "fetched": fetched,
            "skipped_resume": skipped_resume,
            "failed": len(failed),
            "total": total,
            "years_sampled": YEARS_SAMPLED,
            "window": [START_DATE, END_DATE],
            "stopped_on_rate_limit": rate_limited,
            "stopped_on_time_limit": timed_out,
        }
        save_progress(progress)

    try:
        for i, spot in enumerate(parsed, 1):
            forced = bool(id_filter and spot["id"] in id_filter)
            if not forced and (spot["id"] in completed or (spot["refreshed"] and not args.force)):
                skipped_resume += 1
                continue
            if deadline is not None and time.monotonic() >= deadline:
                timed_out = True
                print(f"\nTime limit reached at {spot['id']} ({i}/{total}). Saved; rerun to resume.", file=sys.stderr)
                break
            try:
                sample = resolve_sample_point(spot, sample_overrides)
                result = fetch_climatology(sample["lat"], sample["lon"])
            except RateLimited:
                rate_limited = True
                print(
                    f"\nOpen-Meteo rate limit reached at {spot['id']} ({i}/{total}). "
                    "Saved everything fetched so far. Rerun later WITHOUT --force to resume.",
                    file=sys.stderr,
                )
                break
            if result is None:
                failed.append(spot["id"])
            else:
                result["sample"] = sample
                new_h = result["kiteable_hours_per_day"]
                old_h = spot.get("old_hours") or []
                review_rows.append({
                    "id": spot["id"],
                    "spot_lat": spot["lat"], "spot_lon": spot["lon"],
                    "sample_lat": round(sample["lat"], 4), "sample_lon": round(sample["lon"], 4),
                    "sample_source": sample["source"], "snap_km": sample["km"],
                    "old_jan_h": old_h[0] if len(old_h) == 12 else "",
                    "new_jan_h": new_h[0],
                    "old_jul_h": old_h[6] if len(old_h) == 12 else "",
                    "new_jul_h": new_h[6],
                    "flags": " ".join(review_flags(spot, new_h, sample)),
                })
                pending[spot["id"]] = result
                fetched += 1
                if fetched == 1 or fetched % 25 == 0:
                    print(
                        f"Processed {i}/{total} — {spot['id']} "
                        f"mean={result['mean_wind_kts'][0]}kts kit_hrs={result['kiteable_hours_per_day'][0]}h/day",
                        flush=True,
                    )
                if len(pending) >= FLUSH_EVERY:
                    flush()
            time.sleep(REQUEST_DELAY_SEC)
    except KeyboardInterrupt:
        print("\nInterrupted — saving what was fetched.", file=sys.stderr)
    finally:
        flush()

    remaining = sum(
        1 for s in parsed
        if s["id"] not in completed and not s["refreshed"]
    )
    if args.review_only:
        print(f"\nReview only: wrote {REVIEW_PATH} ({len(review_rows)} spots); spots-data.ts untouched.")
        return 0
    print(
        f"\nWrote {target}. fetched={fetched} skipped_resume={skipped_resume} "
        f"failed={len(failed)} total={total} remaining={remaining}"
    )
    if failed:
        print("Failed spots (rerun without --force to retry):")
        for fid in failed:
            print(f"  {fid}")
    # Failed spots are retried on the next run; only a crash is an error.
    return 0


if __name__ == "__main__":
    sys.exit(main())
