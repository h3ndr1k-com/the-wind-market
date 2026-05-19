# Kite App

## What This Is

Kite App is a travel booking platform for kite surfers: find the best wind for the best price. Users type in dates and a home airport, the app ranks destinations by wind quality combined with flight cost, and ultimately lets them book the trip in one flow. Think Expedia meets Windy.com — wind-first travel planning that makes it bookable.

## Core Value

**"The best wind for your money."** When a kite surfer can't decide between spots and dates, Kite App should be the single place that answers "where should I go and how much will it cost?" in one screen. If everything else fails, the wind × price ranking has to work.

## Requirements

### Validated

<!-- Shipped and live in Phase 1. Confirmed by existing working code. -->

- ✓ Hardcoded destination catalogue (25 real kite spots with coordinates) — Phase 1
- ✓ 14-day wind forecast per spot via Open-Meteo (free, no key) — Phase 1
- ✓ In-memory wind data cache with 30-minute TTL — Phase 1
- ✓ Wind scoring algorithm (rideable hours, quality tiers) — Phase 1
- ✓ Destination ranking ("ROI leaderboard") against a search window — Phase 1
- ✓ Home page with hero banner, search bar, destination browser — Phase 1
- ✓ Spot detail page with 14-day forecast visualisation — Phase 1
- ✓ Kite vs. wing sport-mode switching (shared components, different sizing logic) — Phase 1
- ✓ Quiver recommendation with fixed wind brackets, rider-weight adjusted, "main kite + suggestions" layout — Phase 1 (recent fix)
- ✓ `/deals` page filtering by min wind / water conditions / skill level from URL search params — Phase 1 (recent)
- ✓ Mobile-first responsive design, Tailwind 4 with custom surface tokens — Phase 1
- ✓ Single public API route `GET /api/wind` (no auth, read-only) — Phase 1

### Active

<!-- Next scope. Hypotheses until shipped. Phase 2 is flight prices alongside wind. -->

- [ ] **Flight prices alongside wind** — integrate flight pricing so every destination card and spot detail page shows a round-trip price for the user's dates + home airport
- [ ] Use Amadeus Self-Service (sandbox) for price lookups; no real booking yet
- [ ] Deep-link out to Skyscanner / airline for actual booking in Phase 2
- [ ] Combined "wind quality × affordability" ranking — the literal "best wind for your money" view
- [ ] Origin airport input (home airport) persisted across the session
- [ ] Server-side caching of flight prices (rate limits + cost control on paid API)
- [ ] Graceful degradation when flight API is down — always show wind, never block on price
- [ ] Amadeus API key management via `.env.local`, server-side only (never expose to client)
- [ ] Rate limiting on `/api/flights` route before any paid API call
- [ ] Input validation with Zod on all new server routes

### Out of Scope

<!-- Explicit boundaries. Keeps the roadmap honest. -->

- **In-app flight booking end-to-end** — deferred to Phase 3. Requires Amadeus production commercial contract, Stripe/PCI, refund handling, schedule-change webhooks, travel-seller T&Cs. Validate the wind×price proposition first with deep-link out before taking on commercial booking infrastructure.
- **Hotel lookup** — not in Phase 2. Flights first; hotels once flight integration is stable (Phase 3 or 4).
- **User accounts / auth / saved trips / wind alerts** — was originally Phase 2 in CLAUDE.md, **deferred**. Decision 2026-04-09: prices unlock more value than accounts for a not-yet-validated product. Revisit when we see repeat users wanting persistence.
- **Supabase database** — not yet. Static `spots-data.ts` continues to work for Phase 2; migrate to Supabase when we need user-generated data (reviews, favourites, alerts).
- **Maps / Mapbox** — nice-to-have but adds cost without core-value impact. Defer.
- **Kite school bookings, gear rental, lessons** — community/marketplace features. Way later.
- **Multi-currency / internationalisation** — defer until real users ask.
- **Native mobile app** — mobile-first web is sufficient for now.

## Context

**Origin:** Hendrik is a kite surfer building this for fellow kite surfers. The premise comes from frustration with the current workflow: Windy → manually guessing when wind is good → Skyscanner → manually pricing dates → Booking.com → booking hotels → back to Windy to re-check forecast. Kite App collapses all of that into one screen.

**Current state (2026-04-09):** Phase 1 is live on Vercel. Wind data works, destination browsing works, spot detail pages work, `/deals` filters work, quiver recommendation works. No database, no auth, no booking, no user state beyond browser session. Security posture is strong precisely because there's nothing to protect yet — read-only, no secrets in client, no write endpoints.

**Tech environment:** Next.js 16 App Router, TypeScript strict mode, Tailwind 4 with custom surface tokens, React 19. Deployed on Vercel via git push from `main`. See `.planning/codebase/STACK.md` for full dependency list and `.planning/codebase/ARCHITECTURE.md` for the data flow.

**Known concerns from codebase map (`.planning/codebase/CONCERNS.md`):**
- Hardcoded `spots-data.ts` — will constrain Phase 2+ when we need user-editable spot data
- In-memory wind cache doesn't share across serverless function instances — may cause variable Open-Meteo call rates
- No input validation on `/api/wind` — low risk today, but the pattern must harden before Phase 2 adds paid APIs
- No test suite — wind scoring and haversine math are untested and both are business-critical
- `.env.example` references Supabase / Mapbox / Amadeus / Booking.com but nothing wired yet

**Community / market context:** Kitesurfers already use Windy, Ikitesurf, Windguru for wind; Skyscanner/Kiwi/Google Flights for price. No single tool combines them for this specific sport. The moat is the combined ranking, not the individual data sources.

## Constraints

- **Tech stack**: Next.js 16 + TypeScript + Tailwind 4 — chosen for Vercel deployment simplicity, React ecosystem, and typed end-to-end.
- **Budget**: Free-tier APIs during validation. Open-Meteo is free. Amadeus Self-Service has a free sandbox quota — must not exceed without business justification. No paid infra beyond Vercel Hobby tier until Phase 2 proves user traction.
- **Security**: No authentication in Phase 1 means the attack surface is tiny today — that property must not be lost when Phase 2 adds paid-API endpoints. Rate-limit + server-side-only keys from day one of Phase 2.
- **Performance**: Mobile-first. Kitesurfers check conditions on their phones at the beach. TTI and forecast render must stay fast on 4G. Cache aggressively.
- **Timeline**: No hard deadlines — validation-driven. Ship Phase 2 only when it demonstrably answers "best wind for my money" better than the Phase 1 wind-only view.
- **Scope discipline**: Every feature must pass the Core Value filter. If it doesn't help a kite surfer find and get to good wind, it's not a priority.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Flight prices before user accounts (Phase 2 swapped) | Prices unlock more value than persistence for a not-yet-validated product. You can build the wind × price moat without accounts; accounts don't mean anything if the ranking isn't compelling. | — Pending |
| Dates-first as the primary flow, spot-first secondary | Users already have dates (holiday windows). "I have 10 days in October, where should I go?" is the common question. Spot-first ("when is Tarifa best?") is additive but less frequent. | — Pending |
| Split flight integration into price-first (Phase 2) and booking-later (Phase 3) | Amadeus commercial contract + payment + refund infra is weeks of work before a user sees anything new. Deep-link out lets us ship the wind × price view fast and validate before committing to booking infrastructure. | — Pending |
| Supabase / auth deferred, keep static `spots-data.ts` for now | Flight integration doesn't need a database. Adding Supabase now is load-bearing complexity for a feature we're not yet building. | — Pending |
| Duffel considered as the future booking provider, not Amadeus enterprise | Duffel gives real bookable inventory via API without an enterprise contract. Lower commercial overhead if/when we decide to take bookings. | — Pending |
| Informational prices + deep-link out (not full booking) for Phase 2 | Keeps the phase focused on the one question: is the ranking compelling? Removes payment, refunds, schedule changes, T&Cs from scope. | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-04-09 after initialization*
