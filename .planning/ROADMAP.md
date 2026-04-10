# ROADMAP: Kite App

**Current milestone:** v2 — Flight Price Integration
**Defined:** 2026-04-09
**Core value:** "The best wind for your money."

---

## Milestone Overview

v2 adds flight prices alongside existing wind forecasts so every destination card and the deals leaderboard rank destinations by "best wind for your money" — the literal core value. The integration is read-only and informational: Amadeus Self-Service returns round-trip price estimates, a Skyscanner deep-link is the "Book" CTA, and no in-app booking or user accounts are introduced. When this milestone ships, a kite surfer can open the app, enter their home airport and travel dates, and see the 25 spots ranked by combined wind quality and flight affordability — which no competitor currently offers.

---

## Phase 1 — Foundation (shipped)

Reference only. See `.planning/PROJECT.md` Validated requirements section. Wind search, 25 spots, 14-day forecasts, scoring, deals page, quiver recommendation, and sport-mode toggle are live on Vercel. No auth, no database, no paid APIs.

---

## Phase 2.1 — Server Foundation

**Goal:** A secure, rate-limited, Zod-validated `GET /api/flights/price` endpoint exists, calls Amadeus via a cached wrapper, and is safe to deploy to production before any UI surface is wired.

**Requirements covered:**
FLAPI-01, FLAPI-02, FLAPI-03, FLAPI-04, FLAPI-05, FLAPI-06,
ROUTE-01, ROUTE-02, ROUTE-03, ROUTE-04, ROUTE-05, ROUTE-06, ROUTE-07,
RATE-01, RATE-02, RATE-03, RATE-06,
SEC-02, SEC-03, SEC-04,
OBS-01

**Plans:** 3 plans across 2 waves

- [ ] 02.1-01-PLAN.md — Types foundation + in-memory rate limiter (Wave 1)
- [ ] 02.1-02-PLAN.md — Middleware allowlist + Zod on wind route + .env.example (Wave 1, parallel)
- [ ] 02.1-03-PLAN.md — Amadeus wrapper + cache + GET /api/flights/price route (Wave 2)

**Deliverables:**
- `src/app/api/flights/price/route.ts` — new GET endpoint
- `src/lib/flight-api.ts` — Amadeus SDK wrapper with in-memory cache (10-min TTL)
- `src/lib/flight-rate-limiter.ts` — sliding-window rate limiter (20 req/min per IP)
- `src/types/index.ts` updated — `FlightPrice`, `FlightPriceQuery`, `CombinedRankedSpot` interfaces added
- `kite-app/.env.example` updated — `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `AMADEUS_HOSTNAME` entries added
- `src/app/api/wind/route.ts` updated — Zod validation retrofitted (closes CONCERNS.md gap)
- `src/middleware.ts` updated — default-deny scaffold added (empty allowlist, file exists for Phase 3 auth)

**Success criteria:**
- `curl "http://localhost:3000/api/flights/price?origin=AMS&destination=FUE&depart=2026-06-01&return=2026-06-08&adults=1&currency=EUR"` returns `200` with shape `{ amount, currency, deepLinkUrl, cachedAt, stale }` and a numeric `amount` from Amadeus sandbox
- `curl "http://localhost:3000/api/flights/price?origin=INVALID"` returns `400` with a descriptive error payload
- A burst of 25 rapid `curl` requests from the same IP within 60 seconds causes at least one `429` response
- `curl "http://localhost:3000/api/flights/price?origin=AMS&destination=FUE&depart=2026-06-01&return=2026-06-08&adults=1&currency=EUR"` called twice within 10 minutes returns identical `amount` and `cachedAt` (cache hit confirmed by identical timestamp)
- `grep -r "AMADEUS_CLIENT_ID\|AMADEUS_CLIENT_SECRET" .next/static/ 2>/dev/null` returns no matches after `npm run build`
- Server logs include a line matching `[amadeus] call#=` on cache miss and `cache_hit=true` on cache hit (OBS-01)

**Dependencies:** Phase 1

**Risks:**
- **P1 (BLOCKER):** Amadeus credentials must never carry `NEXT_PUBLIC_` prefix. Verify with the post-build grep above before any deployment.
- **P2 (BLOCKER):** Rate limiter must be wired inside the route handler (not middleware) to avoid Vercel Hobby billing. The limiter must be live before the endpoint is deployed — never deploy the route without it.
- **P3 (BLOCKER):** Cache is mandatory, not optional — 25 uncached calls per page load exhausts the 2,000/month free quota in ~80 page loads.

**Out of scope for 2.1:**
- Any client-side UI change (no hook, no chip, no origin input)
- Combined scoring function (needs working price data to be meaningful — Phase 2.3)
- IATA code audit of `spots-data.ts` (Phase 2.3 pre-task)
- Amadeus production credentials (Phase 2.4)
- Upstash Redis migration (defined future step; trigger is real traffic, not Phase 2)

---

## Phase 2.2 — Client Hooks & Atomic Component

**Goal:** Two client hooks and one presentational component exist that fetch and display flight prices in isolation, with full graceful degradation when origin is unset or the API is unavailable — and the existing wind-only rendering path is pixel-identical to Phase 1 when no origin is provided.

**Requirements covered:**
HOOK-01, HOOK-02, HOOK-03, HOOK-04,
UI-01, UI-02,
RATE-05,
FAIL-01, FAIL-02, FAIL-04

**Plans:** 1 plan in 1 wave

- [ ] 02.2-01-PLAN.md — useOriginAirport + useFlightPrice hooks + FlightPriceChip component (Wave 1)

**Deliverables:**
- `src/hooks/useOriginAirport.ts` — URL param (primary) + localStorage (secondary) persistence
- `src/hooks/useFlightPrice.ts` — mirrors `useWindData` pattern: loading / data / error states; returns `null` with no network call when origin is unset
- `src/components/ui/flight-price-chip.tsx` — three-state atomic component: loading skeleton / "price unavailable" (muted, unobtrusive) / "from approx. EUR X"
- `src/types/index.ts` updated if any hook-specific types are needed

**Success criteria:**
- Rendering `<FlightPriceChip />` with `status="loading"` displays a skeleton placeholder with no text
- Rendering `<FlightPriceChip />` with `status="unavailable"` displays a muted label (no red, no hard error text) — verify visually
- Rendering `<FlightPriceChip />` with `status="price" amount={210} currency="EUR"` displays the string `"from approx. EUR 210"` — verify by inspecting the DOM or Storybook-style render
- `useFlightPrice({ origin: undefined, destination: "FUE", depart: "2026-06-01", return: "2026-06-08" })` returns `{ data: null, loading: false, error: null }` and makes zero network requests (confirm via browser DevTools Network tab — no `/api/flights/price` call appears)
- `useOriginAirport()` called in a browser with no URL param and no localStorage entry returns `""` (empty string); after setting origin to `"AMS"`, reloading the page recovers `"AMS"` from localStorage
- Origin input is debounced: typing quickly into an origin field triggers at most one price fetch after a 600 ms pause (confirm with DevTools Network tab)
- With `origin=null`, every component that was wind-only in Phase 1 is pixel-identical (no layout shift, no placeholder gap)

**Dependencies:** Phase 2.1

**Risks:**
- **P2 (BLOCKER):** Hooks must call `/api/flights/price` only — never instantiate the Amadeus SDK or import `flight-api.ts` client-side.
- Wind-only path regression: adding a price chip conditionally must not introduce layout shift or placeholder gaps when `origin` is null. Each integration point requires a null-origin visual check.

**Out of scope for 2.2:**
- Wiring hooks or chip into any existing page/component (Phase 2.3)
- Combined scoring (Phase 2.3)
- Origin airport input field in `SearchWindow` (Phase 2.3)
- IATA audit (Phase 2.3 pre-task)

---

## Phase 2.3 — UI Integration & Combined Scoring

**Goal:** Flight prices are visible on every destination surface (cards, leaderboard, deals page, spot detail), the combined wind × price ranking is live, and all 25 IATA codes in `spots-data.ts` are verified before any external URL is shared.

**Requirements covered:**
FLAPI-07,
RATE-04,
UI-03, UI-04, UI-05, UI-06, UI-07, UI-08,
RANK-01, RANK-02, RANK-03, RANK-04, RANK-05, RANK-06,
FAIL-03,
OBS-02, OBS-03

**Deliverables:**
- `src/lib/scoring.ts` updated — `combinedScore(windScore, priceScore)` added (60/40 weighting, [0,1] normalized); existing `rankSpots` is not mutated
- `src/components/search/search-window.tsx` updated — origin airport field added
- `src/components/spots/spot-card.tsx` updated — conditionally renders `<FlightPriceChip />` when origin is set; null-origin path is pixel-identical to Phase 1
- `src/app/HomeClient.tsx` updated — passes origin airport state down
- `src/components/home/roi-leaderboard.tsx` updated — accepts optional `flightPrices` map, shows price column when present
- `src/app/deals/DealsClient.tsx` updated — replaces dummy `estimatedCost` with real `<FlightPriceChip />` values; adds "by value" combined-score sort mode
- `src/components/spots/spot-detail.tsx` updated — adds "Flights from [origin]" section with Skyscanner deep-link "Book" CTA; shows price per kiteable hour as secondary metric
- `spots-data.ts` IATA audit completed — all 25 `nearest_airport` codes verified against Amadeus Airport Search; invalid codes patched or marked "flights unavailable"

**Success criteria:**
- On the home page, setting origin to `"AMS"` and selecting dates causes `SpotCard` components to render `<FlightPriceChip />` with a price or "price unavailable" — wind-only cards shown before origin is set are layout-identical to Phase 1
- On the `/deals` page, selecting "by value" sort re-orders results by combined wind × price score; both wind score and price are visibly shown on each card (e.g., "Wind 82 · from EUR 210") — confirm no card shows only a numeric combined score without its components
- On any spot detail page, a "Flights from [origin]" section appears when origin is set and includes a "Book" CTA that opens Skyscanner with pre-filled params (verify the URL contains origin, destination, and dates)
- `grep -r "estimatedCost" src/app/deals/DealsClient.tsx` returns no matches referencing the dummy static cost calculation
- Price per kiteable hour appears on spot detail with a guard against zero kiteable hours (verify by loading a spot with a forecast that has zero kiteable hours — no division-by-zero crash or NaN displayed)
- `console.log` output for a `/deals` search includes a combined-score debug line for the top 3 spots (OBS-02)
- Page load fetches prices for at most 8 spots (the top 8 by wind score); remaining spots lazy-load on scroll or hover — confirm via DevTools Network tab that fewer than 9 `/api/flights/price` requests fire on initial load
- IATA audit: running `node -e "require('./src/lib/spots-data.ts')"` (or equivalent TS check) against the patched file shows no airport code that returns zero results from Amadeus Airport Search

**Dependencies:** Phase 2.2

**Risks:**
- **P4 (HIGH):** Sandbox prices are not live inventory and can differ from Skyscanner by 50%+. Every price surface must show "from approx." prefix. A visible "test prices" badge must appear in non-production builds.
- **P5 (HIGH):** Opaque combined ranking destroys trust. Both wind score and price must be visible on every ranked card. Normalized [0,1] scaling must be applied before combining — do not mix raw wind score (0–100) with raw price (EUR 0–2000).
- **IATA audit required before external sharing:** Silent zero-result Amadeus failures from bad airport codes are worse than the time the audit takes. Do the audit as the first task of this phase.
- Page load quota math: fetching all 25 spots uncached = 25 Amadeus calls. Cap at top 8 by wind score (RATE-04).

**Out of scope for 2.3:**
- Switching from Amadeus sandbox to production credentials (Phase 2.4)
- "from approx." copy verification across all surfaces (Phase 2.4 gate check)
- "test prices" badge implementation (Phase 2.4)
- User-adjustable wind/price weight slider (v2 requirement ADJ-01)
- Date-flexibility price suggestions (v2 requirement FLEX-01)

**Plans:** 4 plans across 3 waves

Plans:
- [ ] 02.3-01-PLAN.md — IATA audit (spots-data.ts) + combinedScore() pure function (Wave 1)
- [ ] 02.3-02-PLAN.md — SearchWindow origin field + HomeClient origin wiring + SpotCard chip + RoiLeaderboard price column (Wave 2)
- [ ] 02.3-03-PLAN.md — DealsClient combined sort + real FlightPriceChip + OBS-02/03 logs (Wave 3)
- [ ] 02.3-04-PLAN.md — SpotDetail flights section + Skyscanner Book CTA + price/kiteable-hour (Wave 3)

---

## Phase 2.4 — Hardening & Pre-Public Launch

**Goal:** The app passes a security and accuracy gate — production Amadeus credentials are wired, all price surfaces carry correct disclaimers, no credentials leak into the client bundle, and graceful degradation is confirmed under simulated failure — making it safe to share any URL externally.

**Requirements covered:**
FLAPI-08,
SEC-01,
LAUNCH-01, LAUNCH-02, LAUNCH-03, LAUNCH-04

**Deliverables:**
- Production Amadeus credentials provisioned in Vercel env vars and tested against live price sanity checks
- `kite-app/.env.example` confirms `AMADEUS_HOSTNAME=api.amadeus.com` for production
- Post-build credential leak verification documented and passing
- "Test prices" badge component visible in non-production builds (condition: `process.env.NODE_ENV !== 'production'`)
- All 25 spot IATA codes confirmed passing with production Amadeus (any sandbox-only gaps addressed)
- Graceful degradation confirmed: disabling Amadeus credentials and loading the app shows wind-only view identical to Phase 1 with "price unavailable" chips — no crashes, no blocked renders

**Success criteria:**
- `grep -r "AMADEUS_CLIENT_ID\|AMADEUS_CLIENT_SECRET\|your_client_id\|your_client_secret" .next/static/` after `npm run build` returns zero matches (SEC-01)
- Loading the deployed Vercel production URL with a valid origin and dates shows a real price (not sandbox static value) that is in a plausible range for that route (e.g., AMS→FUE in June should not be EUR 0 or EUR 50,000) (LAUNCH-01)
- Every price surface in production shows "from approx." prefix — manually check home page cards, deals page, and spot detail (LAUNCH-02)
- A non-production build (e.g., `NODE_ENV=development npm run dev`) shows a visible "test prices" badge on at least one price surface (LAUNCH-03)
- Spots with no valid IATA match show "flights unavailable" gracefully (no blank white area, no JS error in console) (LAUNCH-04)
- Setting `AMADEUS_CLIENT_ID=""` and `AMADEUS_CLIENT_SECRET=""` in `.env.local` and running `npm run dev`, then loading the home page, shows the wind leaderboard and cards without any flight price content — no global spinner blocks the page, no React error boundary triggers (FAIL-01 confirmation)

**Dependencies:** Phase 2.3

**Risks:**
- **P1 (BLOCKER):** The post-build grep for credentials is the final gate. Do not share any external URL until this passes.
- **P4 (HIGH):** Switching from sandbox to production Amadeus may surface previously hidden IATA mismatches or quota differences. Build in a one-day soak with production credentials before external sharing.
- Amadeus overage pricing above the free tier is not publicly listed — verify the per-call cost at account sign-up and set a monthly spending ceiling before enabling the production endpoint.

**Out of scope for 2.4:**
- Upstash Redis migration (future milestone trigger: real traffic)
- User-adjustable score weights (v2 ADJ-01)
- Date-flexibility price comparisons (v2 FLEX-01)
- In-app booking flow (v3 BOOK-*)
- User accounts / Supabase (v2 ACCT-*)

---

## Future Milestones (placeholders)

### v3 — Real Booking

Full in-app flight booking via Duffel (preferred over Amadeus enterprise for lower commercial overhead). Requires Stripe/PCI integration, order confirmation emails, refund and schedule-change handling, and travel-seller T&Cs. Only viable after v2 proves the wind × price ranking is compelling to real users. The same Amadeus SDK used in v2 can upgrade to `flightOffers.pricing.post()` + `flightCreateOrders.post()` if the Amadeus path is chosen over Duffel.

### v4 — Accounts & Persistence

Supabase integration (spots table with UUID PKs, user accounts via email/password, saved searches, favourite spots, wind alerts). This was the original "Phase 2" in `CLAUDE.md` before the 2026-04-09 scope decision to ship prices first. Revisit when repeat-user behaviour signals that persistence is the next unlock.

### v5 — Hotels

Hotel lookup per spot via Booking.com or a comparable API, with a combined trip-cost (flight + hotel) ranking. Adds a second paid API surface and doubles booking complexity — defer until flight integration is stable and the user pattern for accommodation browsing is validated.

### v6 — Community

User-submitted spot reviews, community spot additions with moderation, social features (following, trip reports). Requires accounts (v4) as a prerequisite. The mock data in `community-data.ts` and the placeholder community page are already scaffolded; replace with real Supabase queries when the time comes.

---

## Coverage Audit

| Requirement | Phase | Status |
|---|---|---|
| FLAPI-01 | 2.1 | Pending |
| FLAPI-02 | 2.1 | Pending |
| FLAPI-03 | 2.1 | Pending |
| FLAPI-04 | 2.1 | Pending |
| FLAPI-05 | 2.1 | Pending |
| FLAPI-06 | 2.1 | Pending |
| FLAPI-07 | 2.3 | Pending |
| FLAPI-08 | 2.4 | Pending |
| ROUTE-01 | 2.1 | Pending |
| ROUTE-02 | 2.1 | Pending |
| ROUTE-03 | 2.1 | Pending |
| ROUTE-04 | 2.1 | Pending |
| ROUTE-05 | 2.1 | Pending |
| ROUTE-06 | 2.1 | Pending |
| ROUTE-07 | 2.1 | Pending |
| RATE-01 | 2.1 | Pending |
| RATE-02 | 2.1 | Pending |
| RATE-03 | 2.1 | Pending |
| RATE-04 | 2.3 | Pending |
| RATE-05 | 2.2 | Pending |
| RATE-06 | 2.1 | Pending |
| HOOK-01 | 2.2 | Pending |
| HOOK-02 | 2.2 | Pending |
| HOOK-03 | 2.2 | Pending |
| HOOK-04 | 2.2 | Pending |
| UI-01 | 2.2 | Pending |
| UI-02 | 2.2 | Pending |
| UI-03 | 2.3 | Pending |
| UI-04 | 2.3 | Pending |
| UI-05 | 2.3 | Pending |
| UI-06 | 2.3 | Pending |
| UI-07 | 2.3 | Pending |
| UI-08 | 2.3 | Pending |
| RANK-01 | 2.3 | Pending |
| RANK-02 | 2.3 | Pending |
| RANK-03 | 2.3 | Pending |
| RANK-04 | 2.3 | Pending |
| RANK-05 | 2.3 | Pending |
| RANK-06 | 2.3 | Pending |
| FAIL-01 | 2.2 | Pending |
| FAIL-02 | 2.2 | Pending |
| FAIL-03 | 2.3 | Pending |
| FAIL-04 | 2.2 | Pending |
| SEC-01 | 2.4 | Pending |
| SEC-02 | 2.1 | Pending |
| SEC-03 | 2.1 | Pending |
| SEC-04 | 2.1 | Pending |
| OBS-01 | 2.1 | Pending |
| OBS-02 | 2.3 | Pending |
| OBS-03 | 2.3 | Pending |
| LAUNCH-01 | 2.4 | Pending |
| LAUNCH-02 | 2.4 | Pending |
| LAUNCH-03 | 2.4 | Pending |
| LAUNCH-04 | 2.4 | Pending |

**Total v1 requirements:** 53
**Mapped:** 53 ✓
**Unmapped:** 0

---

*Roadmap created: 2026-04-09*
*Phase 2.1 plans added: 2026-04-08*
*Phase 2.2 plans added: 2026-04-08*
