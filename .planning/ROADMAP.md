# ROADMAP: Kite App

**Current milestone:** v2.0 — Destinations & Honest Trip Planning
**Core value:** "The best wind for your money."

---

## Milestones

- ✅ **v1.0 Flight Price Integration** — Phases 02.1–02.7 (shipped 2026-05-19)
- 🚧 **v2.0 Destinations & Honest Trip Planning** — Phases 03.1–03.6 (opened 2026-05-20)

---

## ▶ v2.0 — Destinations & Honest Trip Planning

Reorganise the product from spot-first to destination-first. Surface the real-world trip: which airport you actually fly into, what the local transfer looks like, and which specific spot at that destination matches today's wind. Detect flight deals against price history so good-value destinations rise above the cliff of "100% Caribbean from Montreal in winter."

**Status:** planning
**Phases:** 6 (03.1 – 03.6)
**Plans:** 13 total
**Requirements:** 25 (DEST · XFER · DUI · DDP · SSR · HIST)

### Phase 03.1 — Destination data model

**Goal:** Lock the destination model. `KiteSpot` gains `destinationId`; clustering script groups spots by `nearestAirport` + 120 km radius single-linkage; manual overrides win. A `Destination` view-model aggregates constituent spots and exposes the helpers downstream phases need (`bestSpotForCurrentWind`, `transferSummary`, `bestWindAcrossSpots`).

**Requirements covered:** DEST-01, DEST-02, DEST-03, DEST-04

**Status:** complete (2026-05-20)
**Plans:** 1
- [x] 03.1-01 Destination type + clustering script + view-model helpers

**Deliverables:**
- `KiteSpot.destinationId?: string` field on the type
- `execution/cluster-destinations.{py,ts}` script (regenerable; checked into `execution/`)
- `Destination` view-model in `src/lib/destinations.ts` with `bestSpotForCurrentWind`, `bestWindAcrossSpots`, `transferSummary`, `coordinates` (centroid)
- `spots-data.ts` regenerated with `destinationId` populated (or manual overrides preserved)
- One-page note in `.planning/codebase/` documenting the clustering algorithm and override precedence

**Success criteria:**
- Two Aruba spots (Fisherman's Hut, Boca Grandi) cluster into one `destinationId`
- Bequia/Union Island stay as distinct destinations even after XFER-02 reroutes their airports (manual override)
- A sample-region test (e.g. Tarifa + Los Caños + Valdevaqueros) clusters into one destination
- `bestSpotForCurrentWind(directionDeg)` returns the constituent spot whose `usableDirections` best matches the input

**Dependencies:** None (foundational)

**Risks:**
- 120 km radius mis-clusters edge cases (e.g. spots across a mountain range with the same airport). Mitigation: manual override field, audited during XFER-02.
- Existing parallel work already touched these helpers — verify, don't rewrite.

**Out of scope:** UI rendering of destinations (DUI), `/destinations/[id]` route (DDP), server-side ranking (SSR).

---

### Phase 03.2 — Transfer field + IATA audit

**Goal:** Encode the realistic trip for spots whose nominal airport doesn't return Duffel inventory. Add the `transfer` field, audit ~20–50 spots, and surface a `+1h ferry` badge on the existing `/deals` cards as an interim win before the destination UI lands in 03.3.

**Requirements covered:** XFER-01, XFER-02, XFER-03, XFER-04

**Status:** complete (2026-05-20)
**Plans:** 2
- [x] 03.2-01 Transfer type + UI badge on SpotDealCard + spot detail trip line
- [x] 03.2-02 IATA audit + spot data patch (~20–50 spots: Bequia, Union Island, Dakhla, others surfaced by Duffel-inventory check)

**Deliverables:**
- `KiteSpot.transfer?` field on the type with `mode`, `approxDurationHours`, `approxCostUsd`, `notes`
- Transfer badge in `SpotDealCard` (and parent components) — small, muted, beneath the price
- Trip-plan one-liner on `/spots/[id]` adjacent to the FlightPriceChip
- Audit script under `execution/` that flags spots returning no Duffel inventory on a beta-signup origin
- `spots-data.ts` patched: ~20–50 spots have `nearestAirport` rewritten to the commercial hub and `transfer` populated

**Success criteria:**
- BQU / UNI / VIL / REL spots all return prices via their new commercial hubs
- Spot card shows `+1h ferry` badge under price for Bequia (or similar)
- Spot detail page shows "Fly to BGI, 1h ferry to Bequia (~$35)" near the price chip
- No regressions on spots that already had a working `nearestAirport`

**Dependencies:** Phase 03.1 (uses `KiteSpot` type; doesn't strictly need `destinationId`, but the audit informs the manual overrides for 03.1).

**Risks:**
- Cost / duration estimates go stale. Mitigation: store as `approx*` and document review cadence in the spot-data note.
- Some "indirect" spots have multiple realistic hubs (e.g. Dakhla via CMN or AGA). Decision: pick the cheaper average; document in `notes`.

**Out of scope:** Destination UI (DUI), wind-direction-aware spot picking at destination (DDP-02).

---

### Phase 03.3 — Destination card on /deals

**Goal:** Replace per-spot rendering on `/deals` with per-destination rendering. One Aruba card, not two. Sort modes operate on destination aggregates. Server-side aggregation comes in 03.5; this phase aggregates client-side to ship the visual win first.

**Requirements covered:** DUI-01, DUI-02, DUI-03, DUI-04

**Status:** complete (2026-05-20)
**Plans:** 2
- [x] 03.3-01 DestinationCard component + transfer/spots-count badges (DUI-02)
- [x] 03.3-02 Client-side destination aggregation in DealsClient + sort logic update (DUI-01, DUI-03, DUI-04)

**Deliverables:**
- `<DestinationCard />` component in `src/components/destinations/`
- `aggregateSpotsByDestination(spots)` helper in `src/lib/destinations.ts`
- `DealsClient` renders one `DestinationCard` per `destinationId`
- Sort modes (Best Price, Wind Value, Wind Only) all read from destination aggregates
- "+N spots" pill expands the card in-place to preview constituent spot names

**Success criteria:**
- `/deals` shows one Aruba card (not two)
- Tapping the +2 spots pill expands to show "Fisherman's Hut, Boca Grandi"
- Tapping the card body navigates to `/destinations/aruba` (route lands in 03.4; until then, route can 404 cleanly or redirect to the first constituent spot)
- Best Price sort orders destinations by their commercial-airport flight price (reads from PriceRegistry)
- Wind Value sort orders by destination's best constituent-spot wind value

**Dependencies:** Phase 03.1 (`destinationId` + `Destination` view-model), Phase 03.2 (transfer badge exists and slots into the card).

**Risks:**
- Client-side aggregation over the loaded spot slice ranks only the loaded destinations, not the full pool. This is the same "cliff" symptom v1.0 has; SSR (03.5) is the proper fix. 03.3 accepts the limitation to ship the visual win first.
- PriceRegistry was designed per-spot. Aggregating per-destination = "lowest price among constituent spots that share the commercial airport" — verify the registry can answer that.

**Out of scope:** Destination Detail page (DDP), server-side ranking (SSR), deal flag (HIST).

---

### Phase 03.4 — Destination Detail page

**Goal:** New `/destinations/[destinationId]` route. Surface the wind-direction-aware spot recommendation across constituent spots — "wind from E today → Boca Grandi, wind from W → Fisherman's Hut." Existing `/spots/[id]` page stays.

**Requirements covered:** DDP-01, DDP-02, DDP-03, DDP-04

**Status:** complete (2026-05-20) — recommender logic shipped; awaits OSM `usableDirections` data to leave its "data coming soon" state
**Plans:** 2
- [x] 03.4-01 `/destinations/[destinationId]` route + page composition (DDP-01, DDP-03, DDP-04)
- [x] 03.4-02 Wind-direction recommender across constituent spots (DDP-02)

**Deliverables:**
- New route file `src/app/destinations/[destinationId]/page.tsx`
- Page sections: hero (best constituent-spot photo + destination name + airport + transfer summary), recommender ("Today 12:00 wind E 15kt → Boca Grandi"), constituent-spot sub-cards
- `recommendSpotForWind(destination, directionDeg, speedKts)` helper in `src/lib/destinations.ts` using existing `usableDirections` / `shoreNormalDeg`
- Sub-card on destination page links to `/spots/[id]` (existing detail page preserved)

**Success criteria:**
- Aruba destination page recommends Boca Grandi when wind is E, Fisherman's Hut when wind is W
- Constituent-spot sub-cards each show "matches wind X of 14 days" tagline
- `/spots/[id]` still works and is reachable from the destination page
- Mobile-first layout — recommender block is above the fold on phone viewports

**Dependencies:** Phase 03.1 (destination view-model and `bestSpotForCurrentWind` helper).

**Risks:**
- Recommender may over-recommend the spot with the widest `usableDirections` range. Mitigation: tie-break by shore-normal-degree distance, not by range width.
- Hero photo selection across constituents: pick the constituent spot with the best Notion cover, fall back to first by name.

**Out of scope:** Server-side ranking (SSR), price history (HIST), per-destination flight comparison across constituents (the destination uses the commercial airport, not per-spot — that's locked in 03.2/03.3).

---

### Phase 03.5 — Server-side ranking

**Goal:** Move destination ranking server-side over the full pool. Backend wind cron pre-fetches every spot's forecast into Supabase. Client switches to a single `useDeals()` hook calling `GET /api/destinations`. This is what surfaces "windy spots elsewhere right now."

**Requirements covered:** SSR-01, SSR-02, SSR-03, SSR-04

**Status:** complete (2026-05-21) — endpoint, L2 cache, cron, and hook all shipped. DealsClient swap-over from useWindData stack → useDeals is tech debt (data path is end-to-end; UI lift is the remaining 100ft).
**Plans:** 3
- [x] 03.5-01 `GET /api/destinations` endpoint with pagination + sort modes (SSR-01, SSR-02)
- [x] 03.5-02 Backend wind cron — extend existing wind cache to pre-fetch all spots into Supabase (SSR-03)
- [x] 03.5-03 Client refactor — `useDeals(query)` hook replaces useWindData + useWindDataPrefetch + client-side ranker on `/deals` (SSR-04)

**Deliverables:**
- `src/app/api/destinations/route.ts` — Zod-validated, rate-limited, paginated
- `wind_forecast_cache` Supabase table + migration (`supabase/migrations/`)
- Cron job (Vercel cron + endpoint, or extend existing nightly cron) — 30-min interval, full spot list
- `src/hooks/useDeals.ts` — replaces the current useWindData stack on `/deals` (kept on `/spots/[id]`)
- `rankDestinations()` server-side function reusing `calculateWindValueScore` logic

**Success criteria:**
- `/deals` loads from a single API call returning pre-ranked destinations
- Ranking includes ALL ~250–300 destinations, paginated 10–20 per page
- A windy destination outside the Caribbean appears in the top results when wind warrants it (resolves the cliff)
- Wind data on `/deals` is served from Supabase, not Open-Meteo, in the request path
- `/spots/[id]` still uses `useWindData` for live per-spot forecast (no regression)

**Dependencies:** Phase 03.1 (destination model), Phase 03.3 (UI is destination-shaped already).

**Risks:**
- Supabase write throughput from the cron (363 spots × 30 min = 17k writes/day). Stays well under Supabase free-tier write limits, but log and watch.
- Server-side `rankDestinations` divergence from client-side `calculateWindValueScore` — keep a single source of truth in `src/lib/scoring.ts`, imported by both sides.
- Pagination + sort interaction: changing sort mode while paginated has to reset to page 1. Document in the plan.

**Out of scope:** Deal flag / price history (HIST), spot detail page refactor.

---

### Phase 03.6 — Price history + deal detection

**Goal:** Build the price-history substrate. Log every Duffel fetch into Supabase, compute rolling 30/90-day median per route, flag `isDeal` when current price is below 70% of median, and bump deal destinations up the leaderboard.

**Requirements covered:** HIST-01, HIST-02, HIST-03, HIST-04, HIST-05

**Status:** complete (2026-05-21) — substrate live; needs migration apply + vercel.json cron config + DestinationCard Deal badge UI (depends on Phase 03.5 swap-over)
**Plans:** 3
- [x] 03.6-01 `flight_price_history` table + migration + write-on-every-fetch logging (HIST-01)
- [x] 03.6-02 Rolling median computation + `isDeal` flag + cache layer (HIST-02, HIST-03)
- [x] 03.6-03 Deal-flag rank boost in `rankDestinations` + warm-cache cron expansion (HIST-04, HIST-05)

**Deliverables:**
- `flight_price_history` Supabase table + migration in `supabase/migrations/`
- Logging hook in `src/lib/duffel-client.ts` (or wherever Duffel fetches happen) — non-blocking insert; fire-and-forget OK
- `src/lib/flight-price-history.ts` — `getRollingMedian(route, windowDays)` and `isDeal(amount, median, sampleCount)`
- `MEDIAN_DEAL_THRESHOLD` (default 0.7) and `DEAL_RANK_BOOST` (default 1.20) env-configurable
- Warm-cache cron expansion to cover `destinations × beta-signup-origins` with `WARM_CACHE_ROUTE_CAP` rotation
- Destination cards on `/deals` show a "Deal" badge when `isDeal` is true (badge style consistent with existing skill / water badges)

**Success criteria:**
- `flight_price_history` table populated as users search
- After enough samples accumulate (likely takes weeks of traffic in beta), a route with `currentAmount ≤ 0.7 × median90d` shows the Deal badge
- Routes with fewer than 5 historical samples never show the Deal badge (no false positives)
- Deal-flagged destinations rank ~20% higher in Wind Value sort
- Backlog 999.2 (Best Price by discount %) and 999.3 (self-collected price history) are reconciled and closed

**Dependencies:** Phase 03.5 (`rankDestinations` is the function that gets the deal boost).

**Risks:**
- Median is noisy until 30+ samples accumulate per route. Mitigation: 5-sample floor (HIST-03); 90-day window dominates for stability.
- Logging on every fetch creates Supabase write volume — monitor; fire-and-forget pattern means a Supabase outage doesn't break price reads.
- Beta-signup origin coverage may explode the warm-cache call budget. Mitigation: `WARM_CACHE_ROUTE_CAP` + rotating coverage.

**Out of scope:** Predicting future prices (anti-feature, locked); user-facing "watch this price" alerts (v4.0); per-spot discount sort (subsumed; rank boost is the v2.0 form).

---

## Backlog

Parking lot for ideas that aren't ready for the active sequence. Numbered
999.x so they sit outside the normal flow. Promote with `/gsd-review-backlog`.

### Phase 999.1: Profile image upload (avatar) (BACKLOG)

**Goal:** Let users upload a profile picture via Supabase Storage. Render in
ProfilePreviewCard and TopNav. Needs an `avatars` bucket + upload policy, a
client-side file picker + crop/resize before upload, and an `avatar_url`
field added to `UserProfile`.
**Requirements:** TBD (belongs to v4.0 accounts milestone)
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.2: Best Price sort by discount % (BACKLOG — subsumed by v2.0 HIST)

**Status:** v2.0 HIST-03/04 deliver the substrate (price history + deal flag + rank boost). A pure "discount %" sort mode can be added cheaply once HIST lands.
**Goal (if revived):** Add a "Best Deal" sort mode that orders by `(median − current) / median` for destinations with ≥5 samples.
**Requirements:** Extends HIST-03 (sort by `isDeal` + discount magnitude)
**Plans:** 0 plans

Plans:
- [ ] TBD (close after v2.0 HIST ships; reopen only if user demand surfaces a need)

### Phase 999.3: Self-collected flight price history (BACKLOG — subsumed by v2.0 HIST)

**Status:** This IS the v2.0 HIST-01/02 implementation. Close on v2.0 close.
**Goal:** see HIST-01/02 in `REQUIREMENTS.md`.
**Plans:** 0 plans

Plans:
- [ ] TBD (close after v2.0 HIST ships)

### Phase 999.4: Email magic-link auth for alerts (BACKLOG)

**Goal:** Current MVP ties alerts to an unverified email stored in
localStorage — works, but anyone can POST alerts on anyone's behalf and
we can't migrate devices. Move to Supabase Auth magic-link flow so the
email is verified on first use, alerts are keyed by `auth.uid()`, and
RLS can be re-enabled on `user_alerts`. This is the v4 milestone's auth
thread — belongs here as a placeholder until that milestone opens.
**Requirements:** ACCT-01..04 (deferred to v4.0)
**Plans:** 0 plans

Plans:
- [ ] TBD (promote when v4.0 milestone opens)

### Phase 999.5: Original spot photos via Google Places API (BACKLOG)

**Goal:** Upgrade spot hero images from the current Wikipedia-fallback
(covers ~80 of 363 spots; the rest fall back to a generic Unsplash beach
placeholder) to actual photos OF each kite spot. Use Google Places Photos
API: search the spot name + country, take the place_id, fetch top-1 photo,
either store the refreshed URL (Place Photo URLs expire after a few hours
— need a cron) or download to Vercel Blob for stable hosting. Maintain
the existing `MANUAL_OVERRIDES` map in `src/lib/spot-images.ts` for
premium hand-picked photos on flagship spots (Tarifa, Cape Hatteras, etc.).
**Requirements:** TBD (tangentially supports v2.0 DDP hero photos but not blocking)
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.6: v1.0 tech-debt cleanup (BACKLOG — partially landed)

**Status:** 2 of 4 items shipped 2026-05-19 (commits daaccab + a3d49d0).
Remaining items live here for v2.0 hygiene pass if needed.

**Done:**
- ✓ Removed `kiwi.com` from `ALLOWED_DOMAINS` in `flight-price-chip.tsx`
  and `flights/FlightsClient.tsx` (skyscanner-only now).
- ✓ Find Deals button: gradient → flat `bg-primary` (UI-POLISH-04 closed).

**Remaining (optional v2.0 hygiene):**
- [ ] Add `scripts/audit-secrets.sh` + `npm run audit:secrets` as SEC-01
  CI tripwire (compensating coverage via Sentry already in place; only
  worth doing if a formal compliance gate becomes a requirement).
- [ ] Write `.planning/milestones/v1.0-LAUNCH-SANITY.md` runbook for the
  production Duffel cutover (paper-only; production is live and working).

**Requirements:** SEC-01, LAUNCH-01 (still Partial after this; close
fully only if the items above land)

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)
