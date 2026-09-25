# Kite spot catalog — source attribution (internal)

This file documents where catalog rows come from. It is **not** shown in the app UI.

## Primary maintainer sources (in-repo)

| Source | Path | Use |
|--------|------|-----|
| Notion Spots Master List export | `data/kitespots/.notion-export/` (from `*.zip`) | Base spot names, coords, airports for `spots-data.ts` |
| Legacy spreadsheet | `data/kitespots/Liste de Spots.xlsx` | Alternate build via `scripts/build_spots_data.py`; climatology keys |
| Open-Meteo climatology | `data/kitespots/spot-climatology.json` | `bestMonths`, `kiteableHoursByMonth` enrichment |

## Tier-A seed expansion (this PR)

| Source | Path | Use |
|--------|------|-----|
| Curated Tier-A seeds | `data/kitespots/tier-a-seeds.json` | Net-new fly-to spots merged by `scripts/merge_catalog_seeds.py` |
| Seed authoring list | `scripts/catalog/tier_a_curated.py` | Human-curated famous destinations + under-covered countries |

Seed fields are limited to **name, lat, lon, country, nearest airport, season, water/skill tags** — no wholesale third-party DB copies.

## External references (seed list only — not live dependencies)

- **Community / map sites** (e.g. Lohera, Kiteloopers): used informally to cross-check famous spot names and approximate coordinates when adding rows to `tier_a_curated.py`. We do **not** scrape or sync their databases at runtime.
- **Public geography / airport codes**: IATA codes and coast locations from widely published kite-travel guides and OpenStreetMap-scale public knowledge.

## Tier model

- **Tier A** — Fly-to destination with a ticketable nearest airport; included in worldwide trending / wind poll ordering (`src/lib/spot-catalog-tier.ts`, `src/lib/trending-poll-pool.ts`).
- **Tier B** — Map/search (local drive-from hubs, inland lakes, etc.).
- **Tier C** — Long tail / missing airport metadata.

Explicit `catalogTier` on a spot overrides inference. Most legacy spots rely on inference so IDs stay stable.

## Spot hero photos (royalty-free)

Hero images are resolved in `src/lib/spot-images.ts` by **spot id**. They are not shown with a license caption in the UI; keep the JSON `source` / `title` / `license` fields so we can attribute if needed.

| Source | License | How it lands |
|--------|---------|----------------|
| Notion export covers | whatever was attached in Notion | `source: notion-cover` → `/images/spots/<id>.jpg` |
| Wikimedia Commons / Wikipedia lead photos | **CC0, Public Domain, CC BY, CC BY-SA only** (commercial-safe; NC/ND/fair-use skipped) | `node scripts/fetch-spot-images.mjs` writes `https://upload.wikimedia.org/...` |
| Unsplash | [Unsplash License](https://unsplash.com/license) | Fallback placeholder in `spot-images.ts`; host already allowlisted in `next.config.ts` |

Do **not** scrape Google Maps / Google user photos for this pipeline (not a royalty-free grant). Manual curated files can still go in `MANUAL_OVERRIDES`.

```bash
node scripts/fetch-spot-images.mjs            # fill missing ids only
node scripts/fetch-spot-images.mjs --limit 20 # smoke
node scripts/fetch-spot-images.mjs --ids kalpitiya-lagoon,tarifa
```

## Regenerating

```bash
python3 scripts/merge_catalog_seeds.py --export-seeds   # refresh tier-a-seeds.json from tier_a_curated.py
python3 scripts/merge_catalog_seeds.py --write          # merge into src/lib/spots-data.ts
npm run build:trending                                  # refresh climatology snapshot pool
```

## Wave 2

`scripts/catalog/tier_a_wave2.py` adds another curated fly-to batch (Canaries, Brazil NE, Red Sea, WA, Caribbean, Med, Pacific). Merge copies nearby climatology so new spots can enter the snapshot pool. Trending poll round-robins countries; live rank and snapshot display head keep one destination per country unless only one country worldwide clears the wind floor.
