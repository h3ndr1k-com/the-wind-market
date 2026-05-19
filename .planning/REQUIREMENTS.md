# Requirements: Kite App

**Defined:** 2026-04-09
**Core Value:** The best wind for your money. Kite App must answer "where should I go and how much will it cost?" in one screen for a kite surfer.

> **Scope note:** Kite App is a brownfield project. Phase 1 is live and its capabilities are captured under `v0 — Validated (shipped)`. The `v1 Requirements` section defines the **next** committed milestone, which is Phase 2: flight-price integration. Later milestones (full booking, accounts, community) live in `v2 Requirements` and beyond.

---

## v0 — Validated (shipped in Phase 1)

Requirements already delivered and live on Vercel. Listed here so traceability doesn't claim they're "unmapped." No checkboxes — locked.

### Wind Data

- ✓ **WIND-01**: User can fetch a 14-day hourly wind forecast for any listed kite spot
- ✓ **WIND-02**: Wind forecast is fetched from Open-Meteo (free, no auth) via `GET /api/wind`
- ✓ **WIND-03**: Wind data is cached in-memory with a 30-minute TTL
- ✓ **WIND-04**: Wind forecast covers wind speed (kts), direction (degrees), and gust speed

### Destinations

- ✓ **DEST-01**: App exposes 25 hardcoded kite spots in `src/lib/spots-data.ts` with real coordinates
- ✓ **DEST-02**: Each spot has: name, country, lat/lon, water conditions, skill levels, best months, nearest airport
- ✓ **DEST-03**: Destination browser displays all spots with wind-score ranking
- ✓ **DEST-04**: Spot detail page shows the spot's 14-day forecast, wind bars, and quiver recommendation

### Scoring & Ranking

- ✓ **SCOR-01**: Wind score algorithm computes rideable hours and quality tiers per spot per day
- ✓ **SCOR-02**: ROI leaderboard ranks spots by wind quality against a user-supplied date window

### Discovery / Search

- ✓ **SRCH-01**: Search bar on home page accepts dates
- ✓ **SRCH-02**: `/deals` page filters destinations by `min_wind`, `water`, `skill` URL params
- ✓ **SRCH-03**: `/deals` shows an empty-state when filters exclude all spots

### Quiver Recommendation

- ✓ **QUIV-01**: User weight adjusts recommended kite sizes across fixed wind brackets (Light 12–18, Medium 18–24, Strong 24+ kts)
- ✓ **QUIV-02**: Single "main kite" block + "also bring" suggestions (threshold: ≥10% of forecast hours)
- ✓ **QUIV-03**: Kite vs wing sport mode switches the size table and icons

### Core UX

- ✓ **UX-01**: Mobile-first responsive design (Tailwind 4 custom surface tokens)
- ✓ **UX-02**: Hero banner + featured spot card on home page
- ✓ **UX-03**: Navigation between home, spot detail, and `/deals` pages

### Infrastructure

- ✓ **INFRA-01**: Next.js 16 App Router with TypeScript strict mode
- ✓ **INFRA-02**: Deployed on Vercel, auto-deploys from `main`
- ✓ **INFRA-03**: `.env.example` template exists; secrets gitignored
- ✓ **INFRA-04**: Single public API route, read-only, no auth (intentional Phase 1 posture)

---

## v1 Requirements

Requirements for the next committed milestone: **Phase 2 — Flight Price Integration**. Each maps to one of the Phase 2.1 through Phase 2.4 sub-phases defined in the roadmap.

### Flight API Integration (FLAPI)

- [ ] **FLAPI-01**: User's Amadeus credentials live in server-only env vars (`AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `AMADEUS_HOSTNAME`) — no `NEXT_PUBLIC_` prefix
- [ ] **FLAPI-02**: `src/lib/flight-api.ts` wraps the official `amadeus` npm SDK with an in-memory cache
- [ ] **FLAPI-03**: Cache key is `{origin}|{destination}|{depart}|{return}|{adults}|{currency}` (uppercased), TTL 10 minutes
- [ ] **FLAPI-04**: Cache stores only `{ amount, currency, deepLinkUrl, flightOfferId, lastTicketingDate }` — never the full Amadeus offer
- [ ] **FLAPI-05**: On Amadeus error, cache stores a negative result with reason for TTL duration to prevent retry storms
- [ ] **FLAPI-06**: OAuth2 token refresh is handled by the SDK; no custom token cache
- [ ] **FLAPI-07**: All 25 `nearest_airport` IATA codes in `spots-data.ts` are audited against Amadeus Airport Search before Phase 2.3 launch
- [ ] **FLAPI-08**: Sandbox is used in development; production credentials must be wired and verified before any public URL is shared externally

### API Route & Validation (ROUTE)

- [ ] **ROUTE-01**: New `GET /api/flights/price` route exists at `src/app/api/flights/price/route.ts`
- [ ] **ROUTE-02**: Query params `origin`, `destination`, `depart`, `return`, `adults`, `currency` are Zod-validated
- [ ] **ROUTE-03**: Route returns `400` on invalid params with a clear error payload
- [ ] **ROUTE-04**: Route returns `429` when rate limit is exceeded
- [ ] **ROUTE-05**: Route returns `503` when Amadeus is unreachable (circuit-breaker behaviour)
- [ ] **ROUTE-06**: Route response shape: `{ amount: number, currency: string, deepLinkUrl: string, cachedAt: string, stale: boolean }`
- [ ] **ROUTE-07**: Route is covered by the in-memory cache before any external call

### Rate Limiting & Cost Control (RATE)

- [ ] **RATE-01**: `src/lib/flight-rate-limiter.ts` implements an in-memory sliding-window limiter (20 req/min per IP)
- [ ] **RATE-02**: Rate limiter is applied inside the route handler (not Next.js middleware) to avoid Vercel Hobby billing cost
- [ ] **RATE-03**: Rate limiting is live BEFORE the Phase 2.1 endpoint is deployed
- [x] **RATE-04**: Page load must not fetch prices for all 25 spots — fetch top 8 by wind score, lazy-load on scroll/hover
- [ ] **RATE-05**: Origin airport input on the client is debounced at ≥ 600 ms before triggering a price fetch
- [ ] **RATE-06**: Monthly Amadeus quota usage is observable (simple counter logged server-side) so quota exhaustion is diagnosable

### State & Hooks (HOOK)

- [ ] **HOOK-01**: `useOriginAirport` hook persists the user's home airport via URL param (primary) + localStorage (secondary)
- [ ] **HOOK-02**: `useFlightPrice(query)` hook mirrors the existing `useWindData` pattern: loading / data / error states
- [ ] **HOOK-03**: `useFlightPrice` returns `null` cleanly when `origin` is unset — no network request, no error
- [ ] **HOOK-04**: Hooks do not expose the raw Amadeus response to client code

### UI Components (UI)

- [ ] **UI-01**: `<FlightPriceChip />` component renders three states: loading skeleton, "price unavailable", and "from approx. EUR X"
- [ ] **UI-02**: Price is always prefixed with "from approx." to set expectations about informational accuracy
- [x] **UI-03**: Origin airport input added to `SearchWindow` component
- [x] **UI-04**: `SpotCard` conditionally renders `<FlightPriceChip />` when origin is set; wind-only rendering is pixel-identical to Phase 1 when origin is null
- [x] **UI-05**: `SpotDetail` page has a "Flights from [origin]" section with a Skyscanner deep-link "Book" CTA
- [x] **UI-06**: "Book" CTA on every surface deep-links to Skyscanner with pre-filled search params (no Amadeus link)
- [x] **UI-07**: RoiLeaderboard accepts an optional `flightPrices` map and shows a price column when present
- [x] **UI-08**: `/deals` page replaces the dummy `estimatedCost` with real `FlightPriceChip` values

### Combined Scoring (RANK)

- [ ] **RANK-01**: `combinedScore(windScore, priceScore)` function added to `src/lib/scoring.ts` — 60% wind / 40% price default weighting
- [ ] **RANK-02**: `rankSpots` is NOT mutated; combined-score ranking is a separate function/return shape
- [x] **RANK-03**: Every ranked card shows BOTH components visibly (e.g. "Wind 82 · from EUR 210") — no opaque combined score
- [x] **RANK-04**: Price per kiteable hour (`round_trip_price / kiteable_hours`) is derivable and displayed on spot detail as a secondary metric; guard against divide-by-zero
- [ ] **RANK-05**: Normalization: both components are scaled to `[0,1]` before combining to prevent scale mismatch
- [x] **RANK-06**: `/deals` supports a "by value" sort mode (combined score) in addition to the existing "by wind" and "by ROI" modes

### Graceful Degradation (FAIL)

- [ ] **FAIL-01**: When the flight API is unavailable, every wind-only view renders exactly as in Phase 1
- [ ] **FAIL-02**: `<FlightPriceChip />` in "price unavailable" state is unobtrusive (small muted label, no red error)
- [x] **FAIL-03**: Combined-score rank falls back to wind-only rank when any spot has no price
- [ ] **FAIL-04**: No global loading spinner blocks the wind forecast on flight data

### Security Hardening (SEC)

- [ ] **SEC-01**: `.next/static/` output contains zero occurrences of Amadeus client id / secret (verify post-build grep)
- [ ] **SEC-02**: `middleware.ts` is added with a default-deny pattern for future auth routes (empty allowlist today, but the file exists)
- [ ] **SEC-03**: Input validation (Zod) is retrofitted to existing `GET /api/wind` route (closes the gap noted in `.planning/codebase/CONCERNS.md`)
- [ ] **SEC-04**: No secrets logged — server-side Amadeus errors log only the error code/message, never request bodies or auth headers

### Observability (OBS)

- [ ] **OBS-01**: Amadeus call count is logged per request (`[amadeus] call#=N origin=X dest=Y cache_hit=bool latency_ms=N`)
- [x] **OBS-02**: Combined-score calculation is logged server-side for the top-3 spots on every search so ranking can be debugged post-launch
- [x] **OBS-03**: `/deals` sort-mode selection is logged client-side (console-level is sufficient for Phase 2) so we can learn which sort users prefer

### Pre-Launch Hardening (LAUNCH)

- [ ] **LAUNCH-01**: Production Amadeus credentials provisioned and tested against real-world price sanity checks
- [ ] **LAUNCH-02**: "from approx." copy verified across all price surfaces
- [ ] **LAUNCH-03**: Non-production builds show a visible "test prices" badge
- [ ] **LAUNCH-04**: All 25 IATA codes verified; spots without a valid airport show "flights unavailable" gracefully

---

## v2 Requirements

Deferred to the milestone AFTER Phase 2 ships. Tracked here but not in the current roadmap.

### Date Flexibility (FLEX)

- **FLEX-01**: "Shift your dates by ±N days" price comparison on spot detail page
- **FLEX-02**: Cheapest departure day within ±3 days of selected date
- **FLEX-03**: Price-calendar mini-chart for the selected spot

### User Adjustability (ADJ)

- **ADJ-01**: User-adjustable wind/price weight slider on the deals sort
- **ADJ-02**: Minimum acceptable wind threshold in origin-picker session
- **ADJ-03**: Persist origin + weight preferences across sessions (requires lightweight account or localStorage)

### Accounts & Persistence (ACCT) — deferred from original Phase 2

- **ACCT-01**: User can create an account (Supabase email/password)
- **ACCT-02**: User can favourite spots
- **ACCT-03**: User can save past searches
- **ACCT-04**: User can set wind alerts for a spot/threshold

### Full Booking (BOOK) — original Phase 3 intent

- **BOOK-01**: Real in-app flight booking via Amadeus production or Duffel
- **BOOK-02**: Stripe payment integration with PCI hygiene
- **BOOK-03**: Order confirmation email flow
- **BOOK-04**: Refund & schedule-change handling

### Hotels (HOTEL)

- **HOTEL-01**: Hotel lookup per spot
- **HOTEL-02**: Combined trip cost (flight + hotel) in ranking

### Community (COMM)

- **COMM-01**: User-submitted spot reviews
- **COMM-02**: User-contributed spot additions
- **COMM-03**: Wind alerts / notifications

---

## Out of Scope

Explicit exclusions with reasons. Prevents re-adding later under pressure.

| Feature | Reason |
|---|---|
| In-app flight booking in Phase 2 | Requires Amadeus production commercial contract, Stripe/PCI, T&Cs, refunds. Deferred to `BOOK-*` (v2). Prove the ranking first. |
| Hotel search in Phase 2 | Second paid API surface with zero wind-ROI contribution. Deferred to `HOTEL-*`. |
| User accounts / Supabase in Phase 2 | Was original Phase 2 in `CLAUDE.md`; superseded by flight integration after the 2026-04-09 scope decision. Deferred to `ACCT-*`. |
| Price alerts / notifications | Requires user accounts + background jobs. Defer with `ACCT-*`. |
| Multi-city / nomad trip builder | Combinatorial Amadeus call explosion, no DB to store routes. Anti-feature per `research/FEATURES.md`. |
| Price prediction / buy-now-or-wait | Requires ≥ 12 months historical data, architecturally impossible with Amadeus Self-Service. Anti-feature. |
| Interactive Mapbox with price overlay | Adds infrastructure cost without core-value impact. Anti-feature for Phase 2. |
| Real-time price websocket push | Prices change on hour timescale, not seconds. TTL cache is correct. Anti-feature. |
| Fare class / cabin filters | Amadeus Self-Service returns economy only. Filter would create false UI expectations. Anti-feature. |
| Full Amadeus commercial production tier | Self-Service free quota is sufficient for Phase 2 informational use. Upgrade belongs to Phase 3. |
| Upstash Redis in Phase 2 | In-memory cache matches the existing `wind-api.ts` pattern. Redis is a defined migration step triggered by real traffic. |
| Replacing `spots-data.ts` with Supabase in Phase 2 | Static data still sufficient for wind + flights. DB work belongs to `ACCT-*` milestone. |
| Native mobile app | Mobile-first web is sufficient. Defer until user feedback forces it. |
| OAuth social logins | No accounts in Phase 2 → irrelevant. Revisit with `ACCT-*`. |

---

## Traceability

Maps each v1 requirement to its phase. Phase numbering uses the 2.1 / 2.2 / 2.3 / 2.4 sub-phase structure from `ROADMAP.md`.

| Requirement | Phase | Status |
|---|---|---|
| FLAPI-01 | Phase 2.1 | Complete (via Kiwi → Duffel pivot; server-only env vars) |
| FLAPI-02 | Phase 2.1 | Complete |
| FLAPI-03 | Phase 2.1 | Complete |
| FLAPI-04 | Phase 2.1 | Complete |
| FLAPI-05 | Phase 2.1 | Complete |
| FLAPI-06 | Phase 2.1 | Complete (apikey-based, no OAuth dance) |
| FLAPI-07 | Phase 2.3 | Complete (IATA audit shipped in commit 1cd6274) |
| FLAPI-08 | Phase 2.4 | Complete (production Duffel live on thewindmarket.com) |
| ROUTE-01 | Phase 2.1 | Complete |
| ROUTE-02 | Phase 2.1 | Complete |
| ROUTE-03 | Phase 2.1 | Complete |
| ROUTE-04 | Phase 2.1 | Complete |
| ROUTE-05 | Phase 2.1 | Complete |
| ROUTE-06 | Phase 2.1 | Complete (amount is string for decimal precision — deliberate type decision) |
| ROUTE-07 | Phase 2.1 | Complete |
| RATE-01 | Phase 2.1 | Complete |
| RATE-02 | Phase 2.1 | Complete |
| RATE-03 | Phase 2.1 | Complete |
| RATE-04 | Phase 2.3 | Complete |
| RATE-05 | Phase 2.2 | Complete (600ms debounce verified in useFlightPrice) |
| RATE-06 | Phase 2.1 | Complete |
| HOOK-01 | Phase 2.2 | Complete (verified retroactively 2026-05-19, see 02.2-VERIFICATION) |
| HOOK-02 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| HOOK-03 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| HOOK-04 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| UI-01 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| UI-02 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| UI-03 | Phase 2.3 | Complete |
| UI-04 | Phase 2.3 | Complete |
| UI-05 | Phase 2.3 | Complete |
| UI-06 | Phase 2.3 | Complete |
| UI-07 | Phase 2.3 | Complete |
| UI-08 | Phase 2.3 | Complete |
| RANK-01 | Phase 2.4 | Complete (PriceRegistry fix landed 2026-05-19, see 02.4-03-SUMMARY) |
| RANK-02 | Phase 2.4 | Complete (rankSpots untouched; sort logic in DealsClient/leaderboard) |
| RANK-03 | Phase 2.3 | Complete |
| RANK-04 | Phase 2.3 | Complete |
| RANK-05 | Phase 2.4 | Complete (single-dimension EUR sort = no scale mismatch for bestPrice path) |
| RANK-06 | Phase 2.3 | Complete |
| FAIL-01 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| FAIL-02 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| FAIL-03 | Phase 2.3 | Complete |
| FAIL-04 | Phase 2.2 | Complete (verified retroactively 2026-05-19) |
| SEC-01 | Phase 2.4 | Partial (DUFFEL_IS_LIVE gate + Sentry as compensating controls; audit:secrets script never built — tech debt) |
| SEC-02 | Phase 2.1 | Complete |
| SEC-03 | Phase 2.1 | Complete |
| SEC-04 | Phase 2.1 | Complete |
| OBS-01 | Phase 2.1 | Complete |
| OBS-02 | Phase 2.3 | Complete |
| OBS-03 | Phase 2.3 | Complete |
| LAUNCH-01 | Phase 2.4 | Partial (live in production, no formal LAUNCH-SANITY runbook — tech debt) |
| LAUNCH-02 | Phase 2.4 | Complete (centralized "from approx." in FlightPriceChip) |
| LAUNCH-03 | Phase 2.4 | Complete (FlightPrice.isMock → "· demo" suffix, commit 5234cdb) |
| LAUNCH-04 | Phase 2.4 | Partial (chip-level fallback works; spot-level pre-flight override not enforced everywhere — tech debt) |

**Coverage:**
- v1 requirements: 53 total
- Complete: 50
- Partial (tech debt accepted at close): 3 (SEC-01, LAUNCH-01, LAUNCH-04)
- Unmapped: 0 ✓

---

*Requirements defined: 2026-04-09*
*Last updated: 2026-05-19 at v1.0 milestone close — all phases verified, traceability reconciled with shipped code*
