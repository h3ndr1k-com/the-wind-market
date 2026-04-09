# Project Research Summary

**Project:** Kite App — Phase 2 Flight Price Integration
**Domain:** Wind-first travel meta-search (informational flight prices + deep-link booking)
**Researched:** 2026-04-08
**Confidence:** MEDIUM-HIGH

---

## Executive Summary

Phase 2 adds flight prices alongside wind forecasts so destination cards rank by "best wind for your money." This is a read-only, informational integration — no in-app booking, no user accounts, no database. The approach mirrors how niche travel verticals like BookSurfCamps and OpenSnow succeed: go deep on the primary condition signal (wind), attach booking convenience as a layer on top, and never try to out-compete Skyscanner on breadth. The core moat is the wind × price combined ranking, which no competitor occupies.

The recommended integration path is Amadeus Self-Service for price lookups (2,000 free calls/month, same SDK upgrades to Phase 3 booking) with a Skyscanner affiliate deep-link as the "Book" CTA. Both the caching layer and rate limiter should use in-memory Map patterns for Phase 2 — matching the existing wind cache pattern — and migrate to Upstash Redis only when production traffic warrants it. The entire flight integration lives server-side: one new API route, one Amadeus wrapper lib, and two new client hooks. The existing wind experience is untouched and remains the fallback when flight data is unavailable.

The two highest risks are quota exhaustion (2,000 Amadeus calls/month disappear in ~80 page loads without aggressive caching) and API key exposure (Amadeus credentials must never carry the NEXT_PUBLIC_ prefix). Both are preventable from day one with the specific patterns identified in research. A third risk — sandbox prices looking plausible but being fake — requires explicit UI disclaimers before any public URL is shared.

---

## Key Findings

### 1. Which Flight API to Use

**Recommendation: Amadeus Self-Service** (amadeus npm v11.0.0)

- 2,000 free Flight Offers Search calls/month in both sandbox and production (STACK.md)
- No commercial contract required; single flightOffersSearch.get() call returns cheapest round-trip price
- Direct upgrade to Phase 3 booking: same SDK, same credentials, add flightOffers.pricing.post() + flightCreateOrders.post() (STACK.md, PITFALLS.md Pitfall 10)
- Duffel rejected: no free search tier, $3/confirmed booking — wrong fit for informational Phase 2 (STACK.md)
- Skyscanner Flights API rejected: requires manual partner approval; use their deep-link URL template (no API key) for the "Book" CTA instead (STACK.md)
- Kiwi Tequila is a valid free fallback if Amadeus sandbox quota runs out during development (STACK.md)

**Free-tier math:** 25 spots x 1 call per page load = 25 calls. Uncached, the monthly quota is gone in 80 page loads. Caching is mandatory, not optional.

### 2. Caching Strategy

**Recommendation: In-memory Map in module scope — same pattern as existing wind-api.ts**

- TTL: 10 minutes for Phase 2 informational display (ARCHITECTURE.md)
- Cache key: {origin}|{destination}|{depart}|{returnDate}|{adults}|{currency} uppercased (ARCHITECTURE.md)
- Store only the three fields FlightPriceChip needs: { amount, currency, deepLinkUrl } — never cache the full Amadeus offer object (ARCHITECTURE.md Anti-Pattern 5)
- Fallback on cache miss: call Amadeus, store result; on Amadeus error, store { result: null, reason: "api_error" } to prevent retry storms (ARCHITECTURE.md graceful degradation flow)
- Do NOT use Next.js 'use cache' or unstable_cache — per-instance in-memory, evicts on cold start (STACK.md)
- Migration path: when traffic exceeds ~500 users/day, swap the Map for Upstash Redis in flight-api.ts only — interface stays the same (ARCHITECTURE.md scaling table)

**Note on STACK.md vs ARCHITECTURE.md disagreement:** STACK.md recommends Upstash Redis from day one. ARCHITECTURE.md recommends starting with in-memory to avoid requiring external infra before the feature is validated. Decision: start with in-memory, matching the existing codebase pattern; add Upstash as a defined migration step in the roadmap.

### 3. Rate-Limit Strategy

**Recommendation: Custom in-memory sliding window — 20 requests/minute per IP**

- Implemented as a module-scoped Map in src/lib/flight-rate-limiter.ts (ARCHITECTURE.md)
- Applied inside the route handler (not Next.js Middleware) to avoid Vercel Hobby billing surprises (STACK.md)
- 20 req/min is permissive enough for a 25-spot page load burst while blocking hammering (ARCHITECTURE.md)
- Migration path: move to @upstash/ratelimit (same Redis instance as cache) when Upstash is provisioned (STACK.md)
- Critical: rate limiting must be live before the endpoint is deployed — the /api/wind endpoint already has this gap in CONCERNS.md; do not repeat it for a paid API (PITFALLS.md Pitfall 7)

### 4. Features: Phase 2 vs Deferred

**Must build (Phase 2 v1):**
- Origin airport input — persisted via URL param (primary) + localStorage (ARCHITECTURE.md)
- Round-trip "from approx. EUR X" price on destination cards — always with "approximate" qualifier (FEATURES.md, PITFALLS.md Pitfall 5)
- Wind x price combined ROI score — normalized, 60% wind / 40% price weighting, both components visible on every card (FEATURES.md, PITFALLS.md Pitfall 8)
- Price per kiteable hour — round_trip_price / kiteable_hours; guard division by zero; zero competition (FEATURES.md)
- Skyscanner deep-link CTA — URL template, no API key, opens pre-filled search (STACK.md)
- Graceful degradation — flight chip absent when API fails; wind-only ranking always works (FEATURES.md, ARCHITECTURE.md)
- /api/flights/price route with Zod validation + rate limiting (FEATURES.md P1 checklist)

**Add after Phase 2 validation (Phase 2.x):**
- "Shift your dates by N days" suggestion (plus/minus 3 day price batch)
- Price trend mini-chart on spot detail page
- Cheapest departure day within plus/minus 3 day window

**Explicit anti-features — do NOT build:**
- In-app flight booking end-to-end (Amadeus commercial contract + Stripe/PCI — Phase 3 only)
- Hotel search (separate API surface, doubles scope with zero wind-ROI contribution)
- Price alerts / notifications (requires user accounts — deferred)
- Multi-city / nomad trip builder (combinatorial API explosion, no DB yet)
- Price prediction / buy-now-or-wait (requires 12+ months historical data — architecturally impossible with Amadeus Self-Service)
- Interactive map with price overlay (Mapbox cost, Phase 3 stretch)
- Real-time price push / websocket (prices do not change in seconds; TTL cache is correct)
- Fare class filters (Amadeus Self-Service returns economy only; filter creates false expectations)

### 5. Phase 2 File Structure

**New files to create:**
- `src/app/api/flights/price/route.ts` — GET endpoint: Zod validate -> rate limit -> cache check -> Amadeus -> return
- `src/lib/flight-api.ts` — Amadeus SDK wrapper + in-memory cache + cheapest-price extractor
- `src/lib/flight-rate-limiter.ts` — in-memory sliding window rate limiter
- `src/hooks/useFlightPrice.ts` — client hook mirroring useWindData.ts pattern
- `src/hooks/useOriginAirport.ts` — URL param + localStorage state hook
- `src/components/ui/flight-price-chip.tsx` — atomic price display component (loading / unavailable / price states)

**Existing files to modify:**
- `src/lib/scoring.ts` — add combinedScore() function; do NOT change existing rankSpots()
- `src/types/index.ts` — add FlightPrice, FlightPriceQuery, CombinedRankedSpot interfaces
- `src/components/spots/spot-card.tsx` — conditionally render FlightPriceChip when origin is set
- `src/components/spots/spot-detail.tsx` — add flights section + Skyscanner deep-link button
- `src/components/home/roi-leaderboard.tsx` — accept optional flightPrices map; show price column
- `src/components/search/search-window.tsx` — add origin airport field
- `src/app/deals/DealsClient.tsx` — replace dummy estimatedCost with real price; add combined-score sort
- `src/app/HomeClient.tsx` — pass origin airport state down
- `.env.example` — add AMADEUS_CLIENT_ID, AMADEUS_CLIENT_SECRET, AMADEUS_HOSTNAME

All Amadeus credentials: AMADEUS_CLIENT_ID, AMADEUS_CLIENT_SECRET — never NEXT_PUBLIC_ prefix.

### 6. Top 5 Pitfalls Phase 2 Must Avoid

**P1 — BLOCKER: API key in client bundle** (PITFALLS.md Pitfall 6)
Never use NEXT_PUBLIC_AMADEUS_*. All Amadeus calls must originate from the API route only. Verify post-build: grep -r "your_client_id" .next/static/ must return nothing.

**P2 — BLOCKER: Unauthenticated endpoint as open proxy** (PITFALLS.md Pitfall 7)
Without rate limiting, a single scraper exhausts the monthly quota in minutes. Rate limiting must be live before the endpoint is deployed. The existing /api/wind has this gap; do not replicate it for a paid API.

**P3 — BLOCKER: 2,000 free calls gone in 80 page loads** (PITFALLS.md Pitfall 3)
Do not fetch prices for all 25 spots on page load. Fetch the top N by wind score (5–8), or trigger on user action. Cache aggressively. Debounce origin input at minimum 600ms.

**P4 — HIGH: Sandbox prices shown as real to users** (PITFALLS.md Pitfall 1)
Sandbox returns static non-live inventory. Prices can differ from Skyscanner by 50%+. Always label: "from approx. EUR X" + "prices updated N minutes ago". Add a visible "test prices" badge in non-production builds.

**P5 — HIGH: Opaque combined ranking destroys trust** (PITFALLS.md Pitfall 8)
Show both score components on every card — "Wind: 82 | Price: from EUR 210" not just "Score: 7.4". Normalize both to [0,1] before combining. Test edge cases: perfect wind at EUR 600 vs marginal wind at EUR 120.

**Also required (non-blockers):**
- Audit all 25 nearest_airport values in spots-data.ts against IATA database before launch (Pitfall 9)
- Cache entries must include flightOfferId and lastTicketingDate alongside price — Phase 3 needs these (Pitfall 10)

### 7. Build Order

Each step leaves the app deployable. (Source: ARCHITECTURE.md)

1. **Types** — add FlightPrice, FlightPriceQuery, CombinedRankedSpot to src/types/index.ts. Unblocks everything else.
2. **Scoring extension** — add combinedScore() to src/lib/scoring.ts. Pure function, unit-testable, zero UI change.
3. **Amadeus wrapper + cache** — src/lib/flight-api.ts. Install amadeus npm. Wire env vars. Test against sandbox.
4. **Rate limiter** — src/lib/flight-rate-limiter.ts. Pure utility, unit-testable.
5. **API route** — src/app/api/flights/price/route.ts. Wires steps 2–4. Verify: 400 on bad params, 429 on burst, 503 on killed key.
6. **State hooks** — useOriginAirport.ts then useFlightPrice.ts. No visual change yet.
7. **FlightPriceChip** — src/components/ui/flight-price-chip.tsx. Atomic, testable with mock data.
8. **UI integration** — in order: SearchWindow (origin input) -> SpotCard (price chip) -> ROI Leaderboard + DealsClient (combined score) -> SpotDetail (flights section + CTA). Verify at each step that wind-only path is pixel-identical to Phase 1 when origin is null.

**Pre-work before Step 3:** Audit all 25 nearest_airport IATA codes in spots-data.ts. Silent zero-result failures in production are worse than the time this takes.

### 8. Open Decisions

| Decision | Trade-off | Recommended default | When to revisit |
|----------|-----------|---------------------|-----------------|
| Cache layer: in-memory vs Upstash Redis | In-memory: zero infra cost, evicts on cold start. Upstash: persistent, shared, setup overhead before feature is validated. | Start in-memory. Define Upstash migration as a named roadmap step. | When Amadeus call count grows proportionally with page loads. |
| How many spots to fetch prices for | 25 calls per page load exhausts quota fast. Top 5 saves quota but may miss good wind + cheap price combos. | Fetch top 8 by wind score; lazy-load remainder on scroll/hover. | After launch, check if users scroll below position 8. |
| Combined score weights (60/40 wind/price) | Arbitrary until validated. Too much price weight = pure fare comparison. | 60% wind / 40% price default. Add user-adjustable slider as Phase 2.x. | First user research session after Phase 2 launch. |
| Origin airport autocomplete | iata-location (npm, tree-shakeable, thorough) vs hand-curated popular-airports.ts constant (~100 airports). | Hand-curated constant for Phase 2 (faster, sufficient coverage). | If users report their airport is missing. |
| Amadeus sandbox vs production for public URL | Sandbox prices are fake; any external user gets wrong prices. | Use sandbox for development and closed testing only; switch to production before sharing any URL externally. | When first external user is given access. |

---

## Implications for Roadmap

### Suggested Phase Structure

**Phase 2-A: Server foundation (no UI change)**
Rationale: API route, caching, rate limiting, and types are pure server-side with no user-visible output. Building and verifying this layer first means UI integration steps are de-risked.
Delivers: Callable GET /api/flights/price, Zod-validated, rate-limited, Amadeus-backed, gracefully degrading.
Implements: Build order steps 1–5.
Must avoid: Pitfalls P1 (key exposure), P2 (open proxy), P3 (quota math).
Research flag: Standard patterns — well-documented.

**Phase 2-B: Client hooks and atomic component**
Rationale: Hooks and the chip component can be built and visually tested in isolation before touching any existing component.
Delivers: useOriginAirport, useFlightPrice, FlightPriceChip — all independently testable.
Implements: Build order steps 6–7.
Must avoid: Breaking wind-only path when origin is null (ARCHITECTURE.md Anti-Pattern 4).
Research flag: Standard patterns — mirrors existing useWindData hook.

**Phase 2-C: UI integration and combined scoring**
Rationale: Wire the chip into all existing surfaces; add combined score to the ranking. This is the user-visible phase.
Delivers: Origin input in SearchWindow, price chips on SpotCard and SpotDetail, combined-score sort on Deals page, price column in ROI Leaderboard.
Implements: Build order step 8 + combinedScore() wiring.
Must avoid: Opaque ranking (Pitfall P5), sandbox prices without disclaimer (Pitfall P4), airport code mismatches (Pitfall 9).
Research flag: Needs data validation sprint — audit 25 IATA codes in spots-data.ts before launch.

**Phase 2-D: Hardening and quota controls (pre-public)**
Rationale: Before sharing any URL externally, verify the "looks done but isn't" checklist. Switch from Amadeus sandbox to production.
Delivers: Production-ready endpoint, correct UI copy ("from approx."), verified key security, graceful degradation confirmed under test conditions.
Research flag: Standard checklist — no new patterns needed.

### Phase Ordering Rationale

- Server foundation before UI: the endpoint is the contract; UI conforms to it.
- Hooks and chip before page wiring: atomic components are safer to test in isolation than inside complex client components.
- Combined scoring is in Phase 2-C not 2-A because it requires both working price data (server) and UI (chip) to be meaningful.
- Hardening is its own step because "it works in dev" and "it is safe for real users" are distinct gates.

### Research Flags

Needs deeper research or validation during planning:
- **Phase 2-C (IATA audit):** The 25 nearest_airport codes in spots-data.ts are manually entered and unvalidated. Validate against Amadeus Airport Search API (free) before or during 2-C — treat as a required pre-launch task, not optional polish.
- **Phase 2-C (combined score weights):** The 60/40 split is a reasonable default but is arbitrary. Build in observability — log which sort mode users select. Add user-adjustable slider as a Phase 2.x follow-up.

Standard patterns (no research sprint needed):
- **Phase 2-A:** Amadeus SDK integration, Zod validation, in-memory rate limiting — all extensively documented.
- **Phase 2-B:** Hook pattern is identical to existing useWindData.ts. Chip is a stateless presentational component.
- **Phase 2-D:** Security checklist is standard Next.js serverless hygiene.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM-HIGH | Amadeus quota, Upstash pricing, and rate limits verified against official docs. Exact Amadeus overage per-call cost not publicly listed. |
| Features | HIGH | Table stakes from direct competitor analysis. Anti-features verified against API constraints. "Price per kiteable hour" confirmed absent from all competitors. |
| Architecture | HIGH | Blueprint grounded in existing codebase analysis. New components follow established useWindData / wind-api conventions. Data flow verified. |
| Pitfalls | HIGH | Amadeus-specific pitfalls verified against official Amadeus developer docs. Security patterns are standard and well-documented. |

**Overall confidence:** HIGH for the build approach; MEDIUM for quota sustainability at scale (depends on actual traffic and cache hit rate, unknown pre-launch).

### Gaps to Address

- **Amadeus overage pricing:** Exact cost-per-call above the free tier is not publicly listed. Verify at signup; set a monthly spending ceiling before any public launch.
- **IATA code quality in spots-data.ts:** Unknown until audited. Required pre-launch task in Phase 2-C.
- **Combined score formula validation:** The 60/40 weighting and price bracket thresholds are reasonable defaults but untested. Build in observability from day one.
- **Amadeus SDK version:** STACK.md cites v11.0.0; verify latest at install time. The amadeus-ts unofficial wrapper is explicitly rejected — use only the official amadeus npm.

---

## Sources

### Primary (HIGH confidence)
- Amadeus Self-Service developer docs — quota limits, rate limits, OAuth2 token lifetime, sandbox limitations
- Upstash Redis pricing page (March 2025) — 500K commands/month free tier confirmed
- Existing codebase — useWindData.ts, wind-api.ts, scoring.ts patterns verified by direct analysis

### Secondary (MEDIUM confidence)
- Duffel pricing page — $3/confirmed booking, excess search fee $0.005
- Skyscanner Partners portal — manual approval required; deep-link URL template confirmed public
- @upstash/ratelimit v2.0.8 — sliding window support confirmed; verify version at install
- iata-location npm — tree-shakeable, zero deps, daily OurAirports data; version unpinned

### Tertiary (LOW confidence / validate at implementation)
- Kiwi Tequila — free search on registration, commission-based; rate limits unverified
- Travelpayouts — cached price data from 7-day search history; acceptable for price trends only, not ranking
- Combined score weights (60/40 wind/price) — reasonable inference from wind-first product principle; no prior art for wind x price specifically

---

*Research completed: 2026-04-08*
*Ready for roadmap: yes*
