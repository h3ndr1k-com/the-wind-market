#!/usr/bin/env python3
"""
Build kite-app/src/lib/spots-data.ts from kitespots/Liste de Spots.xlsx,
merging climatology from kitespots/spot-climatology.json.

Idempotent: rerun any time and `git diff spots-data.ts` should be empty
unless the XLSX or climatology changed.

Run:
  python scripts/build_spots_data.py --dry      # writes to .tmp/spots-data.ts
  python scripts/build_spots_data.py --write    # backs up existing, replaces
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
from typing import Any

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_catalog_overrides import apply_overrides  # noqa: E402

SCRIPT_DIR = Path(__file__).resolve().parent     # kite-app/scripts/
KITE_APP = SCRIPT_DIR.parent                     # kite-app/
XLSX_PATH = KITE_APP / "data" / "kitespots" / "Liste de Spots.xlsx"
CLIMATOLOGY_PATH = KITE_APP / "data" / "kitespots" / "spot-climatology.json"
SPOTS_TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
TMP_DIR = KITE_APP / ".tmp"
REPORT_PATH = SCRIPT_DIR / "spots-build-report.json"

CONTINENT_HEADERS = {
    "amériques": "Americas",
    "ameriques": "Americas",
    "americas": "Americas",
    "europe": "Europe",
    "afrique": "Africa",
    "africa": "Africa",
    "asie": "Asia",
    "asia": "Asia",
    "océanie": "Oceania",
    "oceania": "Oceania",
}

# Country name → English name. Covers French XLSX section labels and verifies
# English ones map to themselves. Used when col B (ISO code) is empty but
# col A holds the country's display name on the first row of a country block.
COUNTRY_NAME_TO_ENGLISH: dict[str, str] = {
    # French → English (rare; most French sections still carry ISO in col B)
    "mexique": "Mexico", "brésil": "Brazil", "bresil": "Brazil",
    "espagne": "Spain", "italie": "Italy", "grèce": "Greece", "grece": "Greece",
    "allemagne": "Germany", "danemark": "Denmark", "portugal": "Portugal",
    "maroc": "Morocco", "égypte": "Egypt", "egypte": "Egypt",
    "afrique du sud": "South Africa", "kenya": "Kenya",
    # English self-maps for rows where col A names the country in English.
    # This list intentionally just covers what's in Liste de Spots; new
    # countries surface in the build report's "unmappedCountryCodes".
    "anguilla": "Anguilla", "antigua and barbuda": "Antigua and Barbuda",
    "argentina": "Argentina", "aruba": "Aruba", "australia": "Australia",
    "austria": "Austria", "bahamas": "Bahamas", "bahrain": "Bahrain",
    "barbados": "Barbados", "belize": "Belize", "bolivia": "Bolivia",
    "brazil": "Brazil", "british virgin islands": "British Virgin Islands",
    "bulgaria": "Bulgaria", "cambodia": "Cambodia", "canada": "Canada",
    "cape verde": "Cape Verde", "cayman islands": "Cayman Islands",
    "chile": "Chile", "china": "China", "colombia": "Colombia",
    "comoros": "Comoros", "costa rica": "Costa Rica", "croatia": "Croatia",
    "cuba": "Cuba", "curacao": "Curacao", "cyprus": "Cyprus",
    "denmark": "Denmark", "dominica": "Dominica",
    "dominican republic": "Dominican Republic", "ecuador": "Ecuador",
    "egypt": "Egypt", "el salvador": "El Salvador", "estonia": "Estonia",
    "fiji": "Fiji", "finland": "Finland", "france": "France",
    "french polynesia": "French Polynesia", "germany": "Germany",
    "ghana": "Ghana", "greece": "Greece", "grenada": "Grenada",
    "guadeloupe": "Guadeloupe", "guatemala": "Guatemala", "haiti": "Haiti",
    "honduras": "Honduras", "hong kong": "Hong Kong", "iceland": "Iceland",
    "india": "India", "indonesia": "Indonesia", "ireland": "Ireland",
    "israel": "Israel", "italy": "Italy", "jamaica": "Jamaica",
    "japan": "Japan", "jordan": "Jordan", "kuwait": "Kuwait",
    "latvia": "Latvia", "lebanon": "Lebanon", "lithuania": "Lithuania",
    "madagascar": "Madagascar", "malaysia": "Malaysia", "maldives": "Maldives",
    "malta": "Malta", "martinique": "Martinique", "mauritius": "Mauritius",
    "mexico": "Mexico", "monaco": "Monaco", "morocco": "Morocco",
    "mozambique": "Mozambique", "namibia": "Namibia",
    "netherlands": "Netherlands", "new caledonia": "New Caledonia",
    "new zealand": "New Zealand", "nicaragua": "Nicaragua", "norway": "Norway",
    "oman": "Oman", "panama": "Panama", "peru": "Peru",
    "philippines": "Philippines", "poland": "Poland", "portugal": "Portugal",
    "puerto rico": "Puerto Rico", "qatar": "Qatar", "romania": "Romania",
    "russia": "Russia", "saint kitts and nevis": "Saint Kitts and Nevis",
    "saint lucia": "Saint Lucia", "saint martin": "Saint Martin",
    "saint vincent and the grenadines": "Saint Vincent and the Grenadines",
    "saudi arabia": "Saudi Arabia", "senegal": "Senegal",
    "seychelles": "Seychelles", "singapore": "Singapore",
    "sint maarten": "Sint Maarten", "south africa": "South Africa",
    "south korea": "South Korea", "spain": "Spain", "sri lanka": "Sri Lanka",
    "suriname": "Suriname", "sweden": "Sweden", "taiwan": "Taiwan",
    "tanzania": "Tanzania", "thailand": "Thailand",
    "trinidad and tobago": "Trinidad and Tobago", "tunisia": "Tunisia",
    "turkey": "Turkey", "turks and caicos": "Turks and Caicos",
    "u.s. virgin islands": "U.S. Virgin Islands",
    "united arab emirates": "United Arab Emirates",
    "united kingdom": "United Kingdom", "united states": "United States",
    "uruguay": "Uruguay", "vanuatu": "Vanuatu", "venezuela": "Venezuela",
    "vietnam": "Vietnam", "yemen": "Yemen",
    # Variants & misspellings observed in Liste de Spots col A.
    "antigua": "Antigua and Barbuda",
    "belgium": "Belgium",
    "bonaire": "Bonaire",
    "cambodge": "Cambodia",
    "curaçao": "Curacao",
    "england": "United Kingdom",
    "kazakhstan": "Kazakhstan",
    "korea": "South Korea",
    "morrocco": "Morocco",
    "porto rico": "Puerto Rico",
    "quatar": "Qatar",
    "saudi arabia": "Saudi Arabia",
    "scotland": "United Kingdom",
    "st kitts and nevis": "Saint Kitts and Nevis",
    "st lucia": "Saint Lucia",
    "st. martin": "Saint Martin",
    "st. vincent and the grenadines": "Saint Vincent and the Grenadines",
    "usa": "United States",
    "united arab emirate": "United Arab Emirates",
    "viet nam": "Vietnam",
    "virgin islands": "British Virgin Islands",
    # Sub-region/legacy display names from prior dataset.
    "canary islands": "Spain",
}

# ISO 2-letter → English country name. Covers every code in Liste de Spots.
ISO_TO_COUNTRY: dict[str, str] = {
    "AE": "United Arab Emirates", "AG": "Antigua and Barbuda", "AI": "Anguilla",
    "BE": "Belgium", "BQ": "Bonaire", "KZ": "Kazakhstan",
    "AO": "Angola", "AR": "Argentina", "AT": "Austria", "AU": "Australia",
    "AW": "Aruba", "BB": "Barbados", "BG": "Bulgaria", "BH": "Bahrain",
    "BJ": "Benin", "BO": "Bolivia", "BR": "Brazil", "BS": "Bahamas",
    "CA": "Canada", "CL": "Chile", "CN": "China", "CO": "Colombia",
    "CR": "Costa Rica", "CU": "Cuba", "CV": "Cape Verde", "CW": "Curacao",
    "CY": "Cyprus", "DE": "Germany", "DJ": "Djibouti", "DK": "Denmark",
    "DM": "Dominica", "DO": "Dominican Republic", "DZ": "Algeria",
    "EC": "Ecuador", "EE": "Estonia", "EG": "Egypt", "ER": "Eritrea",
    "ES": "Spain", "ET": "Ethiopia", "FI": "Finland", "FJ": "Fiji",
    "FR": "France", "GB": "United Kingdom", "GD": "Grenada", "GH": "Ghana",
    "GP": "Guadeloupe", "GR": "Greece", "GT": "Guatemala", "HK": "Hong Kong",
    "HN": "Honduras", "HR": "Croatia", "HT": "Haiti", "ID": "Indonesia",
    "IE": "Ireland", "IL": "Israel", "IN": "India", "IS": "Iceland",
    "IT": "Italy", "JM": "Jamaica", "JO": "Jordan", "JP": "Japan",
    "KE": "Kenya", "KH": "Cambodia", "KM": "Comoros", "KN": "Saint Kitts and Nevis",
    "KR": "South Korea", "KW": "Kuwait", "KY": "Cayman Islands",
    "LB": "Lebanon", "LC": "Saint Lucia", "LK": "Sri Lanka", "LT": "Lithuania",
    "LV": "Latvia", "MA": "Morocco", "MC": "Monaco", "MG": "Madagascar",
    "MF": "Saint Martin", "MQ": "Martinique", "MS": "Montserrat",
    "MT": "Malta", "MU": "Mauritius",
    "MV": "Maldives", "MX": "Mexico", "MY": "Malaysia", "MZ": "Mozambique",
    "NA": "Namibia", "NC": "New Caledonia", "NI": "Nicaragua", "NL": "Netherlands",
    "NO": "Norway", "NZ": "New Zealand", "OM": "Oman", "PA": "Panama",
    "PE": "Peru", "PF": "French Polynesia", "PG": "Papua New Guinea",
    "PH": "Philippines", "PL": "Poland", "PR": "Puerto Rico", "PT": "Portugal",
    "QA": "Qatar", "RO": "Romania", "RU": "Russia", "SA": "Saudi Arabia",
    "SC": "Seychelles", "SE": "Sweden", "SG": "Singapore", "SN": "Senegal",
    "SO": "Somalia", "SR": "Suriname", "SV": "El Salvador", "SX": "Sint Maarten",
    "TC": "Turks and Caicos", "TG": "Togo", "TH": "Thailand", "TN": "Tunisia",
    "TR": "Turkey", "TT": "Trinidad and Tobago", "TW": "Taiwan",
    "TZ": "Tanzania", "UA": "Ukraine", "US": "United States", "UY": "Uruguay",
    "VC": "Saint Vincent and the Grenadines", "VE": "Venezuela",
    "VG": "British Virgin Islands", "VI": "U.S. Virgin Islands",
    "VN": "Vietnam", "VU": "Vanuatu", "YE": "Yemen", "ZA": "South Africa",
    "ZM": "Zambia", "ZW": "Zimbabwe",
}

# Region taxonomy (for the existing SearchFilters Region union). Sourced from
# kite-app/src/lib/regions.ts; extended to cover every country in the XLSX.
COUNTRY_TO_REGION: dict[str, str] = {
    # Caribbean
    "Anguilla": "Caribbean", "Antigua and Barbuda": "Caribbean", "Aruba": "Caribbean",
    "Bahamas": "Caribbean", "Barbados": "Caribbean", "British Virgin Islands": "Caribbean",
    "Cayman Islands": "Caribbean", "Cuba": "Caribbean", "Curacao": "Caribbean",
    "Dominica": "Caribbean", "Dominican Republic": "Caribbean", "Grenada": "Caribbean",
    "Guadeloupe": "Caribbean", "Haiti": "Caribbean", "Jamaica": "Caribbean",
    "Martinique": "Caribbean", "Montserrat": "Caribbean", "Puerto Rico": "Caribbean",
    "Bonaire": "Caribbean",
    "Saint Kitts and Nevis": "Caribbean", "Saint Lucia": "Caribbean",
    "Saint Martin": "Caribbean",
    "Saint Vincent and the Grenadines": "Caribbean", "Sint Maarten": "Caribbean",
    "Trinidad and Tobago": "Caribbean", "Turks and Caicos": "Caribbean",
    "U.S. Virgin Islands": "Caribbean",
    # Central America
    "Belize": "Central America", "Costa Rica": "Central America",
    "El Salvador": "Central America", "Guatemala": "Central America",
    "Honduras": "Central America", "Nicaragua": "Central America",
    "Panama": "Central America",
    # North America
    "Canada": "North America", "Mexico": "North America",
    "United States": "North America",
    # South America
    "Argentina": "South America", "Bolivia": "South America", "Brazil": "South America",
    "Chile": "South America", "Colombia": "South America", "Ecuador": "South America",
    "Peru": "South America", "Suriname": "South America", "Uruguay": "South America",
    "Venezuela": "South America",
    # Europe
    "Austria": "Europe", "Belgium": "Europe", "Bulgaria": "Europe", "Croatia": "Europe", "Cyprus": "Europe",
    "Denmark": "Europe", "Estonia": "Europe", "Finland": "Europe", "France": "Europe",
    "Germany": "Europe", "Greece": "Europe", "Hong Kong": "Asia", "Iceland": "Europe",
    "Ireland": "Europe", "Italy": "Europe", "Latvia": "Europe", "Lithuania": "Europe",
    "Malta": "Europe", "Monaco": "Europe", "Netherlands": "Europe", "Norway": "Europe",
    "Poland": "Europe", "Portugal": "Europe", "Romania": "Europe", "Russia": "Europe",
    "Spain": "Europe", "Sweden": "Europe", "Turkey": "Europe", "Ukraine": "Europe",
    "United Kingdom": "Europe",
    # Africa
    "Algeria": "Africa", "Angola": "Africa", "Benin": "Africa", "Cape Verde": "Africa",
    "Comoros": "Africa", "Djibouti": "Africa", "Egypt": "Africa", "Eritrea": "Africa",
    "Ethiopia": "Africa", "Ghana": "Africa", "Kenya": "Africa", "Madagascar": "Africa",
    "Mauritania": "Africa", "Mauritius": "Africa", "Morocco": "Africa",
    "Mozambique": "Africa", "Namibia": "Africa", "Senegal": "Africa",
    "Seychelles": "Africa", "Somalia": "Africa", "South Africa": "Africa",
    "Tanzania": "Africa", "Togo": "Africa", "Tunisia": "Africa",
    "Zambia": "Africa", "Zimbabwe": "Africa",
    # Middle East
    "Bahrain": "Middle East", "Israel": "Middle East", "Jordan": "Middle East",
    "Kuwait": "Middle East", "Lebanon": "Middle East", "Oman": "Middle East",
    "Qatar": "Middle East", "Saudi Arabia": "Middle East",
    "United Arab Emirates": "Middle East", "Yemen": "Middle East",
    # Asia
    "Cambodia": "Asia", "China": "Asia", "India": "Asia", "Indonesia": "Asia",
    "Japan": "Asia", "Kazakhstan": "Asia", "Malaysia": "Asia", "Maldives": "Asia", "Philippines": "Asia",
    "Singapore": "Asia", "South Korea": "Asia", "Sri Lanka": "Asia", "Taiwan": "Asia",
    "Thailand": "Asia", "Vietnam": "Asia",
    # Oceania
    "Australia": "Oceania", "Cocos (Keeling) Islands": "Oceania",
    "Cook Islands": "Oceania", "Fiji": "Oceania", "French Polynesia": "Oceania",
    "New Caledonia": "Oceania", "New Zealand": "Oceania", "Papua New Guinea": "Oceania",
    "Samoa": "Oceania", "Tonga": "Oceania", "Vanuatu": "Oceania",
}



def _daylight_hours_at(lat_deg: float, month_idx: int) -> float:
    day_of_year = month_idx * 30.5 + 15
    decl = math.radians(23.44) * math.sin(2 * math.pi * (day_of_year - 80) / 365)
    cos_h = -math.tan(math.radians(lat_deg)) * math.tan(decl)
    if cos_h >= 1:
        return 0.0
    if cos_h <= -1:
        return 24.0
    return 2 * math.acos(cos_h) * 12 / math.pi


# Keep in sync with KTS_TO_HOURS_CURVE in src/lib/kts-to-hours.ts. NOTE: this curve
# gives hours >= 15 kt; the app stores hours >= 12 kt since 2026-11 — convert
# with hours15To12 (src/lib/kts-to-hours.ts) before writing spots-data.ts.
# (median measured ERA5 hours per knot bin).
KTS_TO_HOURS_CURVE = [
    (5, 0), (6, 0.12), (7, 0.33), (8, 0.56), (9, 0.97), (10, 1.51), (11, 2.15),
    (12, 2.84), (13, 3.75), (14, 4.9), (15, 5.9), (16, 6.6), (17, 7.2),
    (18, 7.6), (20, 8.2), (25, 8.8),
]


def estimate_kiteable_hours(mean_kts: float, lat_deg: float, month_idx: int) -> float:
    """Hours/day >= 15 kt from mean daytime knots (empirical curve)."""
    if not mean_kts or mean_kts <= 0:
        return 0.0
    c = KTS_TO_HOURS_CURVE
    if mean_kts <= c[0][0]:
        raw = 0.0
    elif mean_kts >= c[-1][0]:
        raw = c[-1][1]
    else:
        raw = 0.0
        for (x0, y0), (x1, y1) in zip(c, c[1:]):
            if mean_kts <= x1:
                raw = y0 + (mean_kts - x0) / (x1 - x0) * (y1 - y0)
                break
    cap = 0.9 * min(_daylight_hours_at(lat_deg, month_idx), 10)
    return round(min(raw, cap), 2)


def clean_coord(raw: Any, kind: str) -> float | None:
    """
    Strip invisible Unicode noise and parse to float, then validate range.
    `kind` is "lat" (-90..90) or "lon" (-180..180). Out-of-range values
    (e.g. Excel auto-formatted dates like 27385.0) return None.
    """
    if raw is None:
        return None
    s = str(raw)
    for ch in ("‎", "‏", "﻿", "‪", "‬", "\n", "\r", "\t"):
        s = s.replace(ch, "")
    s = s.strip()
    if not s:
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    if kind == "lat" and not (-90 <= v <= 90):
        return None
    if kind == "lon" and not (-180 <= v <= 180):
        return None
    return v


def parse_xlsx(xlsx_path: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """
    Walk XLSX, tracking continent context from col A header rows. Returns
    (spots, report) where report holds parse stats and warnings.
    """
    wb = openpyxl.load_workbook(str(xlsx_path), read_only=True, data_only=True)
    ws = wb["Feuil1"]

    spots: list[dict[str, Any]] = []
    report = {
        "rowsScanned": 0,
        "skippedBadCoords": [],
        "skippedNoName": 0,
        "unmappedCountryCodes": set(),
        "missingIATA": [],
        "missingClosestCity": [],
        "missingClimatology": [],
        "slugCollisions": [],
    }
    current_continent: str | None = None
    current_country_code: str = ""
    current_country_name: str = ""

    # Reverse map for ISO-to-name when col B has the code.
    iso_to_country = ISO_TO_COUNTRY
    # English country name → ISO code, for back-fill when only col A has the
    # country name.
    name_to_iso = {v.lower(): k for k, v in iso_to_country.items()}

    for row_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
        report["rowsScanned"] += 1
        col_a = row[0]
        name_raw = row[4]

        # Header row: col A populated, no spot name in col E. Resolve to either
        # a continent (resets current country) or a country name (sets the
        # current country block).
        col_a_str = str(col_a).strip() if col_a else ""
        col_a_norm = col_a_str.lower()
        if col_a_str and not name_raw:
            if col_a_norm in CONTINENT_HEADERS:
                current_continent = CONTINENT_HEADERS[col_a_norm]
                current_country_code = ""
                current_country_name = ""
            elif col_a_norm in COUNTRY_NAME_TO_ENGLISH:
                current_country_name = COUNTRY_NAME_TO_ENGLISH[col_a_norm]
                current_country_code = name_to_iso.get(current_country_name.lower(), "")
            continue

        # Combined header+spot row: col A names the country AND col E has a
        # spot name. Reset current country to the col-A name.
        if col_a_str and col_a_norm in COUNTRY_NAME_TO_ENGLISH:
            current_country_name = COUNTRY_NAME_TO_ENGLISH[col_a_norm]
            current_country_code = name_to_iso.get(current_country_name.lower(), "")

        if not name_raw:
            continue
        name = str(name_raw).strip()
        if not name or name in ("Spot Windguru", "None") or name.lower() == "none":
            report["skippedNoName"] += 1
            continue

        lat = clean_coord(row[5], "lat")
        lon = clean_coord(row[6], "lon")
        if lat is None or lon is None:
            report["skippedBadCoords"].append({
                "row": row_idx, "name": name,
                "lat": str(row[5]), "lon": str(row[6])
            })
            continue

        # Country code is only populated on the first row of each country
        # block; carry it forward to subsequent rows. When col B is missing,
        # fall back to col A's country name (set above).
        row_cc = (row[1] or "").strip().upper() if row[1] else ""
        if row_cc:
            current_country_code = row_cc
            mapped = ISO_TO_COUNTRY.get(row_cc, "")
            if mapped:
                current_country_name = mapped
        country_code = current_country_code
        country_name = current_country_name or ISO_TO_COUNTRY.get(country_code, "")
        if country_code and country_code not in ISO_TO_COUNTRY:
            report["unmappedCountryCodes"].add(country_code)

        # Conditions: x markers in cols 7,8,9 → flat/chop/wave
        conditions = []
        if str(row[7] or "").strip(): conditions.append("flat")
        if str(row[8] or "").strip(): conditions.append("chop")
        if str(row[9] or "").strip(): conditions.append("wave")

        # Skill levels: x markers in cols 10,11,12 → beginner/intermediate/advanced
        skill_levels = []
        if str(row[10] or "").strip(): skill_levels.append("beginner")
        if str(row[11] or "").strip(): skill_levels.append("intermediate")
        if str(row[12] or "").strip(): skill_levels.append("advanced")

        references = str(row[13]).strip() if row[13] else None
        closest_city = str(row[14]).strip() if row[14] else None
        # row[15] = airport name (skipped — we use IATA), row[16] = airport code
        airport_iata = str(row[16] or "").strip().upper() if row[16] else ""

        # Hotels: 6 (name, code) pairs at cols 17/18, 19/20, 21/22, 23/24, 25/26, 27/28
        hotels: list[dict[str, str]] = []
        for hi, ci in [(17, 18), (19, 20), (21, 22), (23, 24), (25, 26), (27, 28)]:
            if row[hi] and row[ci] is not None:
                hotels.append({
                    "name": str(row[hi]).strip(),
                    "bookingCode": str(int(row[ci])) if isinstance(row[ci], (int, float)) else str(row[ci]).strip(),
                })

        # DB Spot ID (sparse, often missing)
        explicit_id = row[2]
        db_spot_id: int | None = None
        if isinstance(explicit_id, (int, float)) and not isinstance(explicit_id, bool):
            db_spot_id = int(explicit_id)

        if not airport_iata:
            report["missingIATA"].append({"row": row_idx, "name": name, "country": country_name})
        if not closest_city:
            report["missingClosestCity"].append({"row": row_idx, "name": name})

        spots.append({
            "rowIndex": row_idx,
            "sourceId": row_idx,
            "dbSpotId": db_spot_id,
            "name": name,
            "country": country_name,
            "countryCode": country_code,
            "continent": current_continent,
            "lat": lat,
            "lon": lon,
            "conditions": conditions,
            "skillLevels": skill_levels,
            "references": references,
            "closestCity": closest_city,
            "nearestAirport": airport_iata,
            "nearbyHotels": hotels,
        })

    wb.close()
    report["unmappedCountryCodes"] = sorted(report["unmappedCountryCodes"])
    return spots, report


def assign_slugs(spots: list[dict[str, Any]], report: dict[str, Any]) -> None:
    """Mutates each spot to add an `id` slug, deduping with country/row suffixes."""
    base_slugs: dict[str, list[dict[str, Any]]] = {}
    for s in spots:
        base_slugs.setdefault(slugify(s["name"]), []).append(s)

    for base, group in base_slugs.items():
        if len(group) == 1:
            group[0]["id"] = base
            continue
        # Try disambiguating by country code first.
        used: set[str] = set()
        for s in group:
            cc = (s["countryCode"] or "").lower() or "x"
            candidate = f"{base}-{cc}"
            if candidate in used:
                # Fall back to row index — guarantees uniqueness, ugly URL.
                candidate = f"{base}-{cc}-{s['rowIndex']}"
                report["slugCollisions"].append({
                    "slug": candidate, "name": s["name"],
                    "country": s["country"], "row": s["rowIndex"],
                })
            used.add(candidate)
            s["id"] = candidate


def merge_climatology(spots: list[dict[str, Any]], climatology: dict[str, Any], report: dict[str, Any]) -> None:
    """Mutates each spot to add bestMonths and meanKtsByMonth from climatology."""
    for s in spots:
        key = str(s["sourceId"])
        clim = climatology.get(key)
        if clim is None:
            report["missingClimatology"].append({"row": s["rowIndex"], "name": s["name"]})
            s["bestMonths"] = []
            s["meanKtsByMonth"] = None
            continue
        s["bestMonths"] = clim["bestMonths"]
        s["meanKtsByMonth"] = clim.get("meanKtsByMonth")


def emit_ts(spots: list[dict[str, Any]], xlsx_mtime: float) -> str:
    """Generate the spots-data.ts content. Imports types from @/types."""
    out: list[str] = []
    out.append("// AUTO-GENERATED by scripts/build_spots_data.py — do not edit by hand.")
    out.append(f"// Source: kitespots/Liste de Spots.xlsx (modified {date.fromtimestamp(xlsx_mtime).isoformat()})")
    out.append(f"// Climatology: kitespots/spot-climatology.json")
    out.append(f"// Generated: {date.today().isoformat()}")
    out.append("")
    out.append('import type { KiteSpot, KiteLocation } from "@/types";')
    out.append("")
    out.append("export const KITE_SPOTS: KiteSpot[] = [")
    for s in spots:
        out.append("  {")
        out.append(f"    id: {json.dumps(s['id'])},")
        out.append(f"    locationSlug: {json.dumps(s.get('closestCity') and slugify(s['closestCity']) or s['id'])},")
        out.append(f"    name: {json.dumps(s['name'])},")
        out.append(f"    country: {json.dumps(s['country'] or s.get('countryCode') or 'Unknown')},")
        out.append(f"    lat: {s['lat']},")
        out.append(f"    lon: {s['lon']},")
        out.append(f"    conditions: {json.dumps(s['conditions'])},")
        out.append(f"    skillLevels: {json.dumps(s['skillLevels'])},")
        out.append(f"    bestMonths: {json.dumps(s['bestMonths'])},")
        out.append(f"    nearestAirport: {json.dumps(s['nearestAirport'])},")
        if s.get("closestCity"):
            out.append(f"    closestCity: {json.dumps(s['closestCity'])},")
        if s.get("continent"):
            out.append(f"    continent: {json.dumps(s['continent'])},")
        if s.get("dbSpotId") is not None:
            out.append(f"    sourceId: {s['dbSpotId']},")
        if s.get("references"):
            out.append(f"    references: {json.dumps(s['references'])},")
        if s.get("nearbyHotels"):
            hotels_json = json.dumps(s["nearbyHotels"])
            out.append(f"    nearbyHotels: {hotels_json},")
        if s.get("meanKtsByMonth"):
            # meanKtsByMonth is mean daytime KNOTS — it belongs in
            # meanWindKtsByMonth. Writing it into kiteableHoursByMonth (hours/day
            # >= 15 kt) made the plausibility gate drop the windiest months.
            # Hours are estimated with the same empirical knots→hours curve as
            # scripts/fix_legacy_knots_climatology.mjs until
            # refresh_climatology_from_ts.py writes measured hours.
            kts = s["meanKtsByMonth"]
            hours = [estimate_kiteable_hours(v, s["lat"], i) for i, v in enumerate(kts)]
            out.append(f"    meanWindKtsByMonth: {json.dumps(kts)},")
            out.append(f"    kiteableHoursByMonth: {json.dumps(hours)},")
            out.append("    climatologyEstimated: true,")
        out.append("  },")
    out.append("];")
    out.append("")
    out.append("// KiteLocation: derived as one entry per closestCity. Falls back to spot.id")
    out.append("// when closestCity is missing. Description omitted (optional).")
    out.append("export const KITE_LOCATIONS: KiteLocation[] = [")
    by_loc: dict[str, list[dict[str, Any]]] = {}
    for s in spots:
        loc_slug = (s.get("closestCity") and slugify(s["closestCity"])) or s["id"]
        by_loc.setdefault(loc_slug, []).append(s)
    for loc_slug, group in sorted(by_loc.items()):
        leader = group[0]
        # Aggregate bestMonths across all spots in this location.
        all_months: set[int] = set()
        for s in group:
            all_months.update(s["bestMonths"])
        out.append("  {")
        out.append(f"    slug: {json.dumps(loc_slug)},")
        out.append(f"    name: {json.dumps(leader.get('closestCity') or leader['name'])},")
        out.append(f"    country: {json.dumps(leader['country'] or leader.get('countryCode') or 'Unknown')},")
        out.append(f"    lat: {leader['lat']},")
        out.append(f"    lon: {leader['lon']},")
        out.append(f"    nearestAirport: {json.dumps(leader['nearestAirport'])},")
        out.append(f"    bestMonths: {json.dumps(sorted(all_months))},")
        out.append("  },")
    out.append("];")
    out.append("")
    return "\n".join(out)


def main() -> int:
    parser = argparse.ArgumentParser()
    g = parser.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry", action="store_true", help="Write to .tmp/spots-data.ts")
    g.add_argument("--write", action="store_true", help="Back up existing, write to kite-app/")
    args = parser.parse_args()

    if not XLSX_PATH.exists():
        print(f"FATAL: XLSX not found at {XLSX_PATH}", file=sys.stderr)
        return 1
    if not CLIMATOLOGY_PATH.exists():
        print(f"FATAL: climatology not found at {CLIMATOLOGY_PATH}. Run enrich_best_months.py first.", file=sys.stderr)
        return 1

    spots, report = parse_xlsx(XLSX_PATH)
    print(f"Parsed {len(spots)} spots from XLSX")

    climatology = json.loads(CLIMATOLOGY_PATH.read_text())
    print(f"Loaded climatology for {len(climatology)} spots")

    assign_slugs(spots, report)
    merge_climatology(spots, climatology, report)

    xlsx_mtime = XLSX_PATH.stat().st_mtime
    ts_content = emit_ts(spots, xlsx_mtime)

    # Compact lists (one per line is verbose for short arrays).
    if args.dry:
        TMP_DIR.mkdir(exist_ok=True)
        out_path = TMP_DIR / "spots-data.ts"
    else:
        out_path = SPOTS_TS_PATH
        if out_path.exists():
            backup = out_path.with_name(f"spots-data.backup-{date.today().isoformat()}.ts")
            shutil.copy2(out_path, backup)
            print(f"Backed up existing → {backup.name}")

    ts_content, _missing = apply_overrides(ts_content)
    out_path.write_text(ts_content)
    print(f"Wrote {out_path}")

    REPORT_PATH.write_text(json.dumps(report, indent=2, default=str) + "\n")
    print(f"\nReport: {REPORT_PATH}")
    print(f"  spots: {len(spots)}")
    print(f"  bad coords: {len(report['skippedBadCoords'])}")
    print(f"  missing IATA: {len(report['missingIATA'])}")
    print(f"  missing closest city: {len(report['missingClosestCity'])}")
    print(f"  missing climatology: {len(report['missingClimatology'])}")
    print(f"  slug collisions: {len(report['slugCollisions'])}")
    print(f"  unmapped country codes: {report['unmappedCountryCodes']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
