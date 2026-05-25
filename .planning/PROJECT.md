# Kite App

## What This Is

Kite App is a travel booking platform for kite surfers: find the best wind for the best price. Users type in dates and a home airport, the app ranks destinations by wind quality combined with flight cost, and ultimately lets them book the trip in one flow. Think Expedia meets Windy.com — wind-first travel planning that makes it bookable.

Currently live at [thewindmarket.com](https://thewindmarket.com) with 284 destinations (416 spots), 14-day wind forecasts, real Duffel flight prices, a Wind AI assistant, and a beta gate.

## Core Value

**"The best wind for your money."** When a kite surfer can't decide between spots and dates, Kite App should be the single place that answers "where should I go and how much will it cost?" in one screen. If everything else fails, the wind × price ranking has to work.

## Requirements

### Current Milestone: v3.0 — Accounts & Profile Sync

**Opened:** 2026-05-22
**Status:** Planning → Phase 04.1
**Phases:** 4 (04.1 – 04.4) · **Plans:** 7 · **Requirements:** 24

**Thesis:** v2.0 closed with profiles still localStorage-only. Cross-device sync is the load-bearing unblock before public beta — without it, partners/friends on a different phone see an empty profile, and the gear/favorites/alerts loops don't compound. v3.0 ships magic-link auth + Supabase profile sync. Tight scope: no Google/Apple OAuth, no password reset, no profile photo upload (deferred to v4). The migration path was pre-written in `useProfile.ts:103–116` — this milestone executes it.

**Target features:**
- Supabase Auth magic-link via Resend SMTP (no passwords; magic-link IS recovery)
- New `profiles` table with RLS day-one, schema-mirroring the current `UserProfile` TypeScript type
- `useProfile()` rewrite: reads Supabase when authed, localStorage when not; debounced 600ms writes
- One-shot localStorage → Supabase migration on first authed login; Supabase wins on conflict
- Cross-tab + cross-device sync via Supabase Realtime
- Beta password gate replaced by magic-link verification; `BETA_INVITE_ONLY` mode merges with `beta_signups` by email
- Surface previously-silent localStorage save failures via persistent toast

**Out of scope:** Google/Apple OAuth, password auth, multi-device session UI, account deletion / GDPR data export, profile image upload (v4 / 999.1), alerts migration to auth.uid() (defer), in-app booking (v4 BOOK), hotels (v5).

See `.planning/REQUIREMENTS.md` and `.planning/ROADMAP.md` for the full breakdown.

### Validated

- ✓ Hardcoded destination catalogue (416 spots / 284 destinations) — v2.0
- ✓ 14-day wind forecast per spot via Open-Meteo (free, no key) — Phase 1
- ✓ 5-year `kiteableHoursByMonth` climatology (Open-Meteo archive) — v2.0
- ✓ In-memory wind data cache with 30-minute TTL — Phase 1
- ✓ Wind scoring algorithm (rideable hours, quality tiers) — Phase 1
- ✓ Destination clustering (airport + 120km single-linkage, 284 destinations) — v2.0
- ✓ Destination ranking ("ROI leaderboard") against a search window — Phase 1
- ✓ Home page with hero banner, search bar, destination browser — Phase 1
- ✓ `/deals` page — one DestinationCard per cluster, Wind Value / Wind Only / Best Price sorts — v2.0
- ✓ `/destinations/[id]` — destination detail page with wind-direction recommender — v2.0
- ✓ Transfer field: 18 spots rerouted through commercial hubs, "+1h ferry" badge + trip line — v2.0
- ✓ Spot detail page with 14-day forecast visualisation — Phase 1
- ✓ Kite / Wing / Windsurf sport-mode switching — Phase 1
- ✓ Quiver recommendation with rider-weight adjustment — Phase 1
- ✓ Mobile-first responsive design, Tailwind 4 — Phase 1
- ✓ `GET /api/flights/price` — secure, rate-limited, Zod-validated endpoint (Duffel) — v1.0
- ✓ `GET /api/destinations` — server-side ranked destinations, full pool — v2.0
- ✓ `useFlightPrice` + `useOriginAirport` hooks + `<FlightPriceChip />` — v1.0
- ✓ Origin airport input wired to DestinationCard, RoiLeaderboard, SpotDetail — v1.0+v2.0
- ✓ windValue sort: stars-primary, matches displayed card stars — v2.0
- ✓ "Best Price" sort via PriceRegistry (per-destination keyed) — v1.0+v2.0
- ✓ Price per kiteable hour; Skyscanner deep-link Book CTA — v1.0
- ✓ Supabase L2 flight price cache + warm-prices cron — v1.0
- ✓ `flight_price_history` table, 90-day rolling median, isDeal flag, 20% rank boost — v2.0
- ✓ Currency conversion via Frankfurter — v1.0
- ✓ Wind AI assistant (Claude Haiku 4.5, marine-grounded) — v1.0
- ✓ Beta signup + password gate — v1.0
- ✓ 416-spot hero photos synced from Notion covers — v1.0
- ✓ Climatology explorer (Countries/Spots/Map views) — v1.0
- ✓ Sentry observability (client/server/edge) — v1.0
- ✓ SEO: robots/sitemap/OG metadata per page — v1.0
- ✓ Favorites journal + unified SpotDealCard with country flag + wind-value math — v1.0
- ✓ Material Symbols font-subset auto-checker wired into `npm run prebuild` — v2.0

### Active

- [ ] **v3.0 Phase 04.1** — Supabase Auth + profiles table (DATA-01..04, AUTH-01..02). See `.planning/REQUIREMENTS.md` for the 24 v3.0 requirements across AUTH · DATA · SYNC · MIG · BETA · UX.

### Out of Scope

- **In-app flight booking** — deferred to v3.0. Needs Duffel commercial contract, Stripe/PCI, refund handling.
- **Hotel lookup** — deferred to v5.0. Flights first; hotels once flight UX is validated.
- **User accounts beyond magic-link** — Google/Apple OAuth, password auth, and profile photo upload deferred to v4 (see backlog 999.1). v3.0 ships magic-link only.
- **Multi-city / nomad trip builder** — combinatorial call explosion. Anti-feature.
- **Price prediction / buy-now-or-wait** — requires 12+ months historical data. Anti-feature.
- **Native mobile app** — deferred to post-PMF (backlog 999.7). Mobile-first web is sufficient until install rate signals demand.
- **Amadeus Self-Service** — signup closed (enterprise-only as of May 2026). Do not re-evaluate.
- **Kiwi.com Tequila** — previously evaluated and rejected; not approvable for this use case.

## Context

**Current state (2026-05-21, v2.0 shipped):** Live at thewindmarket.com behind beta gate. 284 destinations (416 spots), real Duffel flight prices, 5-year climatology, price-history table accumulating data, Wind AI chat, Sentry, Favorites, unified DestinationCard. Destination detail pages live. windValue sort fixed. Material Symbols icon checker in CI. No in-app booking, no user accounts (beta email model only), no hotel data.

**Tech environment:** Next.js 16 App Router, TypeScript strict mode, Tailwind 4, React 19, Supabase (alerts + L2 flight cache + wind cache + price history), Duffel (flight prices), Resend (alert emails), Sentry (observability). Deployed on Vercel.

**Known tech debt at v2.0 close:**
- DealsClient not yet migrated to `useDeals()` hook (hook + endpoint ready; client on old stack)
- vercel.json cron entries for `warm-wind` not yet added
- `supabase db push` for migrations 004 + 005 pending
- `usableDirections` OSM scrape data not wired (direction recommender shows placeholder)
- No automated test suite (wind scoring, haversine math untested)

**Community / market context:** Kitesurfers use Windy, Ikitesurf, Windguru for wind and Skyscanner/Google Flights for price. No single tool combines them for this sport with a combined ranking. The moat is the wind × price ranking + the curated kite-spot + destination data.

## Constraints

- **Tech stack:** Next.js 16 + TypeScript + Tailwind 4 — Vercel-optimized, mobile-first.
- **Budget:** Duffel pay-per-call (verify commercial rate before scaling). Supabase free tier. Open-Meteo free. No infra beyond Vercel Hobby until v3.0 proves traction.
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
| PriceRegistry (useSyncExternalStore) for bestPrice sort | Lightweight per-spotId isolation — no re-render storms | ✓ Good — surgical fix at v1.0 close |
| Destination-first v2.0 (spot-first → destination-first) | Two Aruba cards and blank prices for BQU/UNI motivated the shift | ✓ Good — clean user mental model |
| 120km + same-airport clustering for destinations | Captures islands cleanly, handles mainland multi-spot regions | ✓ Good — 284 destinations from 416 spots |
| Honest trip planning (commercial hub + transfer field) | Users book flights to airports, not to beaches | ✓ Good — "+1h ferry" is useful context |
| `destinationDisplayName` heuristic (island → country; mainland → closestCity) | "I'm going to Aruba" not "I'm going to Boca Grandi" | ✓ Good |
| windValue sort by stars (not raw ROI) with wind-only fallback | Cards showed one value, sort used another — caused inversion | ✓ Fixed — stars match rank position |
| Price history → deal detection (v2.0 Phase 03.6) | Foundation for "best wind for your money" deal surfacing | — Pending: needs 1-3 months traffic for meaningful medians |
| Native mobile distribution deferred to post-PMF | No signal yet that users want an app; web is sufficient at this stage | — Pending: revisit after launch data |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---

*Last updated: 2026-05-21 after v2.0 milestone close*
