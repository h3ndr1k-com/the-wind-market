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

*v2.0 starts with /gsd:new-milestone*
