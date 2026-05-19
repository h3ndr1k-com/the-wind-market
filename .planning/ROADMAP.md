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

- [x] 02.1-01-PLAN.md — Types foundation + in-memory rate limiter (Wave 1)
- [x] 02.1-02-PLAN.md — Middleware allowlist + Zod on wind route + .env.example (Wave 1, parallel)
- [x] 02.1-03-PLAN.md — Amadeus wrapper + cache + GET /api/flights/price route (Wave 2)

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

**Plans:** 3/4 plans executed

Plans:
- [ ] 02.3-01-PLAN.md — IATA audit (spots-data.ts) + combinedScore() pure function (Wave 1)
- [x] 02.3-02-PLAN.md — SearchWindow origin field + HomeClient origin wiring + SpotCard chip + RoiLeaderboard price column (Wave 2)
- [x] 02.3-03-PLAN.md — DealsClient combined sort + real FlightPriceChip + OBS-02/03 logs (Wave 3)
- [x] 02.3-04-PLAN.md — SpotDetail flights section + Skyscanner Book CTA + price/kiteable-hour (Wave 3)

---

## Phase 2.4 — Hardening & Pre-Public Launch

> **Provider note (2026-04-23):** Plans and prose in this phase reference
> Amadeus for historical reasons. The shipped provider is **Duffel** (via
> a Kiwi Tequila interim pivot). Read every `AMADEUS_*` below as the
> corresponding `DUFFEL_*` env var; swap wording during planning.

**Goal:** The app passes a security and accuracy gate — production Duffel credentials are wired, all price surfaces carry correct disclaimers, no credentials leak into the client bundle, the combined wind × price sort actually sorts, and graceful degradation is confirmed under simulated failure — making it safe to share any URL externally.

**Requirements covered:**
FLAPI-08,
SEC-01,
LAUNCH-01, LAUNCH-02, LAUNCH-03, LAUNCH-04,
RANK-01, RANK-02, RANK-05 *(moved from 2.3 — bestPrice sort no-op)*

**Deliverables:**
- Production Duffel credentials provisioned in Vercel env vars and tested against live price sanity checks
- `kite-app/.env.example` confirms `DUFFEL_API_VERSION=v2` and instructs using a `duffel_live_*` token in production
- Post-build credential leak verification documented and passing (grep for `duffel_test_`, `duffel_live_`, and any legacy `KIWI_`/`AMADEUS_` prefixes)
- "Test prices" / demo badge visible whenever the server falls back to mock mode or runs against a test token
- All spot IATA codes confirmed against production Duffel
- Graceful degradation confirmed: disabling Duffel credentials shows wind-only view identical to Phase 1, no crashes
- **bestPrice sort fix:** `DealsClient.tsx` and `home/roi-leaderboard.tsx` parent sort must re-order on loaded prices (not fall back to windScore). Requires lifting price state from per-card to parent via a price registry/context or callback — pick the lightest option during planning
- **Stale allow-list cleanup:** drop `https://www.kiwi.com` from `ALLOWED_DOMAINS` in `src/components/ui/flight-price-chip.tsx` — no Kiwi URL is ever produced post-Duffel

**Success criteria:**
- `grep -rE "duffel_test_|duffel_live_|KIWI_TEQUILA_API_KEY|AMADEUS_CLIENT_" .next/static/` after `npm run build` returns zero matches (SEC-01)
- Loading the deployed Vercel production URL with a valid origin and dates shows a live Duffel price (not mock) in a plausible range (e.g., AMS→FUE in June ≠ EUR 0 or EUR 50,000) (LAUNCH-01)
- Every price surface shows "from approx." prefix — home cards, deals page, spot detail, trending row (LAUNCH-02)
- Test/mock prices show a visible "demo" indicator on at least one surface whenever the test token or mock fallback is in play (LAUNCH-03)
- Spots with no valid IATA match show "flights unavailable" gracefully (LAUNCH-04)
- On `/deals`, clicking the "bestPrice" sort button re-orders cards by loaded price ascending (not by windScore). Confirm with 3+ cards where wind-rank and price-rank differ (RANK-01/02/05)
- On the home-page ROI leaderboard, the "Best Price" sort mode re-orders the table rows by loaded price (not by windScore order)
- Disabling Duffel credentials (`DUFFEL_ACCESS_TOKEN=""` in `.env.local`) and running `npm run dev` shows wind-only home page with no spinner, no React error (FAIL-01 confirmation)
- `grep "kiwi.com" src/components/ui/flight-price-chip.tsx` returns no matches

**Dependencies:** Phase 2.3

**Plans:** 4 plans across 2 waves

- [ ] 02.4-01-PLAN.md — Secret hygiene + env docs + audit:secrets script (Wave 1)
- [ ] 02.4-02-PLAN.md — Cross-surface 'from approx.'/demo/unavailable audit + drop kiwi.com allow-list (Wave 1)
- [ ] 02.4-03-PLAN.md — PriceRegistry context + real bestPrice sort on /deals and home leaderboard (Wave 1)
- [ ] 02.4-04-PLAN.md — Production Duffel credentials + LAUNCH-01 sanity runbook (Wave 2, autonomous: false)

**Risks:**
- **P1 (BLOCKER):** The post-build grep for credentials is the final gate. Do not share any external URL until this passes.
- **P4 (HIGH):** Switching from test to production Duffel may surface hidden IATA mismatches or quota differences. Build in a one-day soak before external sharing.
- **P6 (NEW):** Lifting price state for the sort fix risks re-rendering every card on any single price load. Use a price registry / debounced state, not a naive `useState` in the parent. Profile re-renders before shipping.
- Duffel per-call pricing post-sandbox — verify the commercial rate and set a Vercel spend cap before enabling the production endpoint.

**Out of scope for 2.4:**
- Upstash Redis migration (future milestone trigger: real traffic)
- User-adjustable score weights (v2 ADJ-01)
- Date-flexibility price comparisons (v2 FLEX-01)
- In-app booking flow (v3 BOOK-*)
- User accounts / Supabase (v2 ACCT-*)

---

## Phase 2.5 — Documentation Alignment & Retro Verification

**Goal:** Close the paperwork gap surfaced by `/gsd-audit-milestone`. Plans, ROADMAP, REQUIREMENTS, and phase VERIFICATION.md files are consistent with the code actually shipped (Duffel provider, `calculateWindValueScore` function name), and Phase 02.2 and 02.3 get retrospective VERIFICATION.md reports derived from the integration checker's findings.

**Requirements covered:** None directly — this phase closes audit traceability gaps, it doesn't deliver new product.

**Deliverables:**
- Global naming pass: replace "Amadeus" with "Duffel" (and mark Kiwi as an interim pivot) across `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `.planning/PROJECT.md`, and existing plan docs — preserving the intent, not the prose
- Global function name pass: replace `combinedScore` with `calculateWindValueScore` references in spec files; document the richer input contract (`{avgWindKts, rideableHoursPct, estimatedFlightCost}`) in REQUIREMENTS.md near RANK-01
- Write `.planning/phases/02.2-client-hooks/02.2-VERIFICATION.md` retrospectively — paperwork-only; code is already integration-verified. Mark all Phase 2.2 REQs verified based on the integration report
- Write `.planning/phases/02.3-ui-integration/02.3-VERIFICATION.md` retrospectively. Split RANK findings clearly: RANK-03/04/06 satisfied; RANK-01/02/05 carried to Phase 2.4
- Update `REQUIREMENTS.md` traceability checkboxes per integration-checker findings (HOOK-01..04, UI-01/02, FAIL-01/02/04, RATE-05 flip `[ ]` → `[x]`)
- Add a "Provider pivots" note block near the top of ROADMAP.md explaining Amadeus → Kiwi → Duffel with commit SHAs

**Success criteria:**
- `grep -RE "Amadeus|AMADEUS" .planning/` returns only historical/change-log references; no active prose claims Amadeus is the provider
- `grep -R "combinedScore" .planning/` returns no matches in spec prose (only in retrospective change notes)
- `.planning/phases/02.2-client-hooks/02.2-VERIFICATION.md` exists with `status: passed` (retrospective) and references integration-checker evidence
- `.planning/phases/02.3-ui-integration/02.3-VERIFICATION.md` exists and clearly flags RANK-01/02/05 as deferred to 2.4
- `/gsd-audit-milestone` re-run after 2.4 + 2.5 completion yields `status: passed`

**Dependencies:** None (can run in parallel with 2.4 — no code conflicts)

**Risks:**
- **Low:** Risk of corrupting live spec during the global find/replace. Mitigation: do the edits in one commit per file so revert is cheap.

**Out of scope for 2.5:**
- Any code changes
- New plans or requirements
- Changes to archived milestone docs

---

## Phase 2.6 — UI Fixes

**Goal:** Close four locked UI polish decisions from Hendrik's 2026-04-24 PRD: (1) the home-page search card gets a thicker border + drop shadow so it lifts off the page in both modes; (2) dark-mode neutral buttons swap pure-black fill for lighter-gray `surface-container-high` so they read against the #000 page bg; (3) every neutral button site-wide picks up a contrast border via a new shared `.btn-neutral` utility (black border in light, white in dark, via the auto-inverting `--color-on-surface` token); (4) the Find Deals button drops its gradient for flat `bg-primary`.

**Requirements covered:** UI-POLISH-01 (search card visibility), UI-POLISH-02 (dark-mode neutral fill), UI-POLISH-03 (site-wide neutral border rule + `.btn-neutral` utility), UI-POLISH-04 (Find Deals solid blue). These are phase-local IDs (no match in REQUIREMENTS.md by design — this phase closes audit/polish gaps, not v1 product scope).

**Plans:** 2 plans across 2 waves

- [ ] 02.6-01-PLAN.md — Add `.btn-neutral` utility to globals.css + migrate neutral buttons in spot-alert-button, trending-spots, sport-toggle, and search-window (Wave 1, 6 tasks incl. visual checkpoint)
- [ ] 02.6-02-PLAN.md — search-window card border/shadow + Find Deals solid blue (Wave 2, 3 tasks incl. visual checkpoint)

**Deliverables:**
- `src/app/globals.css` — new `.btn-neutral` utility class inside the existing `@layer components` block; references `var(--color-surface-container-high)`, `var(--color-surface)`, `var(--color-on-surface)` for auto-inverting fill + border across themes
- `src/components/ui/spot-alert-button.tsx` — default "Alert me" button migrated to `.btn-neutral`
- `src/components/home/trending-spots.tsx` — carousel chevron-left/right buttons migrated to `.btn-neutral`
- `src/components/ui/sport-toggle.tsx` — inactive Kite/Wing/Windsurf chips migrated to `.btn-neutral` (active bg-primary branch untouched)
- `src/components/search/search-window.tsx` — Fixed/Flex date-mode chips (inactive), Water-Flat/Wave chips (inactive), Beginner/Intermediate/Advanced skill chips (inactive) migrated to `.btn-neutral`; card container (line 139) gets `border-2 border-outline-variant/40 shadow-xl`; Find Deals button (line 626) drops gradient for `bg-primary hover:bg-primary/90`

**Success criteria:**
- `grep -q "\.btn-neutral " src/app/globals.css` matches (utility class exists)
- `grep -q "border-2 border-outline-variant/40 shadow-xl" src/components/search/search-window.tsx` matches (card polished)
- `grep -q "bg-gradient-to-r from-primary to-primary-container" src/components/search/search-window.tsx` returns NO match (Find Deals gradient removed)
- `grep -c "btn-neutral" src/components/search/search-window.tsx` ≥ 5 (five inactive chip strings migrated)
- `cd kite-app && npm run build` passes with zero errors
- Visual check (Task 6 of Plan 01 + Task 3 of Plan 02) confirms contrast is clear in both dark and light modes, primary blue CTAs look identical to pre-phase, and the search card clearly lifts off the page

**Dependencies:** Phase 2.5 (paperwork alignment complete so audit-surfaced UI issues are stable)

**Out of scope:**
- New product features
- Any backend/API changes unrelated to UI defects
- Best Holiday Value spot photos (deferred in CONTEXT — imagery strategy is a separate pass)
- Shared `<Button>` React primitive (deferred — utility-class approach is sufficient for current button population, CLAUDE.md "no premature abstractions")
- Toggle/chip active-state review (deferred — CONTEXT flags it as a follow-up if the primary active state reads badly against the new neutral inactive state)
- `theme-toggle.tsx` ghost icon (intentionally excluded — icon-only ghost button has no fill/border to migrate)

---

## Phase 2.7 — Nav, Save Button, Favorites Journal & Unified Deal Card (INSERTED)

**Goal:** Capture retrospective scope from the 2026-04-27 session: rename "Destinations" → "Favorites" everywhere (top nav, bottom nav, profile heading), add an explicit Save button on the profile page wired to a new `useProfile.saveNow()` action, build a `/favorites` route that renders the user's `profile.favoriteSpots` as a read-only history journal, and unify the spot card on `/deals` + `/explore` into one shared 3-zone `SpotDealCard` component with country flag in the Wind chip, full "X% riding time" label, visible wind-value math under the stars (`<kts> × <currency> <price>`), and trip date range in the Flight zone.

**Requirements covered:** NAV-01, NAV-02, NAV-03, SAVE-01, SAVE-02, FAV-01, FAV-02, FAV-03, CARD-01, CARD-02, CARD-03, CARD-04, CARD-05, CARD-06, FLAG-01 (all phase-local — no v1 REQ-IDs in REQUIREMENTS.md by design; this phase closes UX gaps surfaced after Phase 2.4 launch).

**Plans:** 2 plans
- [ ] 02.7-01-PLAN.md — Nav rename + Save button + /favorites history-journal route
- [ ] 02.7-02-PLAN.md — Unified `SpotDealCard` (country flag, riding-time, math caption, date range) + `country-flag.ts` utility + orphan `spot-card.tsx` deletion + visual checkpoint

**Deliverables:**
- Renamed Destinations → Favorites in `src/components/layout/top-nav.tsx`, `src/components/layout/bottom-nav.tsx`, `src/components/profile/profile-favorite-spots.tsx`
- `saveNow()` action in `src/hooks/useProfile.ts` + primary Save button in `src/app/profile/ProfileClient.tsx`
- New route: `src/app/favorites/page.tsx` + `src/app/favorites/FavoritesClient.tsx`
- New shared component: `src/components/spots/spot-deal-card.tsx`
- New utility: `src/lib/country-flag.ts` (Unicode flag emoji from country name, regional-indicator math, no external deps)
- `src/app/deals/DealsClient.tsx` and `src/components/search/search-results.tsx` migrated to `SpotDealCard`
- Orphaned `src/components/spots/spot-card.tsx` deleted

**Success criteria:**
- Top nav and bottom nav both label the section "Favorites" and link to `/favorites`
- Profile page renders an explicit primary Save button that flashes the "Saved" pill via `saveNow()`
- `/favorites` lists `profile.favoriteSpots` sorted by `visitedAt` desc and shows an empty-state CTA back to `/profile`
- Both `/deals` and `/explore` use the same `SpotDealCard` with: flag-in-Wind-chip, full "X% riding time" label, `<kts> kts × <currency> <price>` math caption, and "Mon DD → Mon DD" date-range line when depart is set
- `src/components/spots/spot-card.tsx` no longer exists in the working tree
- `cd kite-app && npm run lint` and `cd kite-app && npm run build` both pass

**Dependencies:** Phase 2.6 (button/card-contrast polish lands first so the unified deal card inherits the new `.btn-neutral` rule and the corrected search-card outline)

**Out of scope:**
- Persistence to a real backend (favorites stay localStorage until v4 / accounts milestone)
- Wind/flight data on `/favorites` (the page is a read-only history journal)
- Splitting the unified card into a shared component beyond `SpotDealCard`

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
| RANK-01 | 2.4 | Pending (bestPrice sort no-op) |
| RANK-02 | 2.4 | Pending (bestPrice sort no-op) |
| RANK-03 | 2.3 | Complete |
| RANK-04 | 2.3 | Complete |
| RANK-05 | 2.4 | Pending (bestPrice sort no-op) |
| RANK-06 | 2.3 | Complete |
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
*Phase 2.6 added: 2026-04-24*

---

## Backlog

Parking lot for ideas that aren't ready for the active sequence. Numbered
999.x so they sit outside the normal flow. Promote with `/gsd-review-backlog`.

### Phase 999.1: Profile image upload (avatar) (BACKLOG)

**Goal:** Let users upload a profile picture via Supabase Storage. Render in
ProfilePreviewCard and TopNav. Needs an `avatars` bucket + upload policy, a
client-side file picker + crop/resize before upload, and an `avatar_url`
field added to `UserProfile`.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.2: Best Price sort by discount % (BACKLOG)

**Goal:** The `bestPrice` sort mode on /deals currently falls back to
`windScore` because live prices and price-analysis quartiles are fetched
per-card, unavailable at sort time. Lift both fetches up to DealsClient
so the sort can rank by true (median − current) / median discount. RANK-02
and RANK-05 in the requirement matrix reference this as "Pending".
**Requirements:** RANK-02, RANK-05
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.3: Self-collected flight price history (BACKLOG)

**Goal:** Amadeus Self-Service's new-signup closure killed our source of
"usually $X" quartile data. Build our own: log every Duffel price fetch
into a Supabase `flight_price_history` table, compute rolling 30/90-day
median per route, and replace the Amadeus-dependent badges on DealCard
with self-owned data. Takes 1–3 months of traffic to bootstrap enough
samples per route.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.4: Email magic-link auth for alerts (BACKLOG)

**Goal:** Current MVP ties alerts to an unverified email stored in
localStorage — works, but anyone can POST alerts on anyone's behalf and
we can't migrate devices. Move to Supabase Auth magic-link flow so the
email is verified on first use, alerts are keyed by `auth.uid()`, and
RLS can be re-enabled on `user_alerts`. This is the v4 milestone's auth
thread — belongs here as a placeholder until that milestone opens.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.5: Original spot photos via Google Places API (BACKLOG)

**Goal:** Upgrade spot hero images from the current Wikipedia-fallback
(covers ~80 of 339 spots; the rest fall back to a generic Unsplash beach
placeholder) to actual photos OF each kite spot. Use Google Places Photos
API: search the spot name + country, take the place_id, fetch top-1 photo,
either store the refreshed URL (Place Photo URLs expire after a few hours
— need a cron) or download to Vercel Blob for stable hosting. Maintain
the existing `MANUAL_OVERRIDES` map in `src/lib/spot-images.ts` for
premium hand-picked photos on flagship spots (Tarifa, Cape Hatteras, etc.).
Hendrik's intent (2026-04-28): "I want original pictures of the actual spot,
not generic." Defer until the wind+price MVP feels solid and there's
budget for the Places API ($200/month free tier covers ~5000 lookups).
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)
