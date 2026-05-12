#!/usr/bin/env python3
"""Diff Notion CSV export against spots-data.ts. Read-only — no file edits."""

import csv
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path("/Users/h3ndr1k/1_Projects/Kite-App/kite-app")
CSV_PATH = ROOT / ".planning" / "🪁 Kite App — Spots Master List a81c35a816114300abf8446e07d0b73a_all.csv"
TS_PATH = ROOT / "src" / "lib" / "spots-data.ts"

COORD_TOLERANCE = 0.05  # ~5km — anything bigger is a real disagreement


def parse_csv(path: Path) -> dict:
    rows = {}
    with path.open("r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for r in reader:
            sid = (r.get("Spot ID") or "").strip()
            if not sid:
                continue
            rows[sid] = {
                "name": (r.get("Name") or "").strip(),
                "country": (r.get("Country") or "").strip(),
                "city": (r.get("Closest City") or "").strip(),
                "continent": (r.get("Continent") or "").strip(),
                "lat": float(r["Lat"]) if r.get("Lat") else None,
                "lon": float(r["Lon"]) if r.get("Lon") else None,
                "airport_raw": (r.get("Nearest Airport") or "").strip(),
                "skill": [s.strip() for s in (r.get("Skill Level") or "").split(",") if s.strip()],
                "water": [s.strip() for s in (r.get("Water Type") or "").split(",") if s.strip()],
                "wind_dir": [s.strip() for s in (r.get("Best Wind Direction") or "").split(",") if s.strip()],
                "status": (r.get("Status") or "").strip(),
                "image": (r.get("Image") or "").strip(),
                "hotel_count": (r.get("Hotel Count") or "").strip(),
            }
    return rows


def parse_ts(path: Path) -> dict:
    """Light TS object extraction — finds id/name/lat/lon/country/airport/continent per entry."""
    text = path.read_text(encoding="utf-8")
    spots = {}

    # Each entry begins with `id: "..."`. We grab the block between this and the next `id:` or end.
    pattern = re.compile(r'\bid:\s*"([^"]+)"')
    matches = list(pattern.finditer(text))

    for i, m in enumerate(matches):
        sid = m.group(1)
        start = m.start()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        block = text[start:end]

        def grab(field, default=None):
            mt = re.search(rf'\b{field}:\s*"([^"]*)"', block)
            return mt.group(1) if mt else default

        def grab_num(field):
            mt = re.search(rf'\b{field}:\s*(-?\d+(?:\.\d+)?)', block)
            return float(mt.group(1)) if mt else None

        spots[sid] = {
            "name": grab("name", ""),
            "country": grab("country", ""),
            "continent": grab("continent", ""),
            "lat": grab_num("lat"),
            "lon": grab_num("lon"),
            "airport": grab("nearestAirport", ""),
        }

    return spots


def main():
    csv_rows = parse_csv(CSV_PATH)
    ts_rows = parse_ts(TS_PATH)

    csv_ids = set(csv_rows.keys())
    ts_ids = set(ts_rows.keys())

    only_csv = sorted(csv_ids - ts_ids)
    only_ts = sorted(ts_ids - csv_ids)
    common = sorted(csv_ids & ts_ids)

    print(f"=== COUNTS ===")
    print(f"CSV (Notion):    {len(csv_ids)}")
    print(f"spots-data.ts:   {len(ts_ids)}")
    print(f"Shared IDs:      {len(common)}")
    print(f"Only in CSV:     {len(only_csv)}")
    print(f"Only in TS:      {len(only_ts)}")

    print(f"\n=== STATUS BREAKDOWN (CSV) ===")
    status_counts = Counter(csv_rows[sid]["status"] for sid in csv_ids)
    for status, n in status_counts.most_common():
        print(f"  {status or '(blank)':<22} {n}")

    if only_csv:
        print(f"\n=== ONLY IN CSV ({len(only_csv)}) — would be ADDED ===")
        for sid in only_csv[:30]:
            r = csv_rows[sid]
            print(f"  + {sid:<35} {r['name']:<30} {r['country']:<20} status={r['status']}")
        if len(only_csv) > 30:
            print(f"  ... and {len(only_csv) - 30} more")

    if only_ts:
        print(f"\n=== ONLY IN TS ({len(only_ts)}) — would be REMOVED if we fully sync ===")
        for sid in only_ts[:30]:
            r = ts_rows[sid]
            print(f"  - {sid:<35} {r['name']:<30} {r['country']}")
        if len(only_ts) > 30:
            print(f"  ... and {len(only_ts) - 30} more")

    # Coordinate diffs on shared IDs
    coord_diffs = []
    country_diffs = []
    name_diffs = []
    for sid in common:
        c = csv_rows[sid]
        t = ts_rows[sid]
        if c["lat"] is not None and t["lat"] is not None:
            dlat = abs(c["lat"] - t["lat"])
            dlon = abs(c["lon"] - t["lon"]) if c["lon"] is not None and t["lon"] is not None else 0
            if dlat > COORD_TOLERANCE or dlon > COORD_TOLERANCE:
                coord_diffs.append((sid, t["lat"], t["lon"], c["lat"], c["lon"]))
        if c["country"] and t["country"] and c["country"].lower() != t["country"].lower():
            country_diffs.append((sid, t["country"], c["country"]))
        if c["name"] and t["name"] and c["name"].lower() != t["name"].lower():
            name_diffs.append((sid, t["name"], c["name"]))

    print(f"\n=== COORD MISMATCHES (>{COORD_TOLERANCE}° = ~5km): {len(coord_diffs)} ===")
    for sid, tlat, tlon, clat, clon in coord_diffs[:20]:
        print(f"  {sid:<35} TS=({tlat},{tlon})  CSV=({clat},{clon})")
    if len(coord_diffs) > 20:
        print(f"  ... and {len(coord_diffs) - 20} more")

    print(f"\n=== COUNTRY MISMATCHES: {len(country_diffs)} ===")
    for sid, tc, cc in country_diffs[:20]:
        print(f"  {sid:<35} TS={tc!r}  CSV={cc!r}")
    if len(country_diffs) > 20:
        print(f"  ... and {len(country_diffs) - 20} more")

    print(f"\n=== NAME MISMATCHES: {len(name_diffs)} ===")
    for sid, tn, cn in name_diffs[:20]:
        print(f"  {sid:<35} TS={tn!r}  CSV={cn!r}")
    if len(name_diffs) > 20:
        print(f"  ... and {len(name_diffs) - 20} more")

    # Data quality flags on the CSV side
    print(f"\n=== CSV DATA QUALITY ===")
    missing_coords = [sid for sid, r in csv_rows.items() if r["lat"] is None or r["lon"] is None]
    missing_country = [sid for sid, r in csv_rows.items() if not r["country"]]
    missing_continent = [sid for sid, r in csv_rows.items() if not r["continent"]]
    missing_airport = [sid for sid, r in csv_rows.items() if not r["airport_raw"]]
    missing_image = [sid for sid, r in csv_rows.items() if not r["image"]]
    print(f"  Missing lat/lon:   {len(missing_coords)}")
    print(f"  Missing country:   {len(missing_country)}")
    print(f"  Missing continent: {len(missing_continent)}")
    print(f"  Missing airport:   {len(missing_airport)}")
    print(f"  Missing image:     {len(missing_image)} of {len(csv_rows)}")

    # Duplicate detection
    name_counts = Counter(r["name"].lower() for r in csv_rows.values() if r["name"])
    dup_names = [(n, c) for n, c in name_counts.items() if c > 1]
    print(f"  Duplicate names:   {len(dup_names)}")
    for name, count in dup_names[:10]:
        print(f"    {name!r} × {count}")


if __name__ == "__main__":
    main()
