# scripts/

Build/enrichment scripts for the Kite App. None of this code ships to Vercel — `.vercelignore` excludes `scripts/` and `data/` from the deploy. The output (`src/lib/spots-data.ts`) is the only thing the app reads at runtime.

## Pipeline

```
data/kitespots/Liste de Spots.xlsx
      │
      ├─► python scripts/enrich_best_months.py   (~2 min, idempotent)
      │       │
      │       ▼
      │   data/kitespots/spot-climatology.json    (committed)
      │
      ▼
python scripts/build_spots_data.py --write
      │
      ▼
src/lib/spots-data.ts                              (regenerated)
scripts/spots-build-report.json                    (parse stats / warnings, gitignored)
```

## Scripts

### `enrich_best_months.py`

Pulls 3 years of hourly historical wind from Open-Meteo Archive API (free, no key) for every spot and derives `bestMonths` via a rank-based rule: months with mean wind ≥ 80% of the spot's peak month, with a floor of 4.

Why rank-based: ERA5 (the model behind Open-Meteo Archive) is a coarse-grid reanalysis that systematically smooths coastal acceleration. La Ventana shows ~7 kt mean in ERA5 but ~20 kt in reality. Absolute thresholds mis-rank, but *relative* monthly patterns survive — comparing each month to its own spot's peak removes the calibration bias.

```bash
python scripts/enrich_best_months.py             # resume from existing JSON
python scripts/enrich_best_months.py --force     # refetch everything
python scripts/enrich_best_months.py --limit 5   # smoke-test
```

Idempotent: keyed by row index in the XLSX. Existing entries are skipped unless `--force`. Persists every 25 spots so a crash doesn't lose progress.

### `build_spots_data.py`

Walks the XLSX, merges climatology, regenerates `src/lib/spots-data.ts`.

```bash
python scripts/build_spots_data.py --dry      # writes .tmp/spots-data.ts (preview)
python scripts/build_spots_data.py --write    # backs up existing, replaces
```

A backup is written next to the original with the date in the filename. Slug collisions, missing IATA codes, and unmapped country codes are reported in `scripts/spots-build-report.json` (regenerated each run, gitignored).

### `fetch-spot-images.mjs`

Fills missing spot hero images from Wikimedia Commons (CC0 / Public Domain / CC BY / CC BY-SA). Keys by `KiteSpot.id`. Existing Notion-cover entries are not overwritten unless `--force`.

```bash
node scripts/fetch-spot-images.mjs
node scripts/fetch-spot-images.mjs --limit 20
node scripts/fetch-spot-images.mjs --ids kalpitiya-lagoon,baie-de-sakalava
```

## Dependencies

- Python 3.9+
- `openpyxl` (Excel parsing)

```bash
pip install --user openpyxl
```

No other deps — `urllib` from stdlib handles HTTP.

## When to re-run

- After editing `data/kitespots/Liste de Spots.xlsx` (e.g. fixing bad coords, adding a spot): rerun `build_spots_data.py --write`. Skip the enrichment unless lat/lon changed.
- After a lat/lon change: rerun `enrich_best_months.py --force-ids <ids>` for affected spots, then `build_spots_data.py --write`.
- Yearly refresh of climatology: `enrich_best_months.py --force` (re-fetches all 339 spots, ~2 min).
