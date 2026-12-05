#!/usr/bin/env python3
"""
Merge Tier-A (and optional Tier-B) catalog seeds into src/lib/spots-data.ts.

Reads the existing KITE_SPOTS array, appends net-new seeds from
data/kitespots/tier-a-seeds.json (generated from scripts/catalog/tier_a_curated.py),
dedupes by id and by lat/lon + normalized name, and rebuilds KITE_LOCATIONS.

Run:
  python3 scripts/merge_catalog_seeds.py --export-seeds   # write tier-a-seeds.json
  python3 scripts/merge_catalog_seeds.py --dry
  python3 scripts/merge_catalog_seeds.py --write
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import sys
import unicodedata
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_catalog_overrides import apply_overrides  # noqa: E402
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
SPOTS_TS = KITE_APP / "src" / "lib" / "spots-data.ts"
SEEDS_PATH = KITE_APP / "data" / "kitespots" / "tier-a-seeds.json"
REPORT_PATH = SCRIPT_DIR / "catalog-merge-report.json"

DEST_OVERRIDES = {
    "santa-maria-sal-kite": "sid",
}

COORD_DEDUPE_DEG = 0.025  # ~2.5 km


def inject_destination_id(block: str, dest: str) -> str:
    if re.search(r"\bdestinationId:", block):
        return re.sub(r'destinationId:\s*"[^"]*"', f'destinationId: {json.dumps(dest)}', block, count=1)
    return block.replace(
        "catalogTier:",
        f"destinationId: {json.dumps(dest)},\n    catalogTier:",
        1,
    )

MIDDLE_EAST_COUNTRIES = {
    "Bahrain", "Israel", "Jordan", "Kuwait", "Lebanon", "Oman", "Qatar",
    "Saudi Arabia", "United Arab Emirates", "Yemen",
}


def slugify(text: str) -> str:
    s = unicodedata.normalize("NFKD", text or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "spot"


def norm_name(name: str) -> str:
    return slugify(name)


def normalize_continent(country: str, continent: str | None) -> str | None:
    if continent == "Middle East":
        return "Asia"
    if continent:
        return continent
    if country in MIDDLE_EAST_COUNTRIES:
        return "Asia"
    return continent


def parse_spot_blocks(ts_text: str) -> tuple[str, str, str, list[str]]:
    """Return (prefix, spots_section_inner, suffix, raw_blocks)."""
    spots_start = ts_text.index("export const KITE_SPOTS")
    loc_start = ts_text.index("export const KITE_LOCATIONS")
    spots_header_end = ts_text.index("[", spots_start) + 1
    spots_inner_end = ts_text.rindex("];", spots_start, loc_start)
    prefix = ts_text[:spots_header_end]
    inner = ts_text[spots_header_end:spots_inner_end]
    suffix = ts_text[spots_inner_end:]
    blocks = split_object_blocks(inner)
    return prefix, inner, suffix, blocks


def split_object_blocks(inner: str) -> list[str]:
    blocks: list[str] = []
    i = 0
    n = len(inner)
    while i < n:
        while i < n and inner[i] not in "{":
            i += 1
        if i >= n:
            break
        depth = 0
        start = i
        in_str = False
        esc = False
        while i < n:
            ch = inner[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
            else:
                if ch == '"':
                    in_str = True
                elif ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        i += 1
                        block = inner[start:i].strip().rstrip(",")
                        if block:
                            blocks.append(block)
                        break
            i += 1
    return blocks


def grab_field(block: str, field: str, string: bool = True) -> Any:
    if string:
        m = re.search(rf'\b{field}:\s*"((?:\\.|[^"\\])*)"', block)
        if not m:
            return None
        raw = m.group(1)
        try:
            return json.loads(f'"{raw}"')
        except json.JSONDecodeError:
            return raw
    m = re.search(rf"\b{field}:\s*(-?\d+(?:\.\d+)?)", block)
    return float(m.group(1)) if m else None


def grab_array(block: str, field: str) -> list[Any] | None:
    m = re.search(rf"\b{field}:\s*(\[[^\]]*\])", block)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except json.JSONDecodeError:
        return None


def block_meta(block: str) -> dict[str, Any]:
    return {
        "id": grab_field(block, "id"),
        "name": grab_field(block, "name") or "",
        "country": grab_field(block, "country") or "",
        "airport": grab_field(block, "nearestAirport") or "",
        "lat": grab_field(block, "lat", string=False),
        "lon": grab_field(block, "lon", string=False),
        "hours": grab_array(block, "kiteableHoursByMonth"),
        "mean": grab_array(block, "meanWindKtsByMonth"),
        "dest": grab_field(block, "destinationId"),
        "block": block,
    }


def inherit_climatology(seed: dict[str, Any], existing: list[dict[str, Any]]) -> None:
    """Copy kiteable hours / dest cluster from the nearest catalog neighbor."""
    if seed.get("kiteableHoursByMonth"):
        return
    lat, lon = seed["lat"], seed["lon"]
    best = None
    best_d = 9e9
    for e in existing:
        if not e.get("hours") or e["lat"] is None or e["lon"] is None:
            continue
        d = (e["lat"] - lat) ** 2 + (e["lon"] - lon) ** 2
        same_country = e.get("country") == seed.get("country")
        same_iata = (e.get("airport") or "") == (seed.get("nearestAirport") or "")
        # Prefer same airport / country, then nearest.
        score = d - (0.15 if same_iata else 0) - (0.05 if same_country else 0)
        if score < best_d:
            best_d = score
            best = e
    if best is None or best_d > 4:  # ~2 deg
        return
    seed["kiteableHoursByMonth"] = best["hours"]
    if best.get("mean") and not seed.get("meanWindKtsByMonth"):
        seed["meanWindKtsByMonth"] = best["mean"]
    if not seed.get("destinationId") and best.get("dest") and (
        (best.get("airport") or "") == (seed.get("nearestAirport") or "")
    ):
        seed["destinationId"] = best["dest"]


def coord_key(lat: float, lon: float) -> tuple[int, int]:
    return (round(lat / COORD_DEDUPE_DEG), round(lon / COORD_DEDUPE_DEG))


def is_duplicate(existing: list[dict[str, Any]], seed: dict[str, Any]) -> str | None:
    sid = seed["id"]
    for e in existing:
        if e["id"] == sid:
            return f"id:{sid}"
    lat, lon = seed["lat"], seed["lon"]
    nk = coord_key(lat, lon)
    nn = norm_name(seed["name"])
    for e in existing:
        if e["lat"] is None or e["lon"] is None:
            continue
        if coord_key(e["lat"], e["lon"]) != nk:
            continue
        if norm_name(e["name"]) == nn:
            return f"coord-name:{seed['name']}"
        # same cell, similar name prefix
        if norm_name(e["name"])[:8] == nn[:8] and len(nn) >= 8:
            return f"coord-similar:{e['id']}"
    return None


def seed_to_block(seed: dict[str, Any]) -> str:
    loc_slug = slugify(seed.get("closestCity") or seed["name"])
    continent = normalize_continent(seed["country"], seed.get("continent"))
    tier = seed.get("catalogTier", "A")
    dest = seed.get("destinationId")
    if not dest and seed.get("nearestAirport"):
        dest = seed["nearestAirport"].strip().lower()
    lines = [
        "  {",
        f'    id: {json.dumps(seed["id"])},',
        f"    locationSlug: {json.dumps(loc_slug)},",
        f'    name: {json.dumps(seed["name"])},',
        f'    country: {json.dumps(seed["country"])},',
        f'    lat: {seed["lat"]},',
        f'    lon: {seed["lon"]},',
        f'    conditions: {json.dumps(seed.get("conditions") or ["chop"])},',
        f'    skillLevels: {json.dumps(seed.get("skillLevels") or ["intermediate"])},',
        f'    bestMonths: {json.dumps(seed.get("bestMonths") or [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])},',
        f'    nearestAirport: {json.dumps(seed.get("nearestAirport") or "")},',
        f'    catalogTier: {json.dumps(tier)},',
    ]
    if dest:
        lines.append(f'    destinationId: {json.dumps(dest)},')
    if seed.get("closestCity"):
        lines.append(f'    closestCity: {json.dumps(seed["closestCity"])},')
    if continent:
        lines.append(f'    continent: {json.dumps(continent)},')
    if seed.get("description"):
        lines.append(f'    description: {json.dumps(seed["description"])},')
    if seed.get("meanWindKtsByMonth"):
        lines.append(f'    meanWindKtsByMonth: {json.dumps(seed["meanWindKtsByMonth"])},')
    if seed.get("kiteableHoursByMonth"):
        lines.append(f'    kiteableHoursByMonth: {json.dumps(seed["kiteableHoursByMonth"])},')
    lines.append("  }")
    return "\n".join(lines)


def rebuild_locations(blocks: list[str]) -> str:
    by_loc: dict[str, list[dict[str, Any]]] = {}
    for block in blocks:
        loc = grab_field(block, "locationSlug") or grab_field(block, "id")
        by_loc.setdefault(loc or "spot", []).append(
            {
                "block": block,
                "name": grab_field(block, "closestCity") or grab_field(block, "name"),
                "country": grab_field(block, "country"),
                "lat": grab_field(block, "lat", string=False),
                "lon": grab_field(block, "lon", string=False),
                "airport": grab_field(block, "nearestAirport") or "",
                "months": grab_array(block, "bestMonths") or [],
            }
        )
    out = [
        "// KiteLocation: derived as one entry per locationSlug. Falls back to spot.id",
        "// when closestCity is missing. Description omitted (optional).",
        "export const KITE_LOCATIONS: KiteLocation[] = [",
    ]
    for loc_slug in sorted(by_loc.keys()):
        group = by_loc[loc_slug]
        leader = group[0]
        months: set[int] = set()
        for g in group:
            months.update(int(m) for m in g["months"])
        airport = leader["airport"] or next((g["airport"] for g in group if g["airport"]), "")
        out.extend(
            [
                "  {",
                f'    slug: {json.dumps(loc_slug)},',
                f'    name: {json.dumps(leader["name"])},',
                f'    country: {json.dumps(leader["country"])},',
                f'    lat: {leader["lat"]},',
                f'    lon: {leader["lon"]},',
                f'    nearestAirport: {json.dumps(airport)},',
                f"    bestMonths: {json.dumps(sorted(months))},",
                "  },",
            ]
        )
    out.append("];")
    out.append("")
    return "\n".join(out)


def export_seeds() -> None:
    sys.path.insert(0, str(SCRIPT_DIR / "catalog"))
    from tier_a_curated import TIER_A_CURATED  # type: ignore

    SEEDS_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "generatedAt": date.today().isoformat(),
        "sources": [
            "Hand-curated famous fly-to kite destinations (public geography / community knowledge)",
            "data/kitespots/Liste de Spots.xlsx (coord verification where overlapping)",
            "Notion Spots Master List export (name/airport cross-check only)",
        ],
        "spots": TIER_A_CURATED,
    }
    SEEDS_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {SEEDS_PATH} ({len(TIER_A_CURATED)} seeds)")


def merge(write: bool, dry: bool) -> int:
    if not SEEDS_PATH.exists():
        export_seeds()
    seeds_doc = json.loads(SEEDS_PATH.read_text(encoding="utf-8"))
    seeds: list[dict[str, Any]] = seeds_doc.get("spots", [])

    ts_text = SPOTS_TS.read_text(encoding="utf-8")
    prefix, _inner, spots_suffix, blocks = parse_spot_blocks(ts_text)
    uniq_blocks: list[str] = []
    seen_ids: set[str] = set()
    for b in blocks:
        bid = grab_field(b, "id")
        if not bid or bid in seen_ids:
            continue
        seen_ids.add(bid)
        uniq_blocks.append(b)
    blocks = uniq_blocks
    existing_meta = [block_meta(b) for b in blocks]
    for i, meta in enumerate(existing_meta):
        dest = DEST_OVERRIDES.get(meta["id"] or "")
        if dest:
            blocks[i] = inject_destination_id(blocks[i], dest)
            existing_meta[i] = block_meta(blocks[i])

    added: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for seed in seeds:
        seed = dict(seed)
        seed["continent"] = normalize_continent(seed["country"], seed.get("continent"))
        if not seed.get("id"):
            seed["id"] = slugify(seed["name"])
        dup = is_duplicate(existing_meta + added, seed)
        if dup:
            skipped.append({"id": seed["id"], "reason": dup})
            continue
        inherit_climatology(seed, existing_meta)
        added.append({"id": seed["id"], "name": seed["name"], "lat": seed["lat"], "lon": seed["lon"]})
        existing_meta.append({
            "id": seed["id"],
            "name": seed["name"],
            "lat": seed["lat"],
            "lon": seed["lon"],
            "country": seed.get("country"),
            "airport": seed.get("nearestAirport"),
            "hours": seed.get("kiteableHoursByMonth"),
            "mean": seed.get("meanWindKtsByMonth"),
            "dest": seed.get("destinationId"),
        })
        blocks.append(seed_to_block(seed))

    # Header comment
    header = (
        f"// AUTO-GENERATED + merged by scripts/merge_catalog_seeds.py — do not edit by hand.\n"
        f"// Base: src/lib/spots-data.ts + data/kitespots/tier-a-seeds.json\n"
        f"// Merged: {date.today().isoformat()}\n"
        f"// Spots: {len(blocks)} ({len(added)} net-new this run)\n"
        "\n"
        'import type { KiteSpot, KiteLocation } from "@/types";\n'
        "\n"
        "export const KITE_SPOTS: KiteSpot[] = [\n"
    )
    body = ",\n".join(blocks) + ",\n"
    loc_part = rebuild_locations(blocks)
    loc_idx = ts_text.index("export const KITE_LOCATIONS")
    after_loc = ts_text[loc_idx:]
    after_loc = after_loc[after_loc.index("];") + 2 :] if "];" in after_loc else ""

    out_text = header + body + "];\n\n" + loc_part + after_loc

    report = {
        "beforeCount": len(existing_meta),
        "afterCount": len(blocks),
        "netNew": len(added),
        "skippedDuplicates": skipped,
        "addedIds": [a["id"] for a in added],
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    out_text, _missing = apply_overrides(out_text)
    out_path = KITE_APP / ".tmp" / "spots-data.ts" if dry else SPOTS_TS
    if dry:
        out_path.parent.mkdir(parents=True, exist_ok=True)
    elif SPOTS_TS.exists():
        shutil.copy2(SPOTS_TS, SPOTS_TS.with_suffix(".ts.bak"))
    out_path.write_text(out_text, encoding="utf-8")
    print(json.dumps(report, indent=2))
    print(f"Wrote {out_path}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--export-seeds", action="store_true")
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    if args.export_seeds:
        export_seeds()
        return 0
    if not args.dry and not args.write:
        ap.error("specify --dry or --write (or --export-seeds)")
    return merge(write=args.write, dry=args.dry)


if __name__ == "__main__":
    sys.exit(main())
