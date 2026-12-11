#!/usr/bin/env python3
"""
Apply data/kitespots/catalog-overrides.json to src/lib/spots-data.ts.

Fixes that upstream sources (Notion export, XLSX, tier-A seeds) don't carry —
display-name corrections and spot id renames. Every catalog builder
calls apply_overrides() on its output before writing, so a rebuild can't
reintroduce a fixed typo. Run directly to apply to the current file:

  python3 scripts/apply_catalog_overrides.py --write   # rewrite spots-data.ts
  python3 scripts/apply_catalog_overrides.py --check   # exit 1 if not applied

Overrides (all keyed by spot id):
  idRenames  old id -> new id
  names      id -> display name
  merges     [{keep, drop: [...], bodyFrom?}] — the same place listed more
             than once. Dropped entries are removed; `bodyFrom` replaces the
             kept entry's data with a better entry's (e.g. correct
             coordinates) while keeping the kept slug. A missing
             destinationId is taken from a dropped entry.
  removals   [{id, redirectTo, reason}] — not a kite spot (or no longer
             listed). The entry is removed and its URL redirects to
             redirectTo; unlike a merge, the target never takes the
             removed entry's data or generated values.
  coordinates  id -> {lat, lon, source} — a sourced position fix.
  fields     id -> {field: value | null} — top-level field fixes (e.g.
             closestCity, nearestAirport). null removes the field, objects
             included. name has its own `names` map.
Every dropped or renamed id must also be in src/lib/spot-aliases.ts so old
URLs answer a 301 and stored ids keep resolving (spot-aliases.test.ts).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

KITE_APP = Path(__file__).resolve().parent.parent
OVERRIDES_PATH = KITE_APP / "data" / "kitespots" / "catalog-overrides.json"
SPOTS_TS = KITE_APP / "src" / "lib" / "spots-data.ts"
# Other generated files keyed by spot id. Their generators' sources aren't
# all in the repo, so renamed ids are rewritten here as well.
# adopt=True: a merged keeper takes the duplicate's entry (shore direction
# follows the coordinates). adopt=False: dropped entries are only removed —
# a duplicate's photo was never reviewed for the keeper's page.
ID_KEYED_FILES = [
    (KITE_APP / "src" / "lib" / "spot-images.generated.json", False),
    (KITE_APP / "src" / "lib" / "spot-directions.ts", True),
    (KITE_APP / "src" / "lib" / "spot-water-temps.generated.json", True),
]


def load_overrides(path: Path = OVERRIDES_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


ID_RE = re.compile(r'^\s*id:\s*"((?:[^"\\]|\\.)*)",', re.MULTILINE)
DEST_RE = re.compile(r'^([ \t]*)destinationId:\s*"[^"]*",[ \t]*\n', re.MULTILINE)


def spot_blocks(text: str) -> dict[str, tuple[int, int]]:
    """id -> (start, end) of each top-level object in KITE_SPOTS, including its
    trailing comma and newline. Brace matching skips string contents."""
    head = text.find("export const KITE_SPOTS")
    if head < 0:
        return {}
    i = text.index("[", text.index("=", head)) + 1
    out: dict[str, tuple[int, int]] = {}
    depth = 0
    start = -1
    quote = ""
    while i < len(text):
        c = text[i]
        if quote:
            if c == "\\":
                i += 2
                continue
            if c == quote:
                quote = ""
        elif c == "/" and text.startswith("//", i):
            i = text.find("\n", i)
            if i < 0:
                break
            continue
        elif c == "/" and text.startswith("/*", i):
            i = text.index("*/", i) + 2
            continue
        elif c in "\"'`":
            quote = c
        elif c == "{":
            if depth == 0:
                start = text.rfind("\n", 0, i) + 1
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                if end < len(text) and text[end] == ",":
                    end += 1
                if end < len(text) and text[end] == "\n":
                    end += 1
                m = ID_RE.search(text, start, end)
                if m:
                    # ids may be stored JSON-escaped ("ala\\u00e7ati-turkey").
                    out[json.loads('"' + m.group(1) + '"')] = (start, end)
        elif c == "]" and depth == 0:
            break
        i += 1
    return out


def _dest(block: str) -> str | None:
    m = re.search(r'destinationId:\s*"([^"]*)"', block)
    return m.group(1) if m else None


def _with_dest(block: str, dest: str) -> str:
    if _dest(block) is not None:
        return block
    m = ID_RE.search(block)
    eol = block.index("\n", m.end()) + 1
    indent = re.match(r"[ \t]*", block[m.start():]).group(0).lstrip("\n")
    return block[:eol] + f"{indent}destinationId: {json.dumps(dest)},\n" + block[eol:]


def apply_merges(ts_text: str, merges: list[dict]) -> tuple[str, list[str]]:
    missing: list[str] = []
    for m in merges:
        keep, drop, body_from = m["keep"], list(m.get("drop") or []), m.get("bodyFrom")
        blocks = spot_blocks(ts_text)
        if keep not in blocks:
            missing.append(keep)
            continue
        kept = ts_text[slice(*blocks[keep])]
        dropped = [ts_text[slice(*blocks[d])] for d in drop if d in blocks]
        if body_from and body_from in blocks and body_from != keep:
            src = ts_text[slice(*blocks[body_from])]
            idm = ID_RE.search(src)
            new = src[: idm.start(1)] + json.dumps(keep)[1:-1] + src[idm.end(1):]
            dest = _dest(kept)
            kept = _with_dest(new, dest) if dest else new
        if _dest(kept) is None and m.get("adopt", True):
            for d in dropped:
                if _dest(d):
                    kept = _with_dest(kept, _dest(d))
                    break
        # Rebuild: replace keep, then cut dropped blocks (last first).
        a, b = blocks[keep]
        ts_text = ts_text[:a] + kept + ts_text[b:]
        blocks = spot_blocks(ts_text)
        for d in sorted((x for x in drop if x in blocks and x != keep), key=lambda x: -blocks[x][0]):
            a, b = blocks[d]
            ts_text = ts_text[:a] + ts_text[b:]
    return ts_text, missing


def all_merges(overrides: dict) -> list[dict]:
    """Merges plus removals expressed as merges that never adopt data."""
    out = list(overrides.get("merges") or [])
    for r in overrides.get("removals") or []:
        out.append({"keep": r["redirectTo"], "drop": [r["id"]], "adopt": False})
    return out


def _field_span(block: str, field: str) -> tuple[int, int] | None:
    """(start, end) of a top-level `field: value,` line in a spot block,
    including a multi-line object value. Nested keys are skipped."""
    m = re.search(r'^(    )' + re.escape(field) + r':[ \t]*', block, re.MULTILINE)
    if not m:
        return None
    start, i = m.start(), m.end()
    if block[i] in "{[":
        depth, quote = 0, ""
        while i < len(block):
            c = block[i]
            if quote:
                if c == "\\":
                    i += 2
                    continue
                if c == quote:
                    quote = ""
            elif c in "\"'`":
                quote = c
            elif c in "{[":
                depth += 1
            elif c in "}]":
                depth -= 1
                if depth == 0:
                    break
            i += 1
    end = block.index("\n", i) + 1
    return start, end


def _ts_value(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def set_field(block: str, field: str, value) -> str:
    span = _field_span(block, field)
    if value is None:
        return block if span is None else block[:span[0]] + block[span[1]:]
    if isinstance(value, (dict, list)):
        raise ValueError(f"fields override for {field}: only scalar values (or null)")
    line = f"    {field}: {_ts_value(value)},\n"
    if span:
        return block[:span[0]] + line + block[span[1]:]
    m = ID_RE.search(block)
    eol = block.index("\n", m.end()) + 1
    return block[:eol] + line + block[eol:]


def apply_block_overrides(ts_text: str, overrides: dict) -> tuple[str, list[str]]:
    missing: list[str] = []
    edits: dict[str, list[tuple[str, object]]] = {}
    for spot_id, c in (overrides.get("coordinates") or {}).items():
        if not isinstance(c.get("lat"), (int, float)) or not isinstance(c.get("lon"), (int, float)):
            raise ValueError(f"coordinates {spot_id}: lat/lon must be numbers")
        if not str(c.get("source", "")).strip():
            raise ValueError(f"coordinates {spot_id}: a source is required")
        edits.setdefault(spot_id, []).extend([("lat", c["lat"]), ("lon", c["lon"])])
    for spot_id, f in (overrides.get("fields") or {}).items():
        for k, v in f.items():
            if k in ("id", "name", "lat", "lon"):
                raise ValueError(f"fields {spot_id}: {k} has its own override")
            edits.setdefault(spot_id, []).append((k, v))
    for spot_id, changes in edits.items():
        blocks = spot_blocks(ts_text)
        if spot_id not in blocks:
            missing.append(spot_id)
            continue
        a, b = blocks[spot_id]
        block = ts_text[a:b]
        for k, v in changes:
            if k in ("lat", "lon") and _field_span(block, k) is None:
                raise ValueError(f"coordinates {spot_id}: no {k} line to replace")
            block = set_field(block, k, v)
        ts_text = ts_text[:a] + block + ts_text[b:]
    return ts_text, missing


def apply_overrides(ts_text: str, overrides: dict | None = None) -> tuple[str, list[str]]:
    """Return (new_text, missing_ids). Idempotent."""
    overrides = overrides if overrides is not None else load_overrides()
    missing: list[str] = []
    for old, new in (overrides.get("idRenames") or {}).items():
        ts_text, n = re.subn(r'\bid:\s*' + re.escape(json.dumps(old)) + ',', f'id: {json.dumps(new)},', ts_text)
        if n == 0 and not re.search(r'\bid:\s*' + re.escape(json.dumps(new)) + ',', ts_text):
            missing.append(old)
    ts_text, merge_missing = apply_merges(ts_text, all_merges(overrides))
    missing += merge_missing
    ts_text, block_missing = apply_block_overrides(ts_text, overrides)
    missing += block_missing
    # Keep the header count ("// Spots: 736 (...)") true after merges.
    ts_text = re.sub(r"^(// Spots: )\d+", lambda m: m.group(1) + str(len(spot_blocks(ts_text))), ts_text, count=1, flags=re.M)
    for spot_id, name in (overrides.get("names") or {}).items():
        # id line, then the spot's own name line within the same object.
        pattern = re.compile(
            r'(\bid:\s*' + re.escape(json.dumps(spot_id)) + r',\n(?:(?!\n  \},?\n)[^\n]*\n)*?\s*name:\s*)"(?:[^"\\]|\\.)*"',
        )
        ts_text, n = pattern.subn(lambda m: m.group(1) + json.dumps(name, ensure_ascii=False), ts_text, count=1)
        if n == 0:
            missing.append(spot_id)
    return ts_text, missing


def rename_keys(text: str, overrides: dict | None = None, adopt: bool = True) -> str:
    """Rename `"old-id":` object keys in an id-keyed generated file."""
    overrides = overrides if overrides is not None else load_overrides()
    for old, new in (overrides.get("idRenames") or {}).items():
        text = text.replace(json.dumps(old) + ":", json.dumps(new) + ":")
    return merge_keys(text, all_merges(overrides), adopt)


KEY_LINE_RE = re.compile(r'^  ("(?:[^"\\]|\\.)*"): (.*)$')


def _merge_map(entries: list[list], merges: list[dict], adopt: bool = True) -> list[list]:
    """entries: ordered [key, value] pairs. The keeper takes bodyFrom's value
    (its data now comes from there), else a dropped entry's value when it has
    none; dropped keys are removed."""
    for m in merges:
        keys = [e[0] for e in entries]
        keep, drop, body_from = m["keep"], m.get("drop") or [], m.get("bodyFrom")
        donor = body_from if body_from in keys else next((d for d in drop if d in keys), None)
        if adopt and m.get("adopt", True) and donor and (donor == body_from or keep not in keys):
            value = entries[keys.index(donor)][1]
            if keep in keys:
                entries[keys.index(keep)][1] = value
            else:
                entries.insert(keys.index(donor), [keep, value])
        entries = [e for e in entries if e[0] not in drop or e[0] == keep]
    return entries


def merge_keys(text: str, merges: list[dict], adopt: bool = True) -> str:
    """Apply merges to an id-keyed generated file (JSON object, or a TS object
    literal with one `  "id": {...},` entry per line)."""
    if not merges:
        return text
    if text.lstrip().startswith("{"):
        data = json.loads(text)
        merged = _merge_map([[k, v] for k, v in data.items()], merges, adopt)
        return json.dumps(dict(merged), indent=2, ensure_ascii=False) + "\n"
    lines = text.split("\n")
    idx = [i for i, l in enumerate(lines) if KEY_LINE_RE.match(l)]
    if not idx:
        return text
    # Each entry owns the `  // ...` comment lines directly above it.
    first = idx[0]
    while first > 0 and lines[first - 1].startswith("  //"):
        first -= 1
    last = idx[-1]
    entries: list[list] = []
    pending: list[str] = []
    for line in lines[first:last + 1]:
        m = KEY_LINE_RE.match(line)
        if m:
            entries.append([json.loads(m.group(1)), (pending, m.group(2))])
            pending = []
        elif line.startswith("  //"):
            pending.append(line)
        else:
            raise ValueError(f"unexpected line inside the keyed object: {line!r}")
    merged = _merge_map(entries, merges, adopt)
    body: list[str] = []
    for k, (comments, rest) in merged:
        body += comments + [f"  {json.dumps(k, ensure_ascii=False)}: {rest}"]
    return "\n".join(lines[:first] + body + lines[last + 1:])


def main() -> int:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--write", action="store_true")
    g.add_argument("--check", action="store_true")
    args = ap.parse_args()
    before = SPOTS_TS.read_text(encoding="utf-8")
    after, missing = apply_overrides(before)
    if missing:
        print(f"override ids not found in spots-data.ts: {', '.join(missing)}", file=sys.stderr)
        return 1
    keyed = [(p, p.read_text(encoding="utf-8"), adopt) for p, adopt in ID_KEYED_FILES if p.exists()]
    keyed_after = [(p, t, rename_keys(t, adopt=adopt)) for p, t, adopt in keyed]
    if args.check:
        if after != before or any(t != a for _, t, a in keyed_after):
            print("spots-data.ts is missing catalog overrides; run --write", file=sys.stderr)
            return 1
        print("catalog overrides applied")
        return 0
    changed = False
    if after != before:
        SPOTS_TS.write_text(after, encoding="utf-8")
        changed = True
    for p, t, a in keyed_after:
        if a != t:
            p.write_text(a, encoding="utf-8")
            changed = True
    print("applied catalog overrides" if changed else "already applied")
    return 0


if __name__ == "__main__":
    sys.exit(main())
