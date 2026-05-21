#!/bin/bash
# Overnight climatology refresh — invoked by launchd at 3:17am.
# Picks up remaining ~65 missing spots from the progress file, fetches
# their kiteableHoursByMonth from Open-Meteo, writes the TS file, and
# commits the result locally (does NOT push).

set -uo pipefail

# Absolute paths — launchd doesn't source ~/.zshrc, so PATH is minimal.
PYTHON=/opt/homebrew/bin/python3
NPM=/opt/homebrew/bin/npm
GIT=/usr/bin/git
NPX=/opt/homebrew/bin/npx

REPO=/Users/h3ndr1k/1_Projects/Kite-App/kite-app
LOG_DIR="$REPO/.tmp/overnight-logs"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/refresh-$(date +%Y%m%d-%H%M%S).log"

cd "$REPO" || { echo "FATAL: cd $REPO failed" >&2; exit 1; }

{
  echo "=== Overnight climatology refresh: $(date) ==="
  echo

  echo "=== Step 1: refresh script ==="
  "$PYTHON" scripts/refresh_climatology_from_ts.py
  RC=$?
  echo "Refresh script exit code: $RC"
  echo

  if [ $RC -ne 0 ]; then
    echo "Script failed (probably rate-limited again). No commit. Progress saved for next attempt."
    exit $RC
  fi

  # Only commit if the TS file actually changed.
  if [ -z "$("$GIT" status --porcelain src/lib/spots-data.ts 2>/dev/null)" ]; then
    echo "No changes to src/lib/spots-data.ts — nothing to commit."
    exit 0
  fi

  echo "=== Step 2: tsc ==="
  "$NPX" tsc --noEmit
  TSC_RC=$?
  echo "tsc exit code: $TSC_RC"
  if [ $TSC_RC -ne 0 ]; then
    echo "tsc failed — aborting commit. Inspect manually."
    exit $TSC_RC
  fi
  echo

  echo "=== Step 3: build ==="
  "$NPM" run build 2>&1 | tail -25
  BUILD_RC=${PIPESTATUS[0]}
  echo "build exit code: $BUILD_RC"
  if [ $BUILD_RC -ne 0 ]; then
    echo "build failed — aborting commit. Inspect manually."
    exit $BUILD_RC
  fi
  echo

  echo "=== Step 4: commit ==="
  "$GIT" add src/lib/spots-data.ts
  "$GIT" commit -m "feat(spots): backfill kiteableHoursByMonth for remaining ~65 spots

Overnight refresh via launchd. Picked up where 2026-05-20 daytime
attempt was killed (Open-Meteo hourly rate limit). Progress file
tracked the previous 351 completed spots — this run fetched the
remaining missing spots in one clean pass.

Co-Authored-By: launchd overnight refresh"
  echo
  "$GIT" log -1 --oneline
  echo
  echo "=== Done: $(date) ==="
} 2>&1 | tee "$LOG"
