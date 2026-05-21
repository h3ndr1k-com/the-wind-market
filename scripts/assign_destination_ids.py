#!/usr/bin/env python3
"""
Assign destinationId to every spot in src/lib/spots-data.ts by clustering
spots that share a nearestAirport AND are within 120km of each other
(single-linkage clustering via Union-Find, haversine distance).

Result: /deals can aggregate one card per destination instead of one per
individual spot (e.g. Fisherman's Hut + Boca Grandi both fly to AUA and
are <40km apart -> same destinationId).

Naming:
  - Single-cluster airport -> destinationId = airport code (lowercase),
    e.g. "ord", "aua".
  - Multi-cluster airport -> destinationId = "{airport}_{idx}", e.g.
    "lis_0", "lis_1".
  - Manual override wins: if ANY spot in a cluster already has a
    destinationId set, every spot in that cluster adopts that value.
  - Spots without a nearestAirport are skipped with a warning.

Run (from kite-app/):
  python scripts/assign_destination_ids.py --stats   # preview, no writes
  python scripts/assign_destination_ids.py --dry     # write to .tmp
  python scripts/assign_destination_ids.py           # write in-place
"""

from __future__ import annotations

import argparse
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
KITE_APP = SCRIPT_DIR.parent
TS_PATH = KITE_APP / "src" / "lib" / "spots-data.ts"
DRY_OUT_PATH = KITE_APP / ".tmp" / "spots-data.destinations.ts"

CLUSTER_RADIUS_KM = 120.0

KITE_SPOTS_HEADER = "export const KITE_SPOTS: KiteSpot[] = ["
KITE_SPOTS_FOOTER_PATTERN = re.compile(r"^\];", re.MULTILINE)

ID_RE = re.compile(r'id:\s*"([^"]+)"')
LAT_RE = re.compile(r"lat:\s*(-?\d+(?:\.\d+)?)")
LON_RE = re.compile(r"lon:\s*(-?\d+(?:\.\d+)?)")
AIRPORT_RE = re.compile(r'nearestAirport:\s*"([^"]+)"')
DEST_ID_RE = re.compile(r'destinationId:\s*"([^"]+)"')


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return 2 * R * math.asin(math.sqrt(a))


class UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1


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
    airport_m = AIRPORT_RE.search(block)
    dest_m = DEST_ID_RE.search(block)
    return {
        "id": id_m.group(1),
        "lat": float(lat_m.group(1)),
        "lon": float(lon_m.group(1)),
        "airport": airport_m.group(1).strip().upper() if airport_m else None,
        "manual_dest": dest_m.group(1) if dest_m else None,
    }


def cluster_spots(spots: list[dict]) -> dict[str, str]:
    """
    Returns {spot_id: destinationId}. Spots without an airport are skipped.
    """
    indexed = [s for s in spots if s["airport"]]
    by_airport: dict[str, list[int]] = defaultdict(list)
    for idx, s in enumerate(indexed):
        by_airport[s["airport"]].append(idx)

    uf = UnionFind(len(indexed))

    for airport, indices in by_airport.items():
        # Union all pairs within CLUSTER_RADIUS_KM.
        n = len(indices)
        for i in range(n):
            for j in range(i + 1, n):
                a, b = indices[i], indices[j]
                d = haversine_km(
                    indexed[a]["lat"], indexed[a]["lon"],
                    indexed[b]["lat"], indexed[b]["lon"],
                )
                if d <= CLUSTER_RADIUS_KM:
                    uf.union(a, b)

    # Group by (airport, root).
    clusters_by_airport: dict[str, dict[int, list[int]]] = defaultdict(lambda: defaultdict(list))
    for airport, indices in by_airport.items():
        for i in indices:
            root = uf.find(i)
            clusters_by_airport[airport][root].append(i)

    assignments: dict[str, str] = {}
    for airport, clusters in clusters_by_airport.items():
        cluster_list = list(clusters.values())
        single = len(cluster_list) == 1
        # Sort clusters for deterministic indexing (by min spot id).
        cluster_list.sort(key=lambda c: min(indexed[i]["id"] for i in c))
        for idx, cluster in enumerate(cluster_list):
            # Manual override: if any spot in this cluster already has one, use it.
            manual = None
            for i in cluster:
                if indexed[i]["manual_dest"]:
                    manual = indexed[i]["manual_dest"]
                    break
            if manual:
                dest_id = manual
            elif single:
                dest_id = airport.lower()
            else:
                dest_id = f"{airport.lower()}_{idx}"
            for i in cluster:
                assignments[indexed[i]["id"]] = dest_id

    return assignments


def replace_or_insert_dest_id(block: str, dest_id: str) -> str:
    new_field = f'destinationId: "{dest_id}"'
    if DEST_ID_RE.search(block):
        return DEST_ID_RE.sub(new_field, block, count=1)

    # Insert immediately after nearestAirport line if present, else before closing brace.
    airport_m = AIRPORT_RE.search(block)
    if airport_m:
        # Find end of the line containing nearestAirport.
        line_end = block.find("\n", airport_m.end())
        if line_end < 0:
            line_end = len(block)
        # Indent of the airport line.
        line_start = block.rfind("\n", 0, airport_m.start()) + 1
        indent = ""
        for ch in block[line_start:]:
            if ch in " \t":
                indent += ch
            else:
                break
        return block[:line_end] + f"\n{indent}{new_field}," + block[line_end:]

    # Fallback: insert before closing brace.
    close_idx = block.rfind("}")
    if close_idx < 0:
        return block
    line_start = block.rfind("\n", 0, close_idx) + 1
    close_indent = block[line_start:close_idx]
    inner_indent = close_indent + "  "
    insertion = f"{inner_indent}{new_field},\n"
    return block[:line_start] + insertion + block[line_start:]


def print_stats(parsed: list[dict], assignments: dict[str, str]) -> None:
    total = len(parsed)
    with_airport = sum(1 for s in parsed if s["airport"])
    without_airport = total - with_airport
    manual_overrides = sum(1 for s in parsed if s["manual_dest"])

    by_dest: dict[str, list[str]] = defaultdict(list)
    for s in parsed:
        d = assignments.get(s["id"])
        if d:
            by_dest[d].append(s["id"])

    total_dests = len(by_dest)
    multi_spot = {d: ids for d, ids in by_dest.items() if len(ids) > 1}

    print(f"Total spots processed: {total}")
    print(f"Spots with nearestAirport: {with_airport}")
    print(f"Spots without nearestAirport (skipped): {without_airport}")
    print(f"Manual destinationId overrides found: {manual_overrides}")
    print(f"Total destinations: {total_dests}")
    print(f"Multi-spot clusters: {len(multi_spot)}")
    print()
    print("Biggest clusters:")
    for d, ids in sorted(by_dest.items(), key=lambda kv: -len(kv[1]))[:15]:
        print(f"  {d:<20} ({len(ids)}): {', '.join(sorted(ids))}")

    if without_airport:
        print()
        print("Spots without nearestAirport:")
        for s in parsed:
            if not s["airport"]:
                print(f"  {s['id']}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="Write to .tmp/spots-data.destinations.ts")
    parser.add_argument("--stats", action="store_true", help="Print summary without writing")
    args = parser.parse_args()

    if not TS_PATH.exists():
        print(f"FATAL: spots-data.ts not found at {TS_PATH}", file=sys.stderr)
        return 1

    content = TS_PATH.read_text()
    lo, hi = slice_kite_spots(content)
    blocks = find_spot_blocks(content, lo, hi)
    print(f"Found {len(blocks)} spot blocks in KITE_SPOTS")

    parsed: list[dict] = []
    for start, end in blocks:
        block = content[start:end]
        spot = parse_spot(block)
        if spot is None:
            print(f"  SKIP unparsable block at offset {start}", file=sys.stderr)
            continue
        spot["start"] = start
        spot["end"] = end
        parsed.append(spot)

    for s in parsed:
        if not s["airport"]:
            print(f"  WARN: spot {s['id']} has no nearestAirport — skipping", file=sys.stderr)

    assignments = cluster_spots(parsed)

    if args.stats:
        print_stats(parsed, assignments)
        return 0

    # Apply updates in reverse order to preserve offsets.
    updates: dict[tuple[int, int], str] = {}
    for s in parsed:
        dest_id = assignments.get(s["id"])
        if not dest_id:
            continue
        block = content[s["start"]:s["end"]]
        new_block = replace_or_insert_dest_id(block, dest_id)
        if new_block != block:
            updates[(s["start"], s["end"])] = new_block

    if not updates:
        print("No updates to write.")
        return 0

    new_content = content
    for (start, end), new_block in sorted(updates.items(), key=lambda kv: -kv[0][0]):
        new_content = new_content[:start] + new_block + new_content[end:]

    if args.dry:
        DRY_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        DRY_OUT_PATH.write_text(new_content)
        print(f"DRY: wrote {DRY_OUT_PATH}")
    else:
        TS_PATH.write_text(new_content)
        print(f"Wrote {TS_PATH}")

    print_stats(parsed, assignments)
    return 0


if __name__ == "__main__":
    sys.exit(main())
