#!/usr/bin/env python3
"""
Backfill the `Closest City` column in the Notion Spots Master List for
the 29 spots that were missing it. Mirrors the values just patched into
src/lib/spots-data.ts by scripts/patch_missing_spot_fields.py.

Why this is needed:
  - bestMonths is NOT a Notion column — it's preserved across runs by
    reading the existing spots-data.ts forward. The local patch is
    sufficient for that field.
  - closestCity IS a Notion column — without backfilling Notion, the
    next `npm run spots:from-notion` would re-empty closestCity for
    these 29 spots and we'd be back where we started.

Requires:
  kite-app/.env.local must define NOTION_TOKEN

Run from kite-app/:
  python3 scripts/backfill_notion_closest_city.py --dry   # preview
  python3 scripts/backfill_notion_closest_city.py         # apply
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
ENV_PATH = KITE_APP / ".env.local"

NOTION_API = "https://api.notion.com/v1"
NOTION_DB_ID = "a81c35a8-1611-4300-abf8-446e07d0b73a"
NOTION_VERSION = "2022-06-28"

# Same values as scripts/patch_missing_spot_fields.py — kept in sync by hand.
CLOSEST_CITY: dict[str, str] = {
    "sozopol-bulgaria": "Sozopol",
    "hanko-finland": "Hanko",
    "kos-greece": "Kos Town",
    "lanzarote": "Costa Teguise",
    "lefkada-vassiliki-greece": "Vassiliki",
    "liepaja-latvia": "Liepāja",
    "palanga-lithuania": "Palanga",
    "parnu-estonia": "Pärnu",
    "constanta-romania": "Constanța",
    "ulcinj-montenegro": "Ulcinj",
    "cape-verde-boa-vista": "Sal Rei",
    "cape-verde-sao-vicente": "Mindelo",
    "dakar-senegal": "Dakar",
    "dakhla-morocco": "Dakhla",
    "essaouira-morocco": "Essaouira",
    "luderitz-namibia": "Lüderitz",
    "reunion-island": "Saint-Pierre",
    "oahu-hawaii": "Kailua",
    "cebu-philippines": "Cebu City",
    "hokkaido-japan": "Sapporo",
    "jeju-south-korea": "Jeju City",
    "kyushu-fukuoka-japan": "Fukuoka",
    "lombok-indonesia": "Kuta (Lombok)",
    "palawan-philippines": "El Nido",
    "siargao-philippines": "General Luna",
    "tokyo-kanagawa-japan": "Zushi",
    "fiji-mamanuca": "Nadi",
    "french-polynesia-tahiti": "Papeete",
    "new-caledonia-noumea": "Nouméa",
}


def load_token() -> str:
    if not ENV_PATH.exists():
        sys.exit(f"FATAL: {ENV_PATH} missing — cannot load NOTION_TOKEN")
    for line in ENV_PATH.read_text().splitlines():
        if line.startswith("NOTION_TOKEN="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    sys.exit("FATAL: NOTION_TOKEN missing from kite-app/.env.local")


def notion_request(method: str, path: str, token: str, body: dict | None = None) -> dict:
    url = f"{NOTION_API}{path}"
    headers = {
        "Authorization": f"Bearer {token}",
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
    }
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                wait = (attempt + 1) * 5
                print(f"    429 — backing off {wait}s", file=sys.stderr)
                time.sleep(wait)
                continue
            err_body = e.read().decode("utf-8", errors="replace")
            sys.exit(f"FATAL Notion {method} {path} → {e.code}: {err_body}")
    sys.exit(f"FATAL Notion {method} {path} → exhausted retries")


def fetch_index(token: str) -> dict[str, str]:
    """Spot ID → Notion page ID, fetched once for the whole DB."""
    out: dict[str, str] = {}
    cursor: str | None = None
    page_count = 0
    while True:
        body: dict = {"page_size": 100}
        if cursor:
            body["start_cursor"] = cursor
        resp = notion_request("POST", f"/databases/{NOTION_DB_ID}/query", token, body)
        for p in resp.get("results", []):
            sid_prop = p.get("properties", {}).get("Spot ID", {})
            rich = sid_prop.get("rich_text", [])
            sid = "".join(t.get("plain_text", "") for t in rich)
            if sid:
                out[sid] = p["id"]
        page_count += 1
        if not resp.get("has_more"):
            break
        cursor = resp.get("next_cursor")
    print(f"  Indexed {len(out)} spots across {page_count} Notion page(s)")
    return out


def current_closest_city(token: str, page_id: str) -> str | None:
    """Read the current Closest City value to skip no-op writes."""
    resp = notion_request("GET", f"/pages/{page_id}", token)
    prop = resp.get("properties", {}).get("Closest City", {})
    rich = prop.get("rich_text", [])
    value = "".join(t.get("plain_text", "") for t in rich).strip()
    return value or None


def update_closest_city(token: str, page_id: str, city: str) -> None:
    body = {
        "properties": {
            "Closest City": {
                "rich_text": [{"type": "text", "text": {"content": city}}],
            }
        }
    }
    notion_request("PATCH", f"/pages/{page_id}", token, body)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="Show what would change, don't write")
    args = parser.parse_args()

    token = load_token()
    print("Fetching Notion page index…")
    index = fetch_index(token)

    missing_from_notion: list[str] = []
    already_correct: list[str] = []
    will_update: list[tuple[str, str, str | None]] = []  # (spot_id, new_city, old_city)

    print("\nChecking current values…")
    for spot_id, city in CLOSEST_CITY.items():
        page_id = index.get(spot_id)
        if not page_id:
            missing_from_notion.append(spot_id)
            continue
        existing = current_closest_city(token, page_id)
        if existing == city:
            already_correct.append(spot_id)
            continue
        will_update.append((spot_id, city, existing))

    print(f"\nSummary:")
    print(f"  Will update:        {len(will_update)}")
    print(f"  Already correct:    {len(already_correct)}")
    print(f"  Missing from Notion: {len(missing_from_notion)}")

    if will_update:
        print(f"\nUpdates:")
        for spot_id, new_city, old_city in will_update:
            old_str = f'"{old_city}"' if old_city else "(empty)"
            print(f'  {spot_id:<40} {old_str} → "{new_city}"')

    if missing_from_notion:
        print(f"\nSpots in PATCHES but not found in Notion (manual investigation):")
        for s in missing_from_notion:
            print(f"  ✖ {s}")

    if args.dry:
        print(f"\nDRY: no writes performed.")
        return 0

    if not will_update:
        print("\nNothing to update.")
        return 0

    print(f"\nApplying {len(will_update)} update(s)…")
    for spot_id, new_city, _old_city in will_update:
        page_id = index[spot_id]
        update_closest_city(token, page_id, new_city)
        print(f"  ✓ {spot_id} → \"{new_city}\"")
        time.sleep(0.35)  # polite rate-limit

    print(f"\nDone. Updated {len(will_update)} spot(s).")
    return 1 if missing_from_notion else 0


if __name__ == "__main__":
    sys.exit(main())
