#!/usr/bin/env python3
"""
Build kite-app/src/lib/airports.generated.json from OurAirports open data.

Filters to bookable passenger airports:
  - 3-letter IATA code present
  - scheduled_service = yes
  - type in large_airport / medium_airport / small_airport

Small airports with scheduled service are included so regional origins
(e.g. some Caribbean / island fields) aren't dropped.

Idempotent: rerun any time; only regenerates when source data changes.

Run:
  python3 scripts/build_airports.py --dry     # writes to .tmp/
  python3 scripts/build_airports.py --write   # writes src/lib/airports.generated.json
  python3 scripts/build_airports.py --write --refresh  # re-download CSVs first
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
DATA_DIR = KITE_APP / "data" / "airports"
OUT_PATH = KITE_APP / "src" / "lib" / "airports.generated.json"
TMP_DIR = KITE_APP / ".tmp"
TMP_OUT = TMP_DIR / "airports.generated.json"
REPORT_PATH = SCRIPT_DIR / "airports-build-report.json"

AIRPORTS_URL = (
    "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv"
)
COUNTRIES_URL = (
    "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/countries.csv"
)

ALLOWED_TYPES = {"large_airport", "medium_airport", "small_airport"}

# Prefer these when OurAirports has duplicate IATA rows (rare but real).
# First match after sorting by type priority wins.
TYPE_PRIORITY = {"large_airport": 0, "medium_airport": 1, "small_airport": 2}

# Display overrides for country names that OurAirports labels awkwardly
# relative to the rest of the kite-app UI (USA / UK conventions).
COUNTRY_DISPLAY: dict[str, str] = {
    "US": "USA",
    "GB": "UK",
    "KR": "South Korea",
    "RU": "Russia",
    "TW": "Taiwan",
    "VN": "Vietnam",
    "CZ": "Czech Republic",
    "AE": "UAE",
    "HK": "Hong Kong",
    "MO": "Macao",
}

# ISO 3166-1 alpha-2 → ISO 4217. Covers essentially every country that appears
# in OurAirports with a scheduled IATA airport. Unknown codes fall back to EUR
# only as a last resort (recorded in the build report).
ISO_CURRENCY: dict[str, str] = {
    "AD": "EUR", "AE": "AED", "AF": "AFN", "AG": "XCD", "AI": "XCD", "AL": "ALL",
    "AM": "AMD", "AO": "AOA", "AR": "ARS", "AS": "USD", "AT": "EUR", "AU": "AUD",
    "AW": "AWG", "AZ": "AZN", "BA": "BAM", "BB": "BBD", "BD": "BDT", "BE": "EUR",
    "BF": "XOF", "BG": "BGN", "BH": "BHD", "BI": "BIF", "BJ": "XOF", "BL": "EUR",
    "BM": "BMD", "BN": "BND", "BO": "BOB", "BQ": "USD", "BR": "BRL", "BS": "BSD",
    "BT": "BTN", "BW": "BWP", "BY": "BYN", "BZ": "BZD", "CA": "CAD", "CC": "AUD",
    "CD": "CDF", "CF": "XAF", "CG": "XAF", "CH": "CHF", "CI": "XOF", "CK": "NZD",
    "CL": "CLP", "CM": "XAF", "CN": "CNY", "CO": "COP", "CR": "CRC", "CU": "CUP",
    "CV": "CVE", "CW": "ANG", "CX": "AUD", "CY": "EUR", "CZ": "CZK", "DE": "EUR",
    "DJ": "DJF", "DK": "DKK", "DM": "XCD", "DO": "DOP", "DZ": "DZD", "EC": "USD",
    "EE": "EUR", "EG": "EGP", "EH": "MAD", "ER": "ERN", "ES": "EUR", "ET": "ETB",
    "FI": "EUR", "FJ": "FJD", "FK": "FKP", "FM": "USD", "FO": "DKK", "FR": "EUR",
    "GA": "XAF", "GB": "GBP", "GD": "XCD", "GE": "GEL", "GF": "EUR", "GG": "GBP",
    "GH": "GHS", "GI": "GIP", "GL": "DKK", "GM": "GMD", "GN": "GNF", "GP": "EUR",
    "GQ": "XAF", "GR": "EUR", "GT": "GTQ", "GU": "USD", "GW": "XOF", "GY": "GYD",
    "HK": "HKD", "HN": "HNL", "HR": "EUR", "HT": "HTG", "HU": "HUF", "ID": "IDR",
    "IE": "EUR", "IL": "ILS", "IM": "GBP", "IN": "INR", "IO": "USD", "IQ": "IQD",
    "IR": "IRR", "IS": "ISK", "IT": "EUR", "JE": "GBP", "JM": "JMD", "JO": "JOD",
    "JP": "JPY", "KE": "KES", "KG": "KGS", "KH": "KHR", "KI": "AUD", "KM": "KMF",
    "KN": "XCD", "KP": "KPW", "KR": "KRW", "KW": "KWD", "KY": "KYD", "KZ": "KZT",
    "LA": "LAK", "LB": "LBP", "LC": "XCD", "LI": "CHF", "LK": "LKR", "LR": "LRD",
    "LS": "LSL", "LT": "EUR", "LU": "EUR", "LV": "EUR", "LY": "LYD", "MA": "MAD",
    "MC": "EUR", "MD": "MDL", "ME": "EUR", "MF": "EUR", "MG": "MGA", "MH": "USD",
    "MK": "MKD", "ML": "XOF", "MM": "MMK", "MN": "MNT", "MO": "MOP", "MP": "USD",
    "MQ": "EUR", "MR": "MRU", "MS": "XCD", "MT": "EUR", "MU": "MUR", "MV": "MVR",
    "MW": "MWK", "MX": "MXN", "MY": "MYR", "MZ": "MZN", "NA": "NAD", "NC": "XPF",
    "NE": "XOF", "NF": "AUD", "NG": "NGN", "NI": "NIO", "NL": "EUR", "NO": "NOK",
    "NP": "NPR", "NR": "AUD", "NU": "NZD", "NZ": "NZD", "OM": "OMR", "PA": "USD",
    "PE": "PEN", "PF": "XPF", "PG": "PGK", "PH": "PHP", "PK": "PKR", "PL": "PLN",
    "PM": "EUR", "PR": "USD", "PS": "ILS", "PT": "EUR", "PW": "USD", "PY": "PYG",
    "QA": "QAR", "RE": "EUR", "RO": "RON", "RS": "RSD", "RU": "RUB", "RW": "RWF",
    "SA": "SAR", "SB": "SBD", "SC": "SCR", "SD": "SDG", "SE": "SEK", "SG": "SGD",
    "SH": "SHP", "SI": "EUR", "SJ": "NOK", "SK": "EUR", "SL": "SLE", "SM": "EUR",
    "SN": "XOF", "SO": "SOS", "SR": "SRD", "SS": "SSP", "ST": "STN", "SV": "USD",
    "SX": "ANG", "SY": "SYP", "SZ": "SZL", "TC": "USD", "TD": "XAF", "TG": "XOF",
    "TH": "THB", "TJ": "TJS", "TK": "NZD", "TL": "USD", "TM": "TMT", "TN": "TND",
    "TO": "TOP", "TR": "TRY", "TT": "TTD", "TV": "AUD", "TW": "TWD", "TZ": "TZS",
    "UA": "UAH", "UG": "UGX", "US": "USD", "UY": "UYU", "UZ": "UZS", "VA": "EUR",
    "VC": "XCD", "VE": "VES", "VG": "USD", "VI": "USD", "VN": "VND", "VU": "VUV",
    "WF": "XPF", "WS": "WST", "XK": "EUR", "YE": "YER", "YT": "EUR", "ZA": "ZAR",
    "ZM": "ZMW", "ZW": "ZWL",
}


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"  downloading {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "kite-app-airports-build/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        dest.write_bytes(resp.read())
    print(f"  wrote {dest} ({dest.stat().st_size:,} bytes)")


def ensure_sources(refresh: bool) -> tuple[Path, Path]:
    airports_csv = DATA_DIR / "airports.csv"
    countries_csv = DATA_DIR / "countries.csv"
    if refresh or not airports_csv.exists():
        download(AIRPORTS_URL, airports_csv)
    if refresh or not countries_csv.exists():
        download(COUNTRIES_URL, countries_csv)
    return airports_csv, countries_csv


def load_countries(path: Path) -> dict[str, str]:
    """iso_country → English country name."""
    out: dict[str, str] = {}
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            code = (row.get("code") or "").strip().upper()
            name = (row.get("name") or "").strip()
            if code and name:
                out[code] = COUNTRY_DISPLAY.get(code, name)
    return out


def clean_airport_name(name: str) -> str:
    """Strip common suffixes so the autocomplete row stays short."""
    n = name.strip()
    for suffix in (
        " International Airport",
        " International",
        " Airport",
        " Airfield",
        " Aerodrome",
    ):
        if n.endswith(suffix):
            n = n[: -len(suffix)].rstrip()
    return n or name.strip()


def build(airports_csv: Path, countries_csv: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    countries = load_countries(countries_csv)
    by_iata: dict[str, dict[str, Any]] = {}
    skipped = {
        "no_iata": 0,
        "bad_iata": 0,
        "no_schedule": 0,
        "bad_type": 0,
        "no_coords": 0,
        "duplicate": 0,
    }

    with airports_csv.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            iata = (row.get("iata_code") or "").strip().upper()
            if not iata:
                skipped["no_iata"] += 1
                continue
            if len(iata) != 3 or not iata.isalpha():
                skipped["bad_iata"] += 1
                continue
            if (row.get("scheduled_service") or "").strip().lower() != "yes":
                skipped["no_schedule"] += 1
                continue
            atype = (row.get("type") or "").strip()
            if atype not in ALLOWED_TYPES:
                skipped["bad_type"] += 1
                continue
            try:
                lat = float(row["latitude_deg"])
                lon = float(row["longitude_deg"])
            except (KeyError, TypeError, ValueError):
                skipped["no_coords"] += 1
                continue

            iso = (row.get("iso_country") or "").strip().upper()
            city = (row.get("municipality") or "").strip() or clean_airport_name(
                row.get("name") or iata
            )
            country = countries.get(iso, iso or "Unknown")
            currency = ISO_CURRENCY.get(iso, "EUR")
            entry = {
                "iata": iata,
                "city": city,
                "country": country,
                "name": clean_airport_name(row.get("name") or iata),
                "lat": round(lat, 4),
                "lon": round(lon, 4),
                "isoCountry": iso,
                "currency": currency,
                "type": atype,
            }

            existing = by_iata.get(iata)
            if existing is None:
                by_iata[iata] = entry
            else:
                skipped["duplicate"] += 1
                # Keep the higher-priority type (large > medium > small).
                if TYPE_PRIORITY.get(atype, 9) < TYPE_PRIORITY.get(existing["type"], 9):
                    by_iata[iata] = entry

    # Drop the internal type field from the public payload — clients don't need it.
    airports = []
    currency_fallback = 0
    for iata in sorted(by_iata.keys()):
        e = by_iata[iata]
        if e["isoCountry"] and e["isoCountry"] not in ISO_CURRENCY:
            currency_fallback += 1
        airports.append(
            {
                "iata": e["iata"],
                "city": e["city"],
                "country": e["country"],
                "name": e["name"],
                "lat": e["lat"],
                "lon": e["lon"],
                "isoCountry": e["isoCountry"],
                "currency": e["currency"],
            }
        )

    report = {
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "sourceDate": date.today().isoformat(),
        "count": len(airports),
        "skipped": skipped,
        "currencyFallbackCount": currency_fallback,
        "sample": {
            "YQB": by_iata.get("YQB"),
            "YWG": by_iata.get("YWG"),
            "YUL": by_iata.get("YUL"),
            "NAN": by_iata.get("NAN"),
        },
    }
    return airports, report


def write_output(airports: list[dict[str, Any]], report: dict[str, Any], write: bool) -> Path:
    payload = {
        "generatedAt": report["builtAt"],
        "source": "OurAirports (davidmegginson/ourairports-data)",
        "filter": "scheduled_service=yes, type in large|medium|small, valid IATA",
        "count": len(airports),
        "airports": airports,
    }
    dest = OUT_PATH if write else TMP_OUT
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return dest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry", action="store_true", help="Write to .tmp/ instead of src/lib/")
    parser.add_argument("--write", action="store_true", help="Write src/lib/airports.generated.json")
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Re-download OurAirports CSVs even if cached under data/airports/",
    )
    args = parser.parse_args()
    if not args.dry and not args.write:
        print("Pass --dry or --write", file=sys.stderr)
        return 2

    print("Building airports.generated.json from OurAirports…")
    airports_csv, countries_csv = ensure_sources(args.refresh)
    airports, report = build(airports_csv, countries_csv)
    dest = write_output(airports, report, write=args.write)

    print(f"  airports: {report['count']}")
    print(f"  skipped:  {report['skipped']}")
    for code in ("YQB", "YWG", "YUL"):
        sample = report["sample"].get(code)
        if sample:
            print(f"  {code}: {sample['city']}, {sample['country']} — {sample['name']}")
        else:
            print(f"  {code}: MISSING (unexpected)")
    print(f"  wrote {dest}")
    print(f"  report {REPORT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
