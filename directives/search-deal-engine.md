# Directive — Search & Deal Engine (narrow-then-price)

> Layer-1 SOP for how The Wind Market ranks spots and shows real flight deals.
> Owner: search/ranking. Last verified 2026-07-18 against the v2 refactor (route_baselines +
> flight_prices tables, lib/travelpayouts.ts, lib/duffel.ts, lib/pricing.ts,
> selectCandidates in lib/scoring.ts, /api/search).

## The one rule: wind data and flight prices are different data types

- **Wind → cache aggressively, rank from cache.** Climatology is static; the
  2-week forecast refreshes on the warm-wind cron. Ranking reads wind from cache
  (`fetchCachedWindForecasts`) — never a live wind fan-out during candidate
  selection.
- **Flight price → never price all 410 spots.** Fares drift hourly and Duffel
  offers expire ~30 min. Ranking uses a **non-drifting distance signal**; real
  prices are fetched only for the ~25 candidates the user will actually see.

## Narrow first, price for real second

1. **Layer 1 — candidate selection** (`selectCandidates`, `lib/scoring.ts`).
   Cached wind × great-circle distance over all ~410 spots, hard gates, take
   top N (default 25). **ZERO flight API calls.** `sortMode`:
   - `"value"` (default): `windScore × exp(-distanceKm / 5000)` — a near,
     decent-wind spot beats a far, great-wind one.
   - `"wind"`: wind only, distance ignored — surfaces far spots with epic wind.
   - **Distance is INTERNAL.** Never render `distanceKm` / `estTravelHours` /
     `rankScore` as a price, cost, or estimate. It only orders candidates.

2. **Layer 2 — real pricing + deal detection** (`priceCandidates`,
   `lib/pricing.ts`). For each candidate, fixed dates:
   - **typical** = Travelpayouts baseline (`getBaseline`, route+month) → cached
     in `route_baselines`.
   - **current** = `flight_prices` cache → Travelpayouts `getCurrentCached` →
     **Duffel `getLiveOffer` only on a Travelpayouts miss**. Cached in
     `flight_prices` with `source`.
   - **deal_pct = round((typical - current) / typical × 100)**; flag when
     `>= DEAL_THRESHOLD` (default 25). **Guards:** if `typical` is missing or
     `current > typical`, show the real price with **no badge** — never invent a
     discount.
   - Every result carries a REAL current price or is explicitly
     `priceUnavailable`. Never a distance estimate.

   `priceCandidates` preserves Layer-1 candidate order. There is currently no
   `rankPricedResults` step in `lib/pricing.ts`; do not document or depend on
   one until it exists and is covered by sort-contract tests.

3. **Layer 3 — confirm & book** (`lib/duffel.ts getLiveOffer`). One live Duffel
   fixed-date offer for the selected spot = the exact bookable price. Re-fetch
   the single offer right before payment (offers expire ~30 min).

## Hard gates (Layer 1, before ranking)

Exclude a spot regardless of wind quality if:
- distance implies > ~12h total travel (`estimateTravelHours`: great-circle ÷
  800 km/h + 2h fixed overhead, `MAX_TRAVEL_HOURS`), **or**
- it needs > 1 connection once a real itinerary is known (Layer 2/3,
  `MAX_CONNECTIONS_GATE`), **or**
- it has **zero rideable days** in the window for the rider profile.

## Rider profile caveat

There is **no rider-weight model** in the codebase. "Default 70 kg rider, >15
kts" maps to `SPORT_CONFIG.kite.minKts = 15` + the existing `isDayKiteableAt` /
`kiteableHoursPct` logic. Weight is not a factor today — if a weight-aware
threshold is ever added, wire it through `sport-config.ts`, not the deal engine.

## Fixed and flexible date paths

`GET /api/search` accepts exact outbound and return dates only. The live
`/deals` experience is a separate pipeline and supports both fixed dates and a
flex month/trip-length search. It is not yet wired to `/api/search`. Keep that
distinction explicit when changing either path; flex is live, not disabled.

## Cache misses

`route_baselines` and `flight_prices` contain real values and cannot store a
"no data" row. `lib/pricing.ts` does **not** currently negative-cache baseline
or current-price misses, so repeated misses can retry providers. The legacy
`lib/flight-api.ts` path has its own reason-aware, in-memory negative cache.
If the narrow engine gains negative caching, implement and test it explicitly
before updating this directive; do not describe an absent cache as protection.

## Don't reintroduce

- No flight-provider calls during Layer 1 ranking. Layer 2 may price the bounded
  candidate set and may use one Duffel fallback per Travelpayouts miss; keep
  concurrency and candidate count bounded.
- No live wind fetch in candidate selection — cache only.
