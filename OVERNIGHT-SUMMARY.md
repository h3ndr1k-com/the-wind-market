# Overnight build — perf & prices

Branch: `overnight/perf-and-prices` (NOT merged to main). Worktree only.
Date: 2026-06-23 evening.

## TL;DR

The headline bug — **/deals slow and price-less** — is fixed and verified in a
real browser. Root cause was not what the warm-job comments assumed: the page's
batch price read sent **>100 routes in one POST**, the endpoint caps `routes[]`
at 100, so it **400'd and dumped every route to the live per-route Duffel
fallback** — the L2 cache was never read. Chunking the batch fixed it. I also
aligned the warm jobs to the window the page actually reads, fixed the trending
star bug, and scaffolded the blog. Two background agents did the rating fix and
the blog in parallel.

## Gate status

| Check | Result |
|---|---|
| `npm run build` | ✅ green (464 pages, all edits reconcile) |
| `npm run test` | ✅ green (66/66) |
| `npm run lint` | ⚠️ 5 errors — all **pre-existing**, in files none of this work touched (`auth-hash-redirect.tsx`, `SeasonBadge.tsx`, `useMinDuration.ts`, `useWindData.ts`). Not introduced here; left alone per "refactors separate from fixes". |
| `codex review` | ⚠️ ran partially then hit the OpenAI **usage limit** (resets Jul 17). Not fabricated. What it returned validated the fix: chunking mechanics are sound; the residual risk is warm/read key selection (see Open #1). |

## What was fixed (and how it was verified)

### 1. /deals no prices + slow load — the core bug (commit `fix(prices)`)
- **Mechanism:** `useFlightPricesBatch` POSTed the entire route set (top dests ×
  daily candidate days ≫ 100) to `/api/flights/prices/batch`, which rejects
  `routes.length > 100` with a 400. The `catch` pushed **all** routes to the live
  per-route fallback → rate-limited Duffel storm, no cache reads, Skyscanner CTAs.
- **Fix:** chunk the batch at 100 routes; a failed chunk only falls back its own
  routes.
- **Verified:** warmed origin `BER`, loaded `/deals?origin=BER` in the dev
  browser. Batch now returns **200** with cached prices; cards render real
  prices (Faro $326, Bahrain $459, Goa $1,318, Zanzibar $1,163) and **zero
  "Find on Skyscanner"**. Confirmed direct cache hits for GOI and ZNZ.

### 2. Warm keys drifted from page read keys (same commit)
- The cron warmed weekly "Z" Saturdays; `warm-origin` warmed only the X window
  (today+30/+37). The /deals flex default reads each destination's **first-paint
  daily-candidate** window. The warm-job comments claimed alignment but the
  params differed (weekly/floor-30 vs daily/floor-2), so warmed keys ≠ read keys.
- **Fix:** new `src/lib/warm-windows.ts` `dealsFirstPaintWindows()` is the single
  source of truth, replicating the page's element-0 candidate exactly. Both warm
  jobs use it; `warm-origin` also keeps warming the homepage X window.
- `PREFETCH_LIMIT` 50 → 12 trims the default fan-out (rest paginates via Load more).

### 3. Trending wrong ratings (commit `fix(scoring)`, parallel agent)
- `calculateWindValueScore` derived stars from `kiteableDaysPct` alone, ignoring
  live wind strength → Meads Bay (windy but patchy fortnight) showed **0★/"no
  wind"**, and weak-but-consistent spots showed a false **5★**.
- **Fix:** blend pct-consistency with wind-strength (mean). See Decision #1.

### 4. Blog / SEO + community (commit `feat(blog)`, parallel agent)
- `/blog` + `/blog/[slug]` mirroring the guides MDX pattern, `BlogPosting`
  JSON-LD, 4 sample posts, nav link. `COMMUNITY-NOTES.md` documents the existing
  community tree and a minimal plan (no over-building).

## Decisions to sanity-check

1. **Star re-weight is app-wide.** The scoring fix changes mid-range Wind Value
   stars everywhere, not just Meads Bay (e.g. avg 15kt + 70% pct: 5★ → 4★). It's
   more honest but it's a visible shift. If you'd rather only rescue the 0★
   false-negative without re-weighting, a `max(pctRating, windSpeedToStars − k)`
   floor would be more conservative.
2. **warm-origin Duffel cost roughly doubled per cold origin** (now warms both
   the homepage X window AND the deals first-paint window — up to ~32 calls/origin
   vs ~20). Still rate-limited + 23h-guarded. Tune `DEALS_DEST_COUNT`/`TOP_DEST_COUNT`
   if quota matters.
3. **Spent Duffel credits warming origin `BER`** (~30 calls) to verify the
   pipeline and pre-warm a European origin for you. One origin only.

## Open / still to do

1. **(Top item) Warm/read selection only partially overlaps.** `dealsFirstPaintWindows`
   matches the page's *window math* exactly, but the page's *destination
   selection* on `/deals` differed from the helper's (page showed RIG/LGW/PDP…;
   warm wrote ZNZ/GOI/… — GOI and ZNZ overlapped and hit cache, others fell back
   to live). The page ranks/clusters over `filteredSpots` with representative-hub
   airports; the helper should mirror that exact selection (cluster rep spot +
   `representativeAirport`) to push the hit rate toward 100%. Cards still render
   prices today via the (now un-clobbered) per-route fallback, so this is a
   cache-hit-rate optimization, not a correctness blocker.
2. **`Maximum update depth exceeded` on /deals.** A render loop fires during
   price streaming (pre-existing — my chunk change doesn't alter setState
   frequency; the file's own comments reference this "sig storm" class of bug).
   The page still settles, but this is the most likely real contributor to
   perceived slowness on /deals and is worth a focused look at the
   `priceRoutes`/`liftedPrices` effect cycle.
3. **No standalone perf audit / PERF-NOTES with before/after bundle sizes.** I
   prioritized the core price bug over Agent A's perf workstream. The trim landed;
   the render loop above is the higher-value perf lead. Lazy-loading the
   climatology map / below-the-fold homepage components is still open.
4. **Pre-existing lint errors** (5, listed above) — unrelated cleanup.
5. **codex review** could not complete (usage limit). Re-run
   `codex review --uncommitted` after the limit resets, or against the commits.

## Files touched
- `src/hooks/useFlightPricesBatch.ts` — batch chunking
- `src/lib/warm-windows.ts` — new shared first-paint window source of truth
- `src/app/api/flights/warm-origin/route.ts`, `src/app/api/cron/warm-prices/route.ts` — use it
- `src/app/deals/DealsClient.tsx` — PREFETCH_LIMIT 50→12
- `src/lib/scoring.ts` — star blend
- blog: `src/app/blog/*`, `src/content/blog/*`, `src/lib/blog.ts`, `src/lib/blog-manifest.ts`, `src/lib/seo.ts`, `src/components/layout/top-nav.tsx`, `COMMUNITY-NOTES.md`
