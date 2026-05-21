# Kite App

## What This Is

Kite App is a travel booking platform for kite surfers: find the best wind for the best price. Users type in dates and a home airport, the app ranks destinations by wind quality combined with flight cost, and ultimately lets them book the trip in one flow. Think Expedia meets Windy.com — wind-first travel planning that makes it bookable.

Currently live at [thewindmarket.com](https://thewindmarket.com) with 363 spots, 14-day wind forecasts, real Duffel flight prices, a Wind AI assistant, and a beta gate.

## Core Value

**"The best wind for your money."** When a kite surfer can't decide between spots and dates, Kite App should be the single place that answers "where should I go and how much will it cost?" in one screen. If everything else fails, the wind × price ranking has to work.

## Requirements

### Current Milestone: v2.0 — Destinations & Honest Trip Planning

**Opened:** 2026-05-20
**Status:** Planning → Phase 03.1
**Phases:** 6 (03.1 – 03.6) · **Plans:** 13 · **Requirements:** 25

**Thesis:** v1.0 ranks individual spots by wind × price from a single origin. In practice that produces (a) duplicate cards for spots that share an airport (two Aruba cards on /deals), (b) blank prices for tiny island airports with no ticketable inventory (BQU, UNI, VIL, REL), (c) a "cliff" where the top is 100% Caribbean from Montreal in winter and nothing else surfaces, (d) no recommendation across spots at one destination even though `usableDirections` already encodes it, and (e) no notion of a deal — only absolute price.

v2.0 reorganises the product from spot-first to destination-first. Cluster spots by airport + 120 km radius. Encode the realistic trip (commercial airport + transfer leg). Render one card per destination on /deals. New `/destinations/[id]` page surfaces the wind-direction-aware spot pick. Move ranking server-side over the full destination pool so windy destinations elsewhere surface. Log every Duffel price into a `flight_price_history` table; bump deals up the leaderboard.

**Target features:**
- One DestinationCard per airport-cluster on `/deals` (no more duplicate Aruba)
- Transfer field on `KiteSpot` (`fromAirport`, `mode`, `approxDurationHours`, `approxCostUsd`) — `+1h ferry` badge on cards, full trip line on spot detail
- New `/destinations/[id]` route with wind-direction-aware spot recommender
- Server-side `GET /api/destinations` endpoint + Supabase-backed wind cache cron, so ranking covers the full ~250–300 destination pool
- `flight_price_history` Supabase table, rolling 30/90-day median, `isDeal` flag at ≤70% of median, ~20% Wind Value rank boost for deals
- Single `useDeals()` client hook replaces the useWindData + ranker stack on `/deals` (kept on `/spots/[id]`)

**Out of scope:** in-app booking (v3), accounts / magic-link (v4), hotels (v5), real-time websocket prices, trip sharing.

See `.planning/REQUIREMENTS.md` and `.planning/ROADMAP.md` for the full breakdown.

### Validated

- ✓ Hardcoded destination catalogue (363 real kite spots with coordinates) — Phase 1 + v1.0
- ✓ 14-day wind forecast per spot via Open-Meteo (free, no key) — Phase 1
- ✓ In-memory wind data cache with 30-minute TTL — Phase 1
- ✓ Wind scoring algorithm (rideable hours, quality tiers) — Phase 1
- ✓ Destination ranking ("ROI leaderboard") against a search window — Phase 1
- ✓ Home page with hero banner, search bar, destination browser — Phase 1
- ✓ Spot detail page with 14-day forecast visualisation — Phase 1
- ✓ Kite / Wing / Windsurf sport-mode switching — Phase 1
- ✓ Quiver recommendation with rider-weight adjustment — Phase 1
- ✓ `/deals` page with wind/water/skill filters — Phase 1
- ✓ Mobile-first responsive design, Tailwind 4 — Phase 1
- ✓ `GET /api/flights/price` — secure, rate-limited, Zod-validated endpoint (Duffel via Kiwi pivot) — v1.0
- ✓ `useFlightPrice` + `useOriginAirport` hooks — graceful degradation when origin unset — v1.0
- ✓ `<FlightPriceChip />` — three-state: loading skeleton / unavailable / "from approx. EUR X" — v1.0
- ✓ Origin airport input wired to SpotCard, RoiLeaderboard, DealsClient, SpotDetail — v1.0
- ✓ "By Value" combined wind × price sort on /deals (60/40 weighting) — v1.0
- ✓ "Best Price" sort actually sorts by loaded price (PriceRegistry with useSyncExternalStore) — v1.0
- ✓ Price per kiteable hour metric on spot detail; Skyscanner deep-link Book CTA — v1.0
- ✓ Supabase L2 flight price cache + nightly Duffel cache warm-up cron — v1.0
- ✓ Currency conversion via Frankfurter — v1.0
- ✓ Wind AI assistant (Claude Haiku 4.5, marine-grounded) — v1.0
- ✓ Beta signup + password gate — v1.0
- ✓ 363-spot hero photos synced from Notion covers — v1.0
- ✓ Climatology explorer (Countries/Spots/Map views) — v1.0
- ✓ Sentry observability (client/server/edge) — v1.0
- ✓ SEO: robots/sitemap/OG metadata per page — v1.0
- ✓ Favorites journal + unified SpotDealCard with country flag + wind-value math — v1.0

### Active

- [ ] **v2.0 Phase 03.1** — Destination data model (DEST-01..04). See `.planning/REQUIREMENTS.md` for the 25 v2.0 requirements across DEST · XFER · DUI · DDP · SSR · HIST.

### Out of Scope

- **In-app flight booking** — deferred to v3.0. Needs Duffel commercial contract, Stripe/PCI, refund handling.
- **Hotel lookup** — deferred to v5.0. Flights first; hotels once flight UX is validated.
- **User accounts / Supabase auth** — deferred to v4.0. Beta gate + localStorage profile is sufficient for now.
- **Multi-city / nomad trip builder** — combinatorial call explosion. Anti-feature.
- **Price prediction / buy-now-or-wait** — requires 12+ months historical data. Anti-feature.
- **Native mobile app** — mobile-first web is sufficient. Defer.
- **Amadeus Self-Service** — signup closed (enterprise-only as of May 2026). Do not re-evaluate.
- **Kiwi.com Tequila** — previously evaluated and rejected; not approvable for this use case.

## Context

**Current state (2026-05-19, v1.0 shipped):** Live at thewindmarket.com. 363 kite spots, real Duffel flight prices, Wind AI chat, beta password gate, Sentry wired, Favorites journal, unified deal card. "Best Price" sort fixed at v1.0 close via PriceRegistry. No in-app booking, no user accounts (beta email model only), no hotel data.

**Tech environment:** Next.js 16 App Router, TypeScript strict mode, Tailwind 4, React 19, Supabase (alerts + L2 flight cache), Duffel (flight prices), Resend (alert emails), Sentry (observability). Deployed on Vercel.

**Known tech debt (v1.0 close):**
- `audit:secrets` CI tripwire script deferred — compensated by Sentry + .env.example discipline
- LAUNCH-SANITY runbook for production Duffel cutover deferred — prod is live and working
- `kiwi.com` allowlist leftover in 2 component files — trivial cleanup
- Phase 02.6 UI fixes never shipped — superseded by unrelated redesign
- No automated test suite (wind scoring, haversine math untested)
- In-memory wind cache doesn't share across Vercel serverless instances

**Community / market context:** Kitesurfers use Windy, Ikitesurf, Windguru for wind and Skyscanner/Google Flights for price. No single tool combines them for this sport with a combined ranking. The moat is the wind × price ranking + the curated kite-spot data.

## Constraints

- **Tech stack:** Next.js 16 + TypeScript + Tailwind 4 — Vercel-optimized, mobile-first.
- **Budget:** Duffel pay-per-call (verify commercial rate before scaling). Supabase free tier. Open-Meteo free. No infra beyond Vercel Hobby until v2.0 proves traction.
- **Security:** Duffel/Supabase keys are server-only. Rate-limiting on all paid-API routes. RLS on Supabase tables.
- **Performance:** Mobile-first. Cache aggressively (wind 30min, flights 10min, Supabase L2).
- **Scope discipline:** Every feature must pass the Core Value filter — does it help a kite surfer find and get to good wind for their money?

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Flight prices before user accounts (v1.0 scope) | Prices unlock more value than persistence for an unvalidated product | ✓ Good — ranking is compelling |
| Dates-first as the primary flow | "Where should I go in October?" is the core question | ✓ Good |
| Deep-link out (Skyscanner) before in-app booking | Validate the ranking before commercial booking infra | ✓ Good |
| Kiwi Tequila → Duffel pivot (away from Amadeus) | Amadeus Self-Service signup closed enterprise-only May 2026 | ✓ Good — Duffel has better inventory |
| Each card owns its own `useFlightPrice` call | Avoids hooks-in-loop; simpler than hoisting state to parent | ⚠️ Revisited — caused bestPrice sort to fall back; resolved by PriceRegistry pattern at v1.0 close |
| `useSyncExternalStore` PriceRegistry for bestPrice sort | Lightweight context with per-spotId isolation — no re-render storms | ✓ Good — surgical fix, ~250 LOC, no architecture rewrite |
| In-memory flight cache first, Supabase L2 later | Matches wind-api.ts pattern; low complexity | ✓ Good — L2 added when needed |
| Wind AI grounded in marine/forecast data | More useful than generic kite info | ✓ Good — positive user signal |
| Beta password gate before public launch | Control exposure while features are half-baked | ✓ Good — correct call |
| combinedScore uses 60/40 wind/price weighting | Kite surfers care more about wind than cost | — Pending user validation |
| Accept paper-trail gaps and ship | Two audits found the same paperwork lag — at v1.0 close, backfilled retroactively and moved on | ✓ Good — pragmatic; sets baseline for v2.0 discipline |
| v2.0 destination model: cluster by airport + 120 km radius | Captures islands cleanly (one Aruba, one St Vincent), handles mainland multi-spot regions (Tarifa, Cape Hatteras). Manual override via `destinationId` in Notion for edge cases (shared airports across regions, mountain-separated zones) | — Pending v2.0 execution |
| v2.0 two-airport model: `nearestAirport` (commercial) + optional `transfer` block | Tiny island airports (BQU, UNI, VIL, REL) return no Duffel inventory. Real-world trip is fly-to-hub + ferry/drive. Encoding the local leg surfaces it in the UI as a trip plan instead of hiding spots behind a broken price chip | — Pending v2.0 execution |

---

*Last updated: 2026-05-20 at v2.0 milestone open*
