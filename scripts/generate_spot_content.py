#!/usr/bin/env python3
"""
Generate data-grounded editorial prose for kite spots.

The moat is grounding: every overview is written from THIS spot's real fields
(best months, kiteable-hours climatology, water type, skill suitability,
nearest airport). Generic prose gets penalised by Google; data-specific prose
doesn't, and competitors don't have our climatology.

Pipeline (mirrors the spots:dry / spots:build staging convention):

  1. python scripts/generate_spot_content.py --dry            # PAID: calls the
       Anthropic API and writes .tmp/spot-content.review.json (with the grounding
       facts inlined so you can verify the numbers are real).
  2. eyeball .tmp/spot-content.review.json
  3. python scripts/generate_spot_content.py --promote        # FREE: copies the
       review file into src/lib/spot-content.generated.json (strips _grounding).

Flags:
  --dry                 Generate + write the review file (this is the paid step).
  --promote             Copy review file -> committed generated.json. No API calls.
  --ids a,b,c           Only these spot ids.
  --limit N             Only the first N (after id filter); handy for smoke tests.
  --force               Regenerate even if the dataHash is unchanged.
  --model MODEL         Override the model (default: claude-sonnet-4-6).

dataHash = sha256 of the grounding inputs + PROMPT_VERSION. A spot is skipped
when its hash matches the existing entry, so re-runs only spend tokens on spots
whose data (or the prompt) actually changed. Bump PROMPT_VERSION to force a
full regen after editing the prompt.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

KITE_APP = Path(__file__).resolve().parent.parent
SPOTS_TS = KITE_APP / "src" / "lib" / "spots-data.ts"
REVIEW_FILE = KITE_APP.parent / ".tmp" / "spot-content.review.json"
GENERATED_FILE = KITE_APP / "src" / "lib" / "spot-content.generated.json"

DEFAULT_MODEL = "claude-sonnet-4-6"
PROMPT_VERSION = "v1"
MAX_TOKENS = 600

MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]

SYSTEM_PROMPT = (
    "You write factual, specific destination overviews for a kitesurfing "
    "travel site. You are given a spot's real data. Write 150-250 words of "
    "flowing prose (2 short paragraphs, separated by a blank line, no headings, "
    "no markdown, no lists). Ground every claim in the data provided: name the "
    "best-wind months, describe the seasonal pattern implied by the kiteable-"
    "hours figures, the water type and who it suits by skill level, and the "
    "nearest airport for travel. Do NOT invent facts not implied by the data "
    "(no specific temperatures, prices, schools, or local landmarks you weren't "
    "given). Vary sentence structure and openings so spots don't read from a "
    "template. Write in an informed, neutral third-person voice — not marketing "
    "copy, no superlatives like 'paradise' or 'world-class'."
)


def unescape_unicode(s: str) -> str:
    return re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m.group(1), 16)), s)


def extract_spot_objects(ts: str) -> list[str]:
    """Return the raw text of each top-level {...} object in the KITE_SPOTS array."""
    start = ts.index("export const KITE_SPOTS")
    arr_start = ts.index("[", start)
    # KITE_SPOTS ends where KITE_LOCATIONS (or end of file) begins.
    loc = ts.find("export const KITE_LOCATIONS", arr_start)
    body = ts[arr_start : loc if loc != -1 else len(ts)]

    objects: list[str] = []
    depth = 0
    obj_start = -1
    for i, ch in enumerate(body):
        if ch == "{":
            if depth == 0:
                obj_start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and obj_start != -1:
                objects.append(body[obj_start : i + 1])
                obj_start = -1
    return objects


def parse_spot(obj: str) -> dict | None:
    def s(field: str) -> str | None:
        m = re.search(rf'{field}:\s*"([^"]*)"', obj)
        return unescape_unicode(m.group(1)) if m else None

    def str_list(field: str) -> list[str]:
        m = re.search(rf"{field}:\s*\[([^\]]*)\]", obj)
        if not m:
            return []
        return [unescape_unicode(x) for x in re.findall(r'"([^"]*)"', m.group(1))]

    def num_list(field: str) -> list[float]:
        m = re.search(rf"{field}:\s*\[([^\]]*)\]", obj)
        if not m:
            return []
        return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", m.group(1))]

    spot_id = s("id")
    if not spot_id:
        return None
    return {
        "id": spot_id,
        "name": s("name"),
        "country": s("country"),
        "closestCity": s("closestCity"),
        "nearestAirport": s("nearestAirport"),
        "conditions": str_list("conditions"),
        "skillLevels": str_list("skillLevels"),
        "bestMonths": [int(x) for x in num_list("bestMonths")],
        "kiteableHoursByMonth": num_list("kiteableHoursByMonth"),
    }


def grounding_facts(spot: dict) -> dict:
    best_months = [MONTHS[m - 1] for m in spot["bestMonths"] if 1 <= m <= 12]
    khm = spot["kiteableHoursByMonth"]
    peaks: list[str] = []
    if len(khm) == 12:
        ranked = sorted(range(12), key=lambda i: khm[i], reverse=True)
        peaks = [f"{MONTHS[i]} (~{khm[i]:.1f} kiteable hours/day)" for i in ranked[:3]]
    return {
        "name": spot["name"],
        "country": spot["country"],
        "closestCity": spot["closestCity"],
        "nearestAirport": spot["nearestAirport"],
        "waterConditions": spot["conditions"],
        "skillLevels": spot["skillLevels"],
        "bestWindMonths": best_months,
        "windiestMonthsByKiteableHours": peaks,
    }


def data_hash(facts: dict) -> str:
    payload = json.dumps(facts, sort_keys=True, ensure_ascii=False) + "|" + PROMPT_VERSION
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def load_api_key() -> str:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if key:
        return key
    for env_file in (KITE_APP / ".env.local", KITE_APP / ".env", KITE_APP.parent / ".env"):
        if not env_file.exists():
            continue
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("ANTHROPIC_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    sys.exit("ANTHROPIC_API_KEY not set (checked env, .env.local, .env).")


def build_prompt(facts: dict) -> str:
    return (
        "Write the overview for this kite spot using only these facts:\n\n"
        + json.dumps(facts, indent=2, ensure_ascii=False)
    )


def generate(args) -> None:
    try:
        from anthropic import Anthropic
    except ImportError:
        sys.exit("pip install anthropic  (the SDK is required for --dry).")

    spots = [s for s in (parse_spot(o) for o in extract_spot_objects(SPOTS_TS.read_text("utf-8"))) if s]
    by_id = {s["id"]: s for s in spots}

    if args.ids:
        wanted = [i.strip() for i in args.ids.split(",") if i.strip()]
        missing = [i for i in wanted if i not in by_id]
        if missing:
            sys.exit(f"Unknown spot ids: {', '.join(missing)}")
        targets = [by_id[i] for i in wanted]
    else:
        targets = spots
    if args.limit:
        targets = targets[: args.limit]

    existing: dict = {}
    if GENERATED_FILE.exists():
        existing = json.loads(GENERATED_FILE.read_text("utf-8") or "{}")

    review: dict = dict(existing)  # start from committed content, layer updates
    client = Anthropic(api_key=load_api_key())
    model = args.model or DEFAULT_MODEL

    to_do = []
    for spot in targets:
        facts = grounding_facts(spot)
        h = data_hash(facts)
        if not args.force and existing.get(spot["id"], {}).get("dataHash") == h:
            continue
        to_do.append((spot, facts, h))

    print(f"{len(targets)} targeted, {len(to_do)} to generate "
          f"({len(targets) - len(to_do)} unchanged), model={model}")
    if not to_do:
        print("Nothing to generate. Use --force to regenerate unchanged spots.")
        return

    for n, (spot, facts, h) in enumerate(to_do, 1):
        resp = client.messages.create(
            model=model,
            max_tokens=MAX_TOKENS,
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": build_prompt(facts)}],
        )
        overview = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text").strip()
        review[spot["id"]] = {
            "overview": overview,
            "model": model,
            "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "dataHash": h,
            "_grounding": facts,
        }
        print(f"  [{n}/{len(to_do)}] {spot['id']} ({len(overview.split())} words)")
        time.sleep(0.4)  # be polite

    REVIEW_FILE.parent.mkdir(parents=True, exist_ok=True)
    REVIEW_FILE.write_text(json.dumps(review, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(f"\nWrote {REVIEW_FILE} ({len(review)} total entries). "
          f"Review it, then: python scripts/generate_spot_content.py --promote")


def promote() -> None:
    if not REVIEW_FILE.exists():
        sys.exit(f"No review file at {REVIEW_FILE}. Run --dry first.")
    review = json.loads(REVIEW_FILE.read_text("utf-8") or "{}")
    clean = {
        sid: {k: v for k, v in entry.items() if k != "_grounding"}
        for sid, entry in review.items()
    }
    GENERATED_FILE.write_text(json.dumps(clean, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(f"Promoted {len(clean)} entries -> {GENERATED_FILE}")


def main() -> None:
    p = argparse.ArgumentParser(description="Generate data-grounded spot overviews.")
    p.add_argument("--dry", action="store_true", help="Generate + write review file (PAID).")
    p.add_argument("--promote", action="store_true", help="Copy review file -> generated.json (free).")
    p.add_argument("--ids", help="Comma-separated spot ids.")
    p.add_argument("--limit", type=int, help="Cap number of spots.")
    p.add_argument("--force", action="store_true", help="Ignore dataHash, regenerate.")
    p.add_argument("--model", help=f"Model (default {DEFAULT_MODEL}).")
    args = p.parse_args()

    if args.promote:
        promote()
    elif args.dry:
        generate(args)
    else:
        p.error("Pass --dry (generate) or --promote. See --help.")


if __name__ == "__main__":
    main()
