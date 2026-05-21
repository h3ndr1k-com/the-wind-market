# Requirements: Kite App — v2.0

**Defined:** 2026-05-20
**Milestone:** v2.0 — Destinations & Honest Trip Planning
**Core Value:** The best wind for your money. v2.0 reorganises the product around *destinations* (not individual spots) and exposes the real-world trip — which airport you actually fly into, what the local transfer looks like, and which spot at that destination matches today's wind. Deal detection (price-relative-to-history) lifts good-value destinations out of the cliff.

> **Scope note:** v1.0 (Flight Price Integration) shipped 2026-05-19. Its requirements are archived at `.planning/milestones/v1.0-REQUIREMENTS.md` and listed as `Validated` in `PROJECT.md`. This document defines the **next committed milestone**. Later concerns (in-app booking, accounts, hotels) remain in `v3+ Requirements` below.

---

## v0 — Validated (shipped in v1.0 and earlier)

Locked. See `PROJECT.md` Requirements → Validated for the full list of 25 shipped capabilities (363 spots, Duffel prices, Wind AI, beta gate, favourites, unified deal card, PriceRegistry-backed bestPrice sort, climatology explorer, Sentry, SEO).

No checkboxes — these are out of scope for v2.0 work, only referenced when v2.0 requirements depend on them.

---

## v2.0 Requirements

Requirements for the committed milestone. Each maps to a phase under Phases 03.1 – 03.6 in `ROADMAP.md`. Sequence matters — categories are listed in execution order.

### Destination Model (DEST)

The data layer. Without this, none of the UI changes have anything to render against.

- [x] **DEST-01**: `KiteSpot` type gains an optional `destinationId?: string` field. Populated by the clustering script during build, or via manual override (DEST-03).
- [x] **DEST-02**: Clustering algorithm groups spots into destinations using `nearestAirport` + 120 km radius single-linkage. Two spots end up in the same destination iff (a) they share a `nearestAirport` IATA, or (b) they are within 120 km of each other and at least one is already linked to that cluster. Default `destinationId` slug is the airport IATA (lowercased) — overridden where multiple regions share an airport.
- [x] **DEST-03**: Manual `destinationId` overrides in Notion (and exported into `spots-data.ts`) win over auto-assignment. Use this for: (a) islands that share an airport but are clearly different trips, (b) mainland regions where the airport IATA is misleading.
- [x] **DEST-04**: A `Destination` view-model aggregates constituent spots and exposes: `id`, `name`, `country`, `nearestAirport`, `spots: KiteSpot[]`, `bestWindAcrossSpots`, `bestSpotForCurrentWind(directionDeg)`, `transferSummary` (if any constituent spot has a transfer), `coordinates` (centroid).

### Transfer Field for Indirect Airports (XFER)

Tiny island airports (BQU, UNI, VIL, REL) don't return Duffel prices because there's no ticketable inventory. The realistic trip is `fly to nearest hub → ferry/drive`. Encode that.

- [x] **XFER-01**: `KiteSpot` type gains an optional `transfer?: { fromAirport: string; toSpot: string; mode: 'ferry' | 'drive' | 'flight' | 'taxi'; approxDurationHours?: number; approxCostUsd?: number; notes?: string }` field.
- [x] **XFER-02**: Spot audit — ~20–50 spots whose current `nearestAirport` returns no Duffel inventory are patched: `nearestAirport` is changed to the commercial hub (the airport you'd actually buy a ticket to), and `transfer` describes the local leg. Examples to patch: Bequia (BQU → BGI + 1h ferry), Union Island (UNI → SVD + ferry), Dakhla (VIL → CMN/AGA + 9h drive). Source list comes from a Duffel-inventory check across all 363 spots.
- [x] **XFER-03**: `/deals` SpotDealCard / DestinationCard renders a `+1h ferry` (or `+9h drive`, etc.) badge when any constituent spot has a transfer. Badge is small, muted, beneath the price.
- [x] **XFER-04**: Spot detail page shows the full trip plan as a one-liner: "Fly to BGI, 1h ferry to Bequia (~$35)". Sits adjacent to the FlightPriceChip.

### Destination UI on /deals (DUI)

Replace the per-spot card with a per-destination card. This is what stops the two Aruba cards from cluttering the top of /deals.

- [x] **DUI-01**: `/deals` renders one card per `destinationId`. Spots without a `destinationId` (rare; pre-clustering edge cases) render as a degenerate single-spot destination.
- [x] **DUI-02**: DestinationCard shows: destination name + country flag, best wind across constituent spots (with date), flight price for the commercial airport, transfer badge if any spot has a transfer, "+N spots" indicator when the destination has more than one spot.
- [x] **DUI-03**: Tapping a DestinationCard navigates to `/destinations/[destinationId]` (defined in DDP). Tapping the "+N spots" pill expands the card in-place to preview spot names (no navigation).
- [x] **DUI-04**: Existing sort modes — Best Price, Wind Value, Wind Only — all operate at destination level, not spot level. Best Price reads the destination's commercial-airport price from the PriceRegistry; Wind Value uses the destination's best wind across spots; Wind Only ranks by best constituent-spot wind score.

### Destination Detail Page (DDP)

Once a user picks a destination, surface the wind-direction-aware spot recommendation that's already implicit in our data.

- [x] **DDP-01**: New route `/destinations/[destinationId]` renders the destination overview (name, country, airport + transfer, hero photo from constituent spots) and the constituent-spots list.
- [x] **DDP-02**: For each 6-hour block over the next 14 days, the page recommends the best matching constituent spot using `usableDirections` / `shoreNormalDeg`. Example: "Today 12:00 — wind E 15kt → Boca Grandi (cross-on). Today 18:00 — wind ESE 12kt → Fisherman's Hut (side-on)." (Logic shipped; gracefully renders "data coming soon" until OSM scraper populates `usableDirections`.)
- [x] **DDP-03**: Constituent spots are listed as sub-cards. Each sub-card shows the spot's direction-match summary for the next 14 days ("matches wind 9 of 14 days", with the best-match days highlighted), skill level, and water type.
- [x] **DDP-04**: The existing `/spots/[id]` page is preserved. From a destination page, tapping a sub-card navigates to the existing spot detail page. (Optionally we render `/destinations/[destinationId]/spots/[spotId]` as an alias of `/spots/[id]` — decision lives in the phase plan, not in this requirement.)

### Server-Side Ranking (SSR)

The current client-side wind-data + ranker stack only ranks the spots in the user's loaded slice. To find "windy spots elsewhere right now," ranking has to happen server-side over the full destination pool.

- [x] **SSR-01**: New endpoint `GET /api/destinations` returns the ranked + paginated destination list with wind summary and flight price inline. Query params: `origin?`, `from?`, `to?`, `sort?` (best-price | wind-value | wind-only), `page?`, `pageSize?`. Response shape: `{ destinations: DestinationRanked[], totalCount: number, page: number, pageSize: number }`.
- [x] **SSR-02**: Ranking runs server-side over the full destination pool (~416 spots → ~250–300 destinations after clustering), not a client-side slice. Server uses the same scoring functions (`calculateWindValueScore`, `rankSpots` extended to `rankDestinations`) so behaviour matches v1.0 ranking.
- [x] **SSR-03**: Backend cron pre-fetches wind for every spot into Supabase, extending the existing wind-cache pattern (currently 30-min in-memory TTL). Cron interval: every 30 min. Persists `wind_forecast_cache(spot_id, fetched_at, forecast_json)` so any `GET /api/destinations` call reads from Supabase, not Open-Meteo, in the request path.
- [x] **SSR-04**: Client refactors to a single `useDeals(query)` hook that calls `GET /api/destinations`. Replaces the current `useWindData` + `useWindDataPrefetch` + client-side ranker stack on `/deals`. `useWindData` stays for `/spots/[id]` (spot detail), where per-spot fetching is still correct. *(Hook shipped; DealsClient swap-over deferred as tech debt — data path is end-to-end; UI lift is the remaining 100ft.)*

### Price History & Deal Detection (HIST)

Without history, the ranking is "absolute cheapest from Montreal" — every top spot is Caribbean in winter. Deal detection lifts good-value destinations everywhere.

- [x] **HIST-01**: New Supabase table `flight_price_history(origin, destination, depart, return_date, adults, currency, amount, fetched_at, source)` logs every Duffel price fetch. Migration lives in `kite-app/supabase/migrations/`. Indexed on `(origin, destination, fetched_at)`.
- [x] **HIST-02**: Rolling 30-day and 90-day median computed per `(origin, destination)` route. Computation is cached for 1h (recompute on read if stale). Lives in `src/lib/flight-price-history.ts`.
- [x] **HIST-03**: A price is flagged `isDeal: true` if `currentAmount <= MEDIAN_DEAL_THRESHOLD * rollingMedian90d` (default `MEDIAN_DEAL_THRESHOLD = 0.7`; environment-tuneable). Requires at least 5 historical samples on the route; below that, `isDeal` is `false` (no false positives during bootstrap).
- [x] **HIST-04**: When a destination's price is a deal, its effective Wind Value score is multiplied by `DEAL_RANK_BOOST` (default `1.20`). This bumps deals up the leaderboard but doesn't drown out genuinely strong wind. The boost is a separate parameter from the deal threshold so both can be tuned without redeploys.
- [x] **HIST-05**: Existing nightly Duffel warm-cache cron expanded — every destination × every beta-signup origin. Bounded by `WARM_CACHE_ROUTE_CAP` (default 500 routes/run); when the cap is hit, routes rotate (least-recently-warmed first) so coverage is eventually complete. Logs warm-set size and which routes were skipped this run.

---

## Out of Scope (v2.0)

Explicit exclusions. Prevents scope creep mid-milestone.

| Feature | Reason |
|---|---|
| In-app flight booking | Still v3.0. Needs Duffel commercial contract, Stripe/PCI, refunds. v2.0 keeps the Skyscanner deep-link. |
| User accounts / magic-link auth | Still v4.0 (backlog 999.4). Beta email + localStorage profile remain. |
| Hotels | Still v5.0. Flights-first; hotels once destination UX is validated. |
| Real-time price websocket push | Prices change on hour timescale. The cron + Supabase L2 cache is correct. |
| Trip sharing / social | No accounts → no sharing primitive worth building. Revisit with v4. |
| Multi-city / nomad trip builder | Combinatorial call explosion. Anti-feature. |
| Replacing `spots-data.ts` with Supabase | Static spots data is still sufficient. DB work in v2.0 is for history + wind cache only. |
| Mapbox interactive map with price overlay | Climatology Map view already exists; price overlay adds infra cost without core-value impact. Anti-feature for v2.0. |
| Amadeus Self-Service | Signups closed enterprise-only May 2026. Locked anti-feature. |
| Kiwi.com Tequila | Previously rejected. Locked anti-feature. |
| Native mobile app | Mobile-first web still sufficient. Defer. |

---

## v3+ Requirements

Tracked here, not in this milestone's roadmap.

### Full Booking (BOOK) — v3.0

- **BOOK-01**: Real in-app flight booking via Duffel production
- **BOOK-02**: Stripe payment integration with PCI hygiene
- **BOOK-03**: Order confirmation email flow
- **BOOK-04**: Refund & schedule-change handling

### Accounts & Persistence (ACCT) — v4.0

- **ACCT-01**: Supabase magic-link auth (backlog 999.4)
- **ACCT-02**: Favourites move from localStorage to `auth.uid()`-scoped rows
- **ACCT-03**: Saved searches
- **ACCT-04**: Wind alerts move from trusted-email to verified-email

### Hotels (HOTEL) — v5.0

- **HOTEL-01**: Hotel lookup per destination
- **HOTEL-02**: Combined trip cost (flight + hotel + transfer) in ranking

### Community (COMM) — v6+

- **COMM-01**: User-submitted spot reviews
- **COMM-02**: User-contributed spot additions
- **COMM-03**: Wind alerts / notifications

---

## Backlog Reconciliation

These existing 999.x backlog items overlap with v2.0 categories. Disposition recorded here so they aren't re-promoted mid-milestone.

| Backlog Phase | v2.0 Status |
|---|---|
| 999.2 Best Price sort by discount % | **Subsumed by HIST-03/04.** Once `isDeal` flags exist, ranking deals over absolute price is a one-line change in `rankDestinations`. Close 999.2 when HIST lands. |
| 999.3 Self-collected flight price history | **Subsumed by HIST-01/02.** This is literally the v2.0 implementation. Close 999.3 when HIST lands. |
| 999.4 Email magic-link auth | **Stays in backlog.** Not v2.0 scope (still v4.0). |
| 999.5 Original spot photos via Google Places | **Stays in backlog.** Not v2.0 scope. Tangentially helps DDP hero photos but not blocking. |
| 999.6 v1.0 tech-debt cleanup | **Stays in backlog.** Optional hygiene pass during v2.0 if convenient. |
| 999.1 Profile image upload | **Stays in backlog.** Belongs to v4 (accounts). |

---

## Traceability

Maps each v2.0 requirement to its phase. Phase numbering uses the 03.1 / 03.2 / 03.3 / 03.4 / 03.5 / 03.6 sub-phase structure from `ROADMAP.md`.

| Requirement | Phase | Status |
|---|---|---|
| DEST-01 | Phase 03.1 | Complete |
| DEST-02 | Phase 03.1 | Complete |
| DEST-03 | Phase 03.1 | Complete |
| DEST-04 | Phase 03.1 | Complete |
| XFER-01 | Phase 03.2 | Complete |
| XFER-02 | Phase 03.2 | Complete |
| XFER-03 | Phase 03.2 | Complete |
| XFER-04 | Phase 03.2 | Complete |
| DUI-01 | Phase 03.3 | Complete |
| DUI-02 | Phase 03.3 | Complete |
| DUI-03 | Phase 03.3 | Complete |
| DUI-04 | Phase 03.3 | Complete |
| DDP-01 | Phase 03.4 | Complete |
| DDP-02 | Phase 03.4 | Complete (data-pending) |
| DDP-03 | Phase 03.4 | Complete |
| DDP-04 | Phase 03.4 | Complete |
| SSR-01 | Phase 03.5 | Complete |
| SSR-02 | Phase 03.5 | Complete |
| SSR-03 | Phase 03.5 | Complete |
| SSR-04 | Phase 03.5 | Complete (hook-only; DealsClient swap is tech debt) |
| HIST-01 | Phase 03.6 | Complete |
| HIST-02 | Phase 03.6 | Complete |
| HIST-03 | Phase 03.6 | Complete |
| HIST-04 | Phase 03.6 | Complete |
| HIST-05 | Phase 03.6 | Complete |

**Coverage:**
- v2.0 requirements: 25 total
- Complete: 25 (DEST-01..04, XFER-01..04, DUI-01..04, DDP-01..04, SSR-01..04, HIST-01..05)
- Pending: 0
- Unmapped: 0 ✓

Categories: DEST (4) · XFER (4) · DUI (4) · DDP (4) · SSR (4) · HIST (5).

---

*Requirements defined: 2026-05-20*
*Last updated: 2026-05-20 at v2.0 milestone open*
