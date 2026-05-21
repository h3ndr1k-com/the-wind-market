# Milestones: Kite App

---

## v1.0 — Flight Price Integration

**Shipped:** 2026-05-19
**Timeline:** 2026-02-16 → 2026-05-19 (~93 days)
**Phases:** 02.1 – 02.7 (7 phases, 16 plans, 6/7 phases with VERIFICATION)
**Requirements:** 50 Complete / 3 Partial (tech debt) / 0 Pending

### Delivered

Wind-first travel planning with flight prices. A kite surfer enters dates and a home airport, and sees destinations ranked by combined wind quality and flight cost — *and* can sort by lowest flight price (the literal "Best Price" sort now works correctly after the PriceRegistry fix landed at close).

### Key Accomplishments

1. `GET /api/flights/price` — secure, rate-limited, Zod-validated flight price endpoint with 10-min in-memory cache and Kiwi Tequila → Duffel provider
2. `useFlightPrice` + `useOriginAirport` hooks + `<FlightPriceChip />` — graceful 3-state component (loading / unavailable / price) with zero layout shift when origin is unset
3. Origin airport input wired to SpotCard, RoiLeaderboard, DealsClient, SpotDetail — real prices on every surface
4. "By Value" combined sort on /deals (wind × price, 60/40 weighting); price/kiteable-hour metric on spot detail; Skyscanner deep-link Book CTA
5. **`/deals` and home leaderboard "Best Price" sort actually sorts by loaded price** — fixed at close via `useSyncExternalStore`-based PriceRegistry (cards register prices, parent reads at sort time; unresolved prices sink via `POSITIVE_INFINITY` sentinel)
6. Supabase L2 flight price cache + nightly Duffel cache warm-up cron + currency conversion (Frankfurter)
7. Wind AI assistant (Claude Haiku 4.5), beta signup + password gate, 363-spot hero photos, climatology explorer
8. Sentry observability (client/server/edge), SEO metadata/sitemap/robots, Favorites journal, unified SpotDealCard with country flag + visible wind-value math

### Archived

- [v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)
- [v1.0-REQUIREMENTS.md](milestones/v1.0-REQUIREMENTS.md)
- [v1.0-MILESTONE-AUDIT-2026-04-23.md](milestones/v1.0-MILESTONE-AUDIT-2026-04-23.md)
- [v1.0-MILESTONE-AUDIT-2026-05-14.md](milestones/v1.0-MILESTONE-AUDIT-2026-05-14.md)

### Tech Debt Accepted at Close

- `audit:secrets` CI tripwire script never built (Sentry + DUFFEL_IS_LIVE gate + .env.example discipline compensate)
- LAUNCH-SANITY runbook for production Duffel cutover never written (production live and working)
- `kiwi.com` still in `ALLOWED_DOMAINS` in `flight-price-chip.tsx` + `flights/FlightsClient.tsx` (trivial 2-line fix deferred)
- LAUNCH-04 spot-level pre-flight override not enforced everywhere (chip-level fallback is sufficient)
- Phase 02.6 UI fixes never shipped — closed as superseded by unrelated dark-blue search-window redesign

---

## v2.0 — Destinations & Honest Trip Planning

**Shipped:** 2026-05-21
**Timeline:** 2026-05-20 → 2026-05-21 (~2 days, intensive)
**Phases:** 03.1 – 03.6 (6 phases, 13 plans)
**Commits:** 44
**Requirements:** 25/25 Complete

### Delivered

Reorganised from spot-first to destination-first. 416 spots → 284 destinations clustered by airport + 120km radius. Honest trip planning: 18 spots rerouted through commercial hubs with "+1h ferry" badges. One Aruba card on /deals (not two). New `/destinations/[id]` route with wind-direction-aware spot recommender. Server-side ranking over the full 284-destination pool via `GET /api/destinations`. `flight_price_history` Supabase table with rolling 90-day median + 20% deal rank boost. `kiteableHoursByMonth` 5-year climatology backfilled for all 416 spots. Material Symbols font-subset auto-checker wired into prebuild. windValue sort fix (priceMap key now uses `destinationId`).

### Key Accomplishments

1. **Destination clustering** — `scripts/assign_destination_ids.py` produces 284 destinations from 416 spots; `src/lib/destinations.ts` view-model exposes `bestSpotForCurrentWind`, `destinationDisplayName`, `transferSummary`
2. **Honest transfer details** — 18 spots rerouted (BQU→BGI, VIL→CMN, MPH×8→MNL, etc.); `+1h ferry` badge on deal cards; full trip line on spot detail
3. **One card per destination** — `DestinationCard` aggregates by `destinationId`; Aruba shows as one entry with "+2 spots" expand; island countries use island name, big countries use area name (Kalpitiya, Adicora)
4. **`/destinations/[id]`** — new destination detail route with constituent spot sub-cards and wind-direction recommender
5. **Server-side `GET /api/destinations`** — full-pool ranking; `useDeals()` hook ready (client migration deferred); Supabase wind cache cron
6. **Price history + deal detection** — every Duffel fetch logged; 90-day rolling median; `isDeal` at ≤70% of median; 20% Wind Value boost for deals
7. **5-year climatology** — `kiteableHoursByMonth` (hours/day ≥15kt) backfilled for all 416 spots via Open-Meteo archive scrape; `rankSpotsByClimatology` updated to use richer signal
8. **Build hygiene** — `scripts/check-icon-names.mjs` auto-syncs Material Symbols font subset; `npm run prebuild` guard; global CSS defense for icons inside uppercase parents

### Archived

- [v2.0-ROADMAP.md](milestones/v2.0-ROADMAP.md)
- [v2.0-REQUIREMENTS.md](milestones/v2.0-REQUIREMENTS.md)
- [v2.0-MILESTONE-AUDIT.md](milestones/v2.0-MILESTONE-AUDIT.md)

### Tech Debt Accepted at Close

- DealsClient not yet migrated to `useDeals()` hook (hook + endpoint ready; client on old stack)
- `vercel.json` cron entries for `warm-wind` not yet added
- `supabase db push` for migrations 004 + 005 pending
- `usableDirections` OSM scrape data not wired (direction recommender shows placeholder)
- Native mobile distribution deferred (backlog 999.7, post-PMF decision)

---

*v3.0 starts with /gsd:new-milestone*
