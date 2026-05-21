#!/usr/bin/env python3
"""
Audit spots-data.ts for indirect airports (tiny island/regional IATAs that
Duffel cannot ticket) and propose patches: rewrite `nearestAirport` to a
commercial hub + populate the `transfer` block from Plan 03.2-01.

Modes (same shape as scripts/assign_destination_ids.py):
  python scripts/audit_indirect_airports.py --stats   # preview, no writes
  python scripts/audit_indirect_airports.py --dry     # write proposals JSON
  python scripts/audit_indirect_airports.py           # apply patches in-place

Apply path requires .tmp/transfer-audit-proposals.json (from --dry) AND
.tmp/transfer-audit-decisions.json (human-reviewed). Refuses to run without
the decisions file so we never auto-apply unreviewed proposals.

Source of truth for indirect IATA → hub mappings:
  scripts/audit_indirect_airports_overrides.json
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
OVERRIDES_PATH = SCRIPT_DIR / "audit_indirect_airports_overrides.json"
TMP_DIR = KITE_APP / ".tmp"
PROPOSALS_PATH = TMP_DIR / "transfer-audit-proposals.json"
DECISIONS_PATH = TMP_DIR / "transfer-audit-decisions.json"

KITE_SPOTS_HEADER = "export const KITE_SPOTS: KiteSpot[] = ["
KITE_SPOTS_FOOTER_PATTERN = re.compile(r"^\];", re.MULTILINE)

# Copied verbatim from scripts/assign_destination_ids.py — keep in sync if the
# spots-data.ts shape changes. Option (a) — factoring into _spots_data_io.py —
# would be cleaner but expands scope.
ID_RE = re.compile(r'id:\s*"([^"]+)"')
NAME_RE = re.compile(r'name:\s*"([^"]+)"')
COUNTRY_RE = re.compile(r'country:\s*"([^"]+)"')
LAT_RE = re.compile(r"lat:\s*(-?\d+(?:\.\d+)?)")
LON_RE = re.compile(r"lon:\s*(-?\d+(?:\.\d+)?)")
AIRPORT_RE = re.compile(r'nearestAirport:\s*"([^"]+)"')
TRANSFER_RE = re.compile(r"transfer:\s*\{")

# Hand-picked list of commercial hubs known to have Duffel inventory. Anything
# NOT in this set AND NOT in the curated overrides surfaces as `unknown_mapping`
# for review. Bias toward inclusion — false positives waste review time, false
# negatives leave blank prices in production.
MAJOR_HUBS = {
    # North America
    "JFK", "LGA", "EWR", "BOS", "DCA", "IAD", "MIA", "FLL", "MCO", "ATL",
    "ORD", "MDW", "DFW", "IAH", "DEN", "LAX", "SFO", "SEA", "YYZ", "YUL",
    "YVR", "MEX", "CUN", "PVR", "SJD", "PTY", "SJO", "ORF", "PHL", "PHX",
    "SAN", "LAS", "MSP", "DTW", "CLT", "BWI", "PDX", "TPA", "PBI", "GEG",
    "HNL", "OGG", "BRO", "TIJ", "LAP", "CZM", "SCT", "CHS",
    "YHZ", "YSC", "YZT", "YBL", "YCG", "YGR", "ZBF",
    # Caribbean / Central
    "BGI", "AUA", "CUR", "BON", "SDQ", "PUJ", "HAV", "MBJ", "NAS", "POS",
    "ANU", "SXM", "STT", "STX", "PLS", "GCM", "PTP", "FDF",
    "AXA", "EIS", "DOM", "GHB", "GGT", "GND", "POP", "RTB", "SJU", "BQN",
    "ADZ", "SKB", "TAB", "UVF", "SVD", "TRU", "CCC", "CMW", "SNU", "VRA",
    "HOG", "LIR", "MGA",
    # South America
    "GRU", "GIG", "EZE", "SCL", "LIM", "BOG", "CCS", "GYE", "BRC", "MVD",
    "FOR", "REC", "SSA", "MDQ", "ANF", "PMV", "BAQ", "CRD", "NAT", "FLN",
    "CPO", "MEC", "OES",
    # Europe
    "LHR", "LGW", "STN", "CDG", "ORY", "AMS", "FRA", "MUC", "ZRH", "BCN",
    "MAD", "LIS", "OPO", "FCO", "MXP", "VCE", "ATH", "IST", "SAW", "CPH",
    "ARN", "OSL", "HEL", "DUB", "BRU", "VIE", "PRG", "WAW", "BUD", "BER",
    "DUS", "HAM", "STR", "GVA", "MAN", "EDI", "BHX", "BFS", "LCY", "LTN",
    "AGP", "VLC", "BIO", "AGB", "BIQ", "TLS", "NCE", "MRS", "LYS", "BOD",
    "NAP", "BLQ", "PMO", "CTA", "CAG", "OLB", "BRI", "TRS", "TPS", "PSA",
    "GOA", "FAO", "BDS", "BRE", "BRS", "VRN", "FSC", "SUF", "GRO", "PMI",
    "RTM", "OST", "GWT", "GIB", "RLG", "SVG", "SNN", "NOC", "RIG", "BES",
    "LRH", "MPL", "PLQ", "SVD",
    "FNC", "PDL", "TFS", "TFN", "LPA", "FUE", "ACE", "SPC",
    "LIL", "BLL", "AAL", "GOT", "MMX", "GDN", "KRK", "POZ", "VNO", "RIX",
    "TLL", "ZAD", "SPU", "DBV", "PUY", "SOF", "OTP", "VAR", "BOJ",
    "TIA", "TGD", "TIV", "SKG", "RHO", "KGS", "CFU", "HER", "CHQ",
    # Africa
    "CMN", "RAK", "AGA", "DKR", "CPT", "JNB", "NBO", "CAI", "HRG", "RMF",
    "SID", "DJE", "TUN", "SSH", "MBA", "ZNZ", "DUR", "DSS", "LUD", "MRU",
    "RUN", "SEZ", "VNX",
    # Middle East
    "DXB", "AUH", "DOH", "RUH", "JED", "TLV", "AMM", "KWI", "BAH", "MCT",
    "BEY", "HFA", "RKT", "DMM",
    # Asia
    "BKK", "HKT", "DMK", "SIN", "KUL", "HKG", "PVG", "PEK", "ICN", "NRT",
    "HND", "MNL", "CEB", "KLO", "DPS", "CGK", "SUB", "BLR", "BOM", "DEL",
    "MAA", "CMB", "MLE", "TPE", "TSA", "OKA", "SGN", "HAN", "PNH", "REP",
    "USM", "KBV", "CNX", "HDY", "UTH", "RGN", "VTE", "LPQ", "KIX",
    "PHH", "KUA", "HAK", "FUK", "CJU", "CTS", "PUS", "USN", "TGG", "LOP",
    "TLE", "BTJ", "TRE", "CCK", "BWK", "BNK",
    # Oceania
    "SYD", "MEL", "BNE", "PER", "AKL", "NAN", "PPT", "ADL", "OOL", "CNS",
    "HBA", "DRW", "ZQN", "CHC", "WLG", "NOU", "VLI", "MZG",
    # Other long-tail commercial hubs
    "BJV", "ADB", "MID", "MYD", "YYJ", "YCD", "YMX", "YBG", "YAZ", "ANF",
    "LSP", "SPR", "LCA", "PDP",
}


def slice_kite_spots(content: str) -> tuple[int, int]:
    header_idx = content.find(KITE_SPOTS_HEADER)
    if header_idx < 0:
        raise RuntimeError("Could not locate KITE_SPOTS header in spots-data.ts")
    body_start = header_idx + len(KITE_SPOTS_HEADER)
    m = KITE_SPOTS_FOOTER_PATTERN.search(content, body_start)
    if not m:
        raise RuntimeError("Could not locate KITE_SPOTS closing `];`")
    return body_start, m.start()


def find_spot_blocks(content: str, lo: int, hi: int) -> list[tuple[int, int]]:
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


def parse_spot(block: str) -> dict | None:
    id_m = ID_RE.search(block)
    lat_m = LAT_RE.search(block)
    lon_m = LON_RE.search(block)
    if not (id_m and lat_m and lon_m):
        return None
    name_m = NAME_RE.search(block)
    country_m = COUNTRY_RE.search(block)
    airport_m = AIRPORT_RE.search(block)
    transfer_m = TRANSFER_RE.search(block)
    return {
        "id": id_m.group(1),
        "name": name_m.group(1) if name_m else None,
        "country": country_m.group(1) if country_m else None,
        "lat": float(lat_m.group(1)),
        "lon": float(lon_m.group(1)),
        "airport": airport_m.group(1).strip().upper() if airport_m else None,
        "has_transfer": transfer_m is not None,
    }


def load_overrides() -> dict[str, dict]:
    if not OVERRIDES_PATH.exists():
        print(f"FATAL: overrides JSON not found at {OVERRIDES_PATH}", file=sys.stderr)
        sys.exit(1)
    raw = json.loads(OVERRIDES_PATH.read_text())
    return {k: v for k, v in raw.items() if not k.startswith("_")}


def build_proposals(parsed: list[dict], overrides: dict[str, dict]) -> list[dict]:
    proposals: list[dict] = []
    for s in parsed:
        if s["has_transfer"]:
            # Idempotent: already patched, leave alone.
            continue
        iata = s["airport"]
        if not iata:
            continue
        if iata in overrides:
            ov = overrides[iata]
            notes_tpl = ov.get("notesTemplate", "")
            notes = notes_tpl.replace("{spot}", s["name"] or s["id"]) if notes_tpl else None
            transfer = {
                "fromAirport": ov["hub"],
                "mode": ov["mode"],
                "approxDurationHours": ov["approxDurationHours"],
            }
            if ov.get("approxCostUsd") is not None:
                transfer["approxCostUsd"] = ov["approxCostUsd"]
            if notes:
                transfer["notes"] = notes
            proposals.append({
                "spotId": s["id"],
                "spotName": s["name"],
                "country": s["country"],
                "currentAirport": iata,
                "proposedAirport": ov["hub"],
                "proposedTransfer": transfer,
                "source": "curated_override",
            })
        elif iata not in MAJOR_HUBS:
            proposals.append({
                "spotId": s["id"],
                "spotName": s["name"],
                "country": s["country"],
                "currentAirport": iata,
                "proposedAirport": None,
                "proposedTransfer": None,
                "source": "unknown_mapping",
            })
    proposals.sort(key=lambda p: p["spotId"])
    return proposals


def write_proposals(proposals: list[dict]) -> None:
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    by_category: dict[str, int] = defaultdict(int)
    for p in proposals:
        by_category[p["source"]] += 1
    payload = {
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(),
        "totalCandidates": len(proposals),
        "byCategory": dict(by_category),
        "proposals": proposals,
    }
    PROPOSALS_PATH.write_text(json.dumps(payload, indent=2) + "\n")
    print(f"DRY: wrote {PROPOSALS_PATH}")
    print(f"  totalCandidates: {len(proposals)}")
    for cat, n in sorted(by_category.items()):
        print(f"  {cat}: {n}")


def stats_summary(parsed: list[dict], proposals: list[dict]) -> None:
    by_category: dict[str, list[dict]] = defaultdict(list)
    for p in proposals:
        by_category[p["source"]].append(p)
    print(f"Total spots: {len(parsed)}")
    print(f"Spots already with transfer set: {sum(1 for s in parsed if s['has_transfer'])}")
    print(f"Candidates for audit: {len(proposals)}")
    for cat, items in sorted(by_category.items()):
        print(f"  {cat}: {len(items)}")
        by_iata: dict[str, int] = defaultdict(int)
        for p in items:
            by_iata[p["currentAirport"]] += 1
        for iata, n in sorted(by_iata.items(), key=lambda kv: -kv[1]):
            print(f"    {iata}: {n}")


def format_transfer_ts(transfer: dict, indent: str) -> str:
    """
    Render a transfer dict as a TypeScript object literal at the given indent.

    Produces (e.g., indent='    '):
        transfer: {
          fromAirport: "BGI",
          mode: "ferry",
          approxDurationHours: 1,
          approxCostUsd: 35,
          notes: "...",
        },
    """
    inner = indent + "  "
    parts = [f"{indent}transfer: {{"]
    parts.append(f'{inner}fromAirport: "{transfer["fromAirport"]}",')
    parts.append(f'{inner}mode: "{transfer["mode"]}",')
    dur = transfer["approxDurationHours"]
    if isinstance(dur, float) and dur.is_integer():
        dur = int(dur)
    parts.append(f"{inner}approxDurationHours: {dur},")
    if "approxCostUsd" in transfer:
        cost = transfer["approxCostUsd"]
        if isinstance(cost, float) and cost.is_integer():
            cost = int(cost)
        parts.append(f"{inner}approxCostUsd: {cost},")
    if "notes" in transfer:
        notes = transfer["notes"].replace('"', '\\"')
        parts.append(f'{inner}notes: "{notes}",')
    parts.append(f"{indent}}},")
    return "\n".join(parts)


def apply_patch_to_block(block: str, new_airport: str, transfer: dict) -> str:
    """
    Replace nearestAirport line + insert transfer block right after it.
    Mirrors replace_or_insert_dest_id() in assign_destination_ids.py.
    """
    airport_m = AIRPORT_RE.search(block)
    if not airport_m:
        return block
    line_start = block.rfind("\n", 0, airport_m.start()) + 1
    line_end = block.find("\n", airport_m.end())
    if line_end < 0:
        line_end = len(block)
    indent = ""
    for ch in block[line_start:]:
        if ch in " \t":
            indent += ch
        else:
            break
    new_airport_line = f'{indent}nearestAirport: "{new_airport}",'
    transfer_block = format_transfer_ts(transfer, indent)
    return (
        block[:line_start]
        + new_airport_line
        + "\n"
        + transfer_block
        + block[line_end:]
    )


def apply_decisions(content: str, parsed: list[dict], proposals: list[dict],
                    decisions: dict[str, object]) -> tuple[str, int, list[str]]:
    """
    Apply approved decisions to the file content. Returns (new_content, n_applied, warnings).
    Patches applied in reverse offset order to preserve positions.
    """
    # Map spotId → block offsets from parsed
    spot_offsets: dict[str, tuple[int, int]] = {}
    for s in parsed:
        if "start" in s and "end" in s:
            spot_offsets[s["id"]] = (s["start"], s["end"])

    # Map spotId → proposal
    by_id: dict[str, dict] = {p["spotId"]: p for p in proposals}

    updates: list[tuple[int, int, str]] = []
    warnings: list[str] = []
    n_applied = 0

    for spot_id, decision in decisions.items():
        if decision == "skip":
            continue
        if spot_id not in spot_offsets:
            warnings.append(f"spot {spot_id} in decisions but not found in spots-data.ts")
            continue
        proposal = by_id.get(spot_id)
        if decision == "apply":
            if not proposal:
                warnings.append(f"spot {spot_id} marked apply but no proposal exists")
                continue
            if not proposal.get("proposedAirport") or not proposal.get("proposedTransfer"):
                warnings.append(f"spot {spot_id} marked apply but proposal has no airport/transfer")
                continue
            new_airport = proposal["proposedAirport"]
            transfer = proposal["proposedTransfer"]
        elif isinstance(decision, dict):
            new_airport = decision.get("nearestAirport")
            transfer = decision.get("transfer")
            if not new_airport or not transfer:
                warnings.append(f"spot {spot_id} custom override missing nearestAirport or transfer")
                continue
        else:
            warnings.append(f"spot {spot_id} has unknown decision shape: {decision!r}")
            continue

        start, end = spot_offsets[spot_id]
        block = content[start:end]
        if TRANSFER_RE.search(block):
            warnings.append(f"spot {spot_id} already has transfer field — skipping (idempotent)")
            continue
        new_block = apply_patch_to_block(block, new_airport, transfer)
        if new_block == block:
            warnings.append(f"spot {spot_id} apply was a no-op (regex match failed?)")
            continue
        updates.append((start, end, new_block))
        n_applied += 1

    # Apply in reverse offset order
    updates.sort(key=lambda u: -u[0])
    new_content = content
    for start, end, new_block in updates:
        new_content = new_content[:start] + new_block + new_content[end:]
    return new_content, n_applied, warnings


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stats", action="store_true", help="Print summary without writing")
    parser.add_argument("--dry", action="store_true", help="Write proposals JSON to .tmp/")
    args = parser.parse_args()

    if not TS_PATH.exists():
        print(f"FATAL: spots-data.ts not found at {TS_PATH}", file=sys.stderr)
        return 1

    overrides = load_overrides()
    content = TS_PATH.read_text()
    lo, hi = slice_kite_spots(content)
    blocks = find_spot_blocks(content, lo, hi)

    parsed: list[dict] = []
    for start, end in blocks:
        block = content[start:end]
        spot = parse_spot(block)
        if spot is None:
            continue
        spot["start"] = start
        spot["end"] = end
        parsed.append(spot)

    proposals = build_proposals(parsed, overrides)

    if args.stats:
        stats_summary(parsed, proposals)
        return 0

    if args.dry:
        write_proposals(proposals)
        return 0

    # Apply mode — gated on decisions file
    if not PROPOSALS_PATH.exists():
        print(f"ERROR: {PROPOSALS_PATH} missing. Run with --dry first.", file=sys.stderr)
        return 2
    if not DECISIONS_PATH.exists():
        print(
            f"ERROR: write {DECISIONS_PATH} first (human review gate). "
            "Refusing to auto-apply unreviewed proposals.",
            file=sys.stderr,
        )
        return 2

    proposals_payload = json.loads(PROPOSALS_PATH.read_text())
    decisions_payload = json.loads(DECISIONS_PATH.read_text())
    decisions = decisions_payload.get("decisions", {})
    if not isinstance(decisions, dict) or not decisions:
        print(f"ERROR: {DECISIONS_PATH} has no `decisions` object.", file=sys.stderr)
        return 2

    new_content, n_applied, warnings = apply_decisions(
        content, parsed, proposals_payload["proposals"], decisions,
    )
    for w in warnings:
        print(f"  WARN: {w}", file=sys.stderr)
    if n_applied == 0:
        print("No patches applied.")
        return 0
    TS_PATH.write_text(new_content)
    print(f"Applied {n_applied} patches to {TS_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
