#!/usr/bin/env python3
"""
Apply data/kitespots/catalog-overrides.json to src/lib/spots-data.ts.

Fixes that upstream sources (Notion export, XLSX, tier-A seeds) don't carry —
display-name corrections and spot id renames. Every catalog builder
calls apply_overrides() on its output before writing, so a rebuild can't
reintroduce a fixed typo. Run directly to apply to the current file:

  python3 scripts/apply_catalog_overrides.py --write   # rewrite spots-data.ts
  python3 scripts/apply_catalog_overrides.py --check   # exit 1 if not applied

Only touches the `name:` line of the listed spots; climatology fields written
by refresh_climatology_from_ts.py are left alone.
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
ID_KEYED_FILES = [
    KITE_APP / "src" / "lib" / "spot-images.generated.json",
    KITE_APP / "src" / "lib" / "spot-directions.ts",
]


def load_overrides(path: Path = OVERRIDES_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def apply_overrides(ts_text: str, overrides: dict | None = None) -> tuple[str, list[str]]:
    """Return (new_text, missing_ids). Idempotent."""
    overrides = overrides if overrides is not None else load_overrides()
    missing: list[str] = []
    for old, new in (overrides.get("idRenames") or {}).items():
        ts_text, n = re.subn(r'\bid:\s*' + re.escape(json.dumps(old)) + ',', f'id: {json.dumps(new)},', ts_text)
        if n == 0 and not re.search(r'\bid:\s*' + re.escape(json.dumps(new)) + ',', ts_text):
            missing.append(old)
    for spot_id, name in (overrides.get("names") or {}).items():
        # id line, then the spot's own name line within the same object.
        pattern = re.compile(
            r'(\bid:\s*' + re.escape(json.dumps(spot_id)) + r',\n(?:(?!\n  \},?\n)[^\n]*\n)*?\s*name:\s*)"(?:[^"\\]|\\.)*"',
        )
        ts_text, n = pattern.subn(lambda m: m.group(1) + json.dumps(name, ensure_ascii=False), ts_text, count=1)
        if n == 0:
            missing.append(spot_id)
    return ts_text, missing


def rename_keys(text: str, overrides: dict | None = None) -> str:
    """Rename `"old-id":` object keys in an id-keyed generated file."""
    overrides = overrides if overrides is not None else load_overrides()
    for old, new in (overrides.get("idRenames") or {}).items():
        text = text.replace(json.dumps(old) + ":", json.dumps(new) + ":")
    return text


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
    keyed = [(p, p.read_text(encoding="utf-8")) for p in ID_KEYED_FILES if p.exists()]
    keyed_after = [(p, t, rename_keys(t)) for p, t in keyed]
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
