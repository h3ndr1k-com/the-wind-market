#!/usr/bin/env python3
"""
Build src/lib/spots-data.ts directly from a Notion CSV export.

Why this exists: the original build_spots_data.py reads the legacy XLSX
(French country names, numeric DB Spot IDs, hotel columns). The Notion DB
has cleaner schema but different column shape, so this is a parallel
builder. Use whichever source you actually edit.

The two builders write the SAME target file (src/lib/spots-data.ts). Don't
run both back-to-back — last writer wins. Pick one workflow and stick to it.

Slug-based climatology preservation:
  Notion does NOT have bestMonths / kiteableHoursByMonth fields — those are
  derived from Open-Meteo wind data and live in spot-climatology.json (keyed
  by numeric XLSX DB ID, which Notion doesn't use). To avoid losing them on
  every Notion sync, we re-read the EXISTING spots-data.ts and copy those
  fields forward by slug match. New Notion spots (no existing TS entry) get
  empty bestMonths and no kiteableHoursByMonth until you run a climatology
  refresh separately.

Filtering:
  - Spots with Status == "Removed" are dropped.
  - Spots with empty Lat or Lon are dropped (can't render on a map).
  - Spots without a parsable 3-letter IATA in Nearest Airport keep an empty
    nearestAirport string; the existing fallback chain handles that.

Run:
  python scripts/build_spots_data_from_notion.py --dry   # writes to .tmp/
  python scripts/build_spots_data_from_notion.py --write # writes the real file
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import shutil
import sys
import unicodedata
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_catalog_overrides import apply_overrides  # noqa: E402
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent       # kite-app/scripts/
KITE_APP = SCRIPT_DIR.parent                       # kite-app/
DEFAULT_CSV = KITE_APP / "data" / "kitespots" / ".notion-export" / "Private _ Shared" / "_ Kite App _ Spots Master List a81c35a816114300abf8446e07d0b73a_all.csv"
SPOTS_TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
TMP_DIR = KITE_APP / ".tmp"

WATER_TYPE_MAP = {
    "flat": "flat",
    "chop": "chop",
    "wave": "wave",
}
SKILL_MAP = {
    "beginner": "beginner",
    "intermediate": "intermediate",
    "advanced": "advanced",
}
# Notion lists continents in English already, but normalize to be safe.
CONTINENT_MAP = {
    "americas": "Americas",
    "europe": "Europe",
    "africa": "Africa",
    "asia": "Asia",
    "oceania": "Oceania",
}

IATA_PATTERN = re.compile(r"\(([A-Z]{3})\)")


def slugify(text: str) -> str:
    """ASCII slug. Matches the convention used in existing spots-data.ts."""
    s = unicodedata.normalize("NFKD", text or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "spot"


def parse_csv_list(value: str) -> list[str]:
    """Split a Notion comma-separated list cell, lowercased + trimmed."""
    if not value:
        return []
    return [s.strip().lower() for s in value.split(",") if s.strip()]


def parse_iata(airport_field: str) -> str:
    """Extract a 3-letter IATA code from the verbose Notion airport string.

    Notion stores values like 'Argyle International (SVD) — 15 km, ~20 min'.
    We pull the code in parens. Falls back to empty string when none found.
    """
    if not airport_field:
        return ""
    m = IATA_PATTERN.search(airport_field)
    return m.group(1) if m else ""


def parse_existing_climatology(ts_path: Path) -> dict[str, dict[str, Any]]:
    """Parse existing spots-data.ts to extract (bestMonths, kiteableHoursByMonth, meanWindKtsByMonth,
    description, destinationId, nearestAirport, transfer) per slug. We re-emit these for any
    spot whose slug matches Notion, so they survive a Notion-driven rebuild.
    """
    if not ts_path.exists():
        return {}
    text = ts_path.read_text(encoding="utf-8")
    # Each entry begins with id: "slug". Slice between entries and pull fields.
    id_re = re.compile(r'\bid:\s*"([^"]+)"')
    best_months_re = re.compile(r"bestMonths:\s*(\[[^\]]*\])")
    kite_hrs_re = re.compile(r"kiteableHoursByMonth:\s*(\[[^\]]*\])")
    mean_wind_re = re.compile(r"meanWindKtsByMonth:\s*(\[[^\]]*\])")
    # Climatology provenance written by refresh_climatology_from_ts.py and
    # convert_climatology_to_12kt.mjs. Dropping the threshold marker would
    # make the converter treat 12 kt hours as 15 kt data and inflate them.
    air_temp_re = re.compile(r"meanAirTempCByMonth:\s*(\[[^\]]*\])")
    threshold_re = re.compile(r"climatologyThresholdKts:\s*(\d+)")
    estimated_re = re.compile(r"climatologyEstimated:\s*true")
    # description field is hand-written and absent from Notion — preserve it
    # forward so we don't lose curated copy on every sync. Handles both
    # escaped quotes and basic Unicode.
    description_re = re.compile(r'description:\s*("(?:\\.|[^"\\])*")')
    dest_id_re = re.compile(r'destinationId:\s*"([^"]+)"')
    airport_re = re.compile(r'nearestAirport:\s*"([^"]+)"')

    matches = list(id_re.finditer(text))
    result: dict[str, dict[str, Any]] = {}
    for i, m in enumerate(matches):
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        block = text[start:end]
        slug = m.group(1)
        entry: dict[str, Any] = {}
        
        bm = best_months_re.search(block)
        if bm:
            try:
                entry["bestMonths"] = json.loads(bm.group(1))
            except json.JSONDecodeError:
                pass
        kh = kite_hrs_re.search(block)
        if kh:
            try:
                entry["kiteableHoursByMonth"] = json.loads(kh.group(1))
            except json.JSONDecodeError:
                pass
        mw = mean_wind_re.search(block)
        if mw:
            try:
                entry["meanWindKtsByMonth"] = json.loads(mw.group(1))
            except json.JSONDecodeError:
                pass
        at = air_temp_re.search(block)
        if at:
            try:
                entry["meanAirTempCByMonth"] = json.loads(at.group(1))
            except json.JSONDecodeError:
                pass
        th = threshold_re.search(block)
        if th:
            entry["climatologyThresholdKts"] = int(th.group(1))
        if estimated_re.search(block):
            entry["climatologyEstimated"] = True
        dm = description_re.search(block)
        if dm:
            try:
                entry["description"] = json.loads(dm.group(1))
            except json.JSONDecodeError:
                pass
        di = dest_id_re.search(block)
        if di:
            entry["destinationId"] = di.group(1)
        ap = airport_re.search(block)
        if ap:
            entry["nearestAirport"] = ap.group(1)
            
        # extract transfer block
        transfer_start = block.find("transfer: {")
        if transfer_start != -1:
            brace_count = 0
            transfer_end = -1
            for idx in range(transfer_start + len("transfer: {"), len(block)):
                if block[idx] == "{":
                    brace_count += 1
                elif block[idx] == "}":
                    if brace_count == 0:
                        transfer_end = idx + 1
                        break
                    else:
                        brace_count -= 1
            if transfer_end != -1:
                entry["transfer_raw"] = block[transfer_start:transfer_end]
                
        result[slug] = entry
    return result


def clean_spot_name(name: str, country: str, closest_city: str | None) -> str:
    name = name.strip()
    
    # Specific overrides
    overrides = {
        "Wrightsville (Sullivan's Island), SC": "Wrightsville Beach",
        "Canary Islands - Fuerteventura (Rene Egli School and Coralejo)": "Fuerteventura",
        "Canary Islands - Gran Canaria (Vargas)": "Vargas (Gran Canaria)",
        "Sydney (Dolls Point)": "Dolls Point",
        "Sydney(Long Reef Beach)": "Long Reef Beach",
        "Auckland(Glendowie Sandspit)": "Glendowie Sandspit",
        "Melbourne (St Kilda Marina)": "St Kilda Marina",
        "Brisbane (Brighton kitebeach)": "Brighton Kitebeach",
        "San Francisco (Ocean beach)": "Ocean Beach",
        "San Antonio Oeste (Las Grutas Rio Negro)": "Las Grutas",
        "Montevideo - Playa La Estacada": "Playa La Estacada",
        "Stella Maris (Salvador de Bahia)": "Stella Maris",
        "Barra da Tijuca (Rio de Janeiro)": "Barra da Tijuca",
        "Campeche (Florianopolis)": "Campeche",
        "Comodoro Rivadavia (Rada Tilly)": "Rada Tilly",
        "Cumbuco (Ceara)": "Cumbuco",
        "El Nuro (Cabo Blanco)": "El Nuro",
        "Puerto Velero (Santa Veronica)": "Puerto Velero",
        "San Juan (Punta Las Marias)": "Punta Las Marias",
        "South Coast (La Parguera)": "La Parguera",
        "Bulgarian Black Sea (Sozopol)": "Sozopol",
        "Romanian Black Sea (Constanța)": "Constanța",
        "Romanian Black Sea (Constan\u021ba)": "Constanța",
        "Corsica (Porto Pollo)": "Porto Pollo",
        "Gott Bay (Tiree Island)": "Gott Bay",
        "Hanko (Finland)": "Hanko",
        "Liepāja (Latvia)": "Liepāja",
        "Liep\u0101ja (Latvia)": "Liepāja",
        "Kos (Marmari)": "Marmari",
        "Lefkada (Vassiliki)": "Vassiliki",
        "Lefkada (Vassiliki) Greece": "Vassiliki",
        "Antofagasta (La Riconada)": "La Rinconada",
        "Chaguaramas (Trinidad)": "Chaguaramas",
        "Hood River (Gorge) OR": "Hood River",
        "Mar del Plata (Pinamar)": "Pinamar",
        "Northwest (Jobos)": "Jobos",
        "Oahu (Kailua)": "Kailua",
        "Pigeon Point (Tobaggo)": "Pigeon Point",
        "Pirangi (Natal)": "Pirangi",
        "Brac (Bol)": "Bol",
        "Kyushu (Itoshima / Fukuoka)": "Itoshima",
        "Tokyo / Kanagawa (Zushi)": "Zushi",
        "Boracay / White Beach (Willys Rock)": "White Beach",
        "Boracay / Tambisaan Beach (Crocodile)": "Tambisaan Beach",
        "Boracay / Bulabog Beach": "Bulabog Beach",
        "Boracay / Puka Beach": "Puka Beach",
        "Koh Samui / Chaweng Beach": "Chaweng Beach",
        "Koh Samui / Lamai Beach": "Lamai Beach",
        "Koh Samui / Samui Orchid Kitebeach": "Samui Orchid",
        "Kho Pha Ngan / Thong Sala Beach": "Thong Sala Beach",
        "Phuket / Bang Tao Beach": "Bang Tao Beach",
        "Arillas Beach / Corfu": "Arillas Beach",
        "Naxos / Glyfada": "Glyfada",
        "Ulcinj / Ada Bojana": "Ada Bojana",
        "Magong / Longmen Beach": "Longmen Beach",
        "Masirah Island / Gazebo": "Gazebo",
        "Masirah Island / Ras Jazirat": "Ras Jazirat",
        "Masirah Island / Sur Masirah": "Sur Masirah",
        "Phu Quy Island / Lagoon": "Phu Quy Lagoon",
        "Phu Quy Island / Skate Park": "Phu Quy Skate Park",
        "Sardinia - Porto Botte": "Porto Botte",
        "Sardinia - Porto Pollo": "Porto Pollo",
        "Sicily - Mondello": "Mondello",
        "Cocos (Keeling) Islands": "Cocos Islands",
        "Amwaj (Yatch Club)": "Amwaj (Yacht Club)",
        "Mc Donald's beach": "McDonald's Beach",
        "Mc Donald's Beach": "McDonald's Beach",
        "Colonial del Sacramento": "Colonia del Sacramento",
        "Alacati": "Alaçatı",
        "Apani Punta Pene": "Punta Penne",
        "Apani Punta Penne": "Punta Penne",
        "Eliat": "Eilat",
        "Mikonos": "Mykonos",
        "Grado Pinieta": "Grado Pineta",
        "St-Francois": "Saint-François",
        "Fishermens Bay": "Fishermen's Bay",
        "Eilat Naval center": "Eilat Naval Center",
    }
    
    if name in overrides:
        return overrides[name]
        
    # Check if we have an exact match in unicode/escaped formats
    for k, v in overrides.items():
        if k.encode('unicode_escape') == name.encode('unicode_escape'):
            return v
            
    # Generic regex-based rules if not overridden
    # Rule 1: A (B) where B is country/state/etc. -> A
    m = re.match(r'^([^(]+)\s*\(([^)]+)\)$', name)
    if m:
        a, b = m.group(1).strip(), m.group(2).strip()
        if b.lower() in [country.lower(), "finland", "latvia", "greece", "turkey", "spain", "france", "italy", "vietnam", "thailand", "japan", "brazil", "argentina", "chile", "usa", "canada", "mexico"]:
            return a
        if len(b) < len(a) and len(b) > 3:
            return b
            
    # Rule 2: A / B -> B
    if " / " in name:
        parts = name.split(" / ")
        return parts[-1].strip()
        
    # Rule 3: A - B or A – B or A — B -> B
    for sep in [" - ", " – ", " — "]:
        if sep in name:
            parts = name.split(sep)
            return parts[-1].strip()
            
    return name


def fix_place_typos(text: str) -> str:
    """Correct known catalog misspellings so a regenerate doesn't revert them."""
    return (
        text.replace("Alacaţı", "Alaçatı")
        .replace("Alaca\u0163\u0131", "Alaçatı")
        .replace("Yatch", "Yacht")
        .replace("Mc Donald's", "McDonald's")
        .replace("Colonial del Sacramento", "Colonia del Sacramento")
        .replace("Punta Pene", "Punta Penne")
        .replace("Eliat", "Eilat")
        .replace("Mikonos", "Mykonos")
        .replace("Pinieta", "Pineta")
        .replace("St-Francois", "Saint-François")
        .replace("Fishermens Bay", "Fishermen's Bay")
        .replace("Eilat Naval center", "Eilat Naval Center")
    )


def parse_notion_row(row: dict[str, str]) -> dict[str, Any] | None:
    """Return a normalized spot dict, or None if the row should be skipped."""
    status = (row.get("Status") or "").strip()
    if status == "Removed":
        return None

    slug = (row.get("Spot ID") or "").strip()
    if not slug:
        return None

    lat_raw = (row.get("Lat") or "").strip()
    lon_raw = (row.get("Lon") or "").strip()
    if not lat_raw or not lon_raw:
        return None
    try:
        lat = float(lat_raw)
        lon = float(lon_raw)
    except ValueError:
        return None

    raw_conditions = parse_csv_list(row.get("Water Type") or "")
    conditions = [WATER_TYPE_MAP[w] for w in raw_conditions if w in WATER_TYPE_MAP]

    raw_skills = parse_csv_list(row.get("Skill Level") or "")
    # Sort by canonical order so the array reads the same as XLSX output.
    skill_order = ["beginner", "intermediate", "advanced"]
    skills = sorted(
        (SKILL_MAP[s] for s in raw_skills if s in SKILL_MAP),
        key=skill_order.index,
    )

    country = (row.get("Country") or "").strip() or "Unknown"
    closest_city = (row.get("Closest City") or "").strip() or None
    if closest_city:
        closest_city = fix_place_typos(closest_city)
    raw_name = fix_place_typos((row.get("Name") or "").strip())
    name = clean_spot_name(raw_name, country, closest_city)
    continent_raw = (row.get("Continent") or "").strip().lower()
    continent = CONTINENT_MAP.get(continent_raw)

    ID_ALIASES = {
        "eliat": "eilat",
        "mikonos": "mykonos",
        "grado-pinieta": "grado-pineta",
        "apani-punta-pene": "punta-penne",
        "amwaj-yatch-club": "amwaj-yacht-club",
        "mc-donald-s-beach": "mcdonalds-beach",
        "colonial-del-sacramento": "colonia-del-sacramento",
    }

    loc_slug = slugify(closest_city) if closest_city else slug
    if loc_slug == "alacat-cesme":
        loc_slug = "alacati"

    return {
        "id": ID_ALIASES.get(slug, slug),
        "name": name,
        "country": country,
        "lat": lat,
        "lon": lon,
        "conditions": conditions,
        "skillLevels": skills,
        "nearestAirport": parse_iata(row.get("Nearest Airport") or ""),
        "closestCity": closest_city,
        "continent": continent,
        "locationSlug": loc_slug,
    }


def emit_ts(spots: list[dict[str, Any]], csv_path: Path, climatology: dict[str, dict[str, Any]]) -> str:
    out: list[str] = []
    out.append("// AUTO-GENERATED by scripts/build_spots_data_from_notion.py — do not edit by hand.")
    out.append(f"// Source: {csv_path.name}")
    out.append(f"// Generated: {date.today().isoformat()}")
    out.append(f"// Spots: {len(spots)}")
    out.append("")
    out.append('import type { KiteSpot, KiteLocation } from "@/types";')
    out.append("")
    out.append("export const KITE_SPOTS: KiteSpot[] = [")
    for s in spots:
        carried = climatology.get(s["id"], {})
        best_months = carried.get("bestMonths", [])
        kite_hrs = carried.get("kiteableHoursByMonth")
        mean_wind = carried.get("meanWindKtsByMonth")
        description = carried.get("description")
        dest_id = carried.get("destinationId")
        transfer_raw = carried.get("transfer_raw")
        
        # Preserve nearestAirport override if transfer or custom destinationId is present
        nearest_airport = carried.get("nearestAirport", s["nearestAirport"]) if (transfer_raw or dest_id) else s["nearestAirport"]

        out.append("  {")
        out.append(f"    id: {json.dumps(s['id'])},")
        out.append(f"    locationSlug: {json.dumps(s['locationSlug'])},")
        out.append(f"    name: {json.dumps(s['name'])},")
        out.append(f"    country: {json.dumps(s['country'])},")
        out.append(f"    lat: {s['lat']},")
        out.append(f"    lon: {s['lon']},")
        out.append(f"    conditions: {json.dumps(s['conditions'])},")
        out.append(f"    skillLevels: {json.dumps(s['skillLevels'])},")
        out.append(f"    bestMonths: {json.dumps(best_months)},")
        out.append(f"    nearestAirport: {json.dumps(nearest_airport)},")
        if dest_id:
            out.append(f"    destinationId: {json.dumps(dest_id)},")
        if transfer_raw:
            transfer_lines = transfer_raw.strip().splitlines()
            for line in transfer_lines:
                line_stripped = line.strip()
                if line_stripped.startswith("transfer:"):
                    out.append("    transfer: {")
                elif line_stripped in ("}", "},"):
                    out.append("    },")
                else:
                    out.append(f"      {line_stripped}")
        if description:
            out.append(f"    description: {json.dumps(description, ensure_ascii=False)},")
        if s.get("closestCity"):
            out.append(f"    closestCity: {json.dumps(s['closestCity'])},")
        if s.get("continent"):
            out.append(f"    continent: {json.dumps(s['continent'])},")
        if mean_wind is not None:
            out.append(f"    meanWindKtsByMonth: {json.dumps(mean_wind)},")
        if kite_hrs is not None:
            out.append(f"    kiteableHoursByMonth: {json.dumps(kite_hrs)},")
            if carried.get("climatologyThresholdKts") is not None:
                out.append(f"    climatologyThresholdKts: {carried['climatologyThresholdKts']},")
            if carried.get("climatologyEstimated"):
                out.append("    climatologyEstimated: true,")
        if carried.get("meanAirTempCByMonth") is not None:
            out.append(f"    meanAirTempCByMonth: {json.dumps(carried['meanAirTempCByMonth'])},")
        out.append("  },")
    out.append("];")
    out.append("")

    # KiteLocation: one entry per unique locationSlug. Falls back to spot id
    # when closestCity is missing. Mirrors the existing builder.
    by_loc: dict[str, list[dict[str, Any]]] = {}
    for s in spots:
        by_loc.setdefault(s["locationSlug"], []).append(s)

    out.append("// KiteLocation: derived as one entry per closestCity. Falls back to spot.id")
    out.append("// when closestCity is missing. Description omitted (optional).")
    out.append("export const KITE_LOCATIONS: KiteLocation[] = [")
    for loc_slug, group in sorted(by_loc.items()):
        leader = group[0]
        all_months: set[int] = set()
        for s in group:
            for m in climatology.get(s["id"], {}).get("bestMonths", []):
                all_months.add(m)
        # KiteLocation requires nearestAirport — use the leader spot's airport.
        # When the leader has none, scan the group for the first non-empty one.
        airport = leader["nearestAirport"] or next(
            (s["nearestAirport"] for s in group if s["nearestAirport"]), ""
        )
        out.append("  {")
        out.append(f"    slug: {json.dumps(loc_slug)},")
        out.append(f"    name: {json.dumps(leader.get('closestCity') or leader['name'])},")
        out.append(f"    country: {json.dumps(leader['country'])},")
        out.append(f"    lat: {leader['lat']},")
        out.append(f"    lon: {leader['lon']},")
        out.append(f"    nearestAirport: {json.dumps(airport)},")
        out.append(f"    bestMonths: {json.dumps(sorted(all_months))},")
        out.append("  },")
    out.append("];")
    out.append("")
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--csv", type=Path, default=DEFAULT_CSV, help="Path to Notion CSV export.")
    ap.add_argument("--dry", action="store_true", help="Write to .tmp/ instead of the real spots-data.ts.")
    ap.add_argument("--write", action="store_true", help="Overwrite src/lib/spots-data.ts (backs up first).")
    args = ap.parse_args()

    if not args.dry and not args.write:
        ap.error("specify --dry or --write")

    if not args.csv.exists():
        print(f"ERROR: CSV not found at {args.csv}", file=sys.stderr)
        return 1

    print(f"Reading Notion CSV: {args.csv}")
    with args.csv.open("r", encoding="utf-8-sig") as f:
        notion_rows = list(csv.DictReader(f))
    print(f"  raw rows: {len(notion_rows)}")

    print(f"Reading existing climatology from: {SPOTS_TS_PATH}")
    climatology = parse_existing_climatology(SPOTS_TS_PATH)
    print(f"  slugs with climatology: {len(climatology)}")

    spots: list[dict[str, Any]] = []
    dropped = 0
    for row in notion_rows:
        spot = parse_notion_row(row)
        if spot is None:
            dropped += 1
            continue
        spots.append(spot)

    # Sort by continent (canonical order), then by name for stable output.
    continent_order = {"Americas": 0, "Europe": 1, "Africa": 2, "Asia": 3, "Oceania": 4}
    spots.sort(key=lambda s: (continent_order.get(s.get("continent") or "", 99), s["name"]))

    new_count = sum(1 for s in spots if s["id"] not in climatology)
    print(f"  spots written: {len(spots)}  (dropped {dropped}, new since last build: {new_count})")

    ts_text = emit_ts(spots, args.csv, climatology)
    ts_text, _missing = apply_overrides(ts_text)

    if args.dry:
        TMP_DIR.mkdir(parents=True, exist_ok=True)
        out_path = TMP_DIR / "spots-data.ts"
        out_path.write_text(ts_text, encoding="utf-8")
        print(f"\nDRY RUN → wrote {out_path}")
        print(f"Diff: diff {SPOTS_TS_PATH} {out_path}")
    else:
        backup = SPOTS_TS_PATH.with_suffix(".ts.bak")
        if SPOTS_TS_PATH.exists():
            shutil.copy2(SPOTS_TS_PATH, backup)
            print(f"  backed up existing → {backup.name}")
        SPOTS_TS_PATH.write_text(ts_text, encoding="utf-8")
        print(f"\nWROTE {SPOTS_TS_PATH}")
        print(f"  bytes: {SPOTS_TS_PATH.stat().st_size}")
        print(f"  next: git diff src/lib/spots-data.ts")

    return 0


if __name__ == "__main__":
    sys.exit(main())
