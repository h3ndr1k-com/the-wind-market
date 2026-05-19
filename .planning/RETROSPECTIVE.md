# Retrospective: Kite App

---

## Milestone: v1.0 — Flight Price Integration

**Shipped:** 2026-05-19
**Timeline:** 2026-02-16 → 2026-05-19 (~93 days)
**Phases:** 7 | **Plans:** 16 (6 with summaries)

### What Was Built

- Secure, rate-limited `GET /api/flights/price` endpoint (Kiwi Tequila → Duffel pivot)
- `useFlightPrice` + `useOriginAirport` hooks with graceful degradation; `<FlightPriceChip />` 3-state component
- Origin airport wired across SpotCard, RoiLeaderboard, DealsClient, SpotDetail
- "By Value" combined wind × price sort on /deals; price/kiteable-hour on spot detail; Skyscanner deep-link CTA
- Supabase L2 flight price cache + nightly Duffel cache warm-up cron + Frankfurter currency conversion
- Wind AI assistant (Claude Haiku 4.5, marine-grounded), beta signup + password gate
- 363-spot hero photos synced from Notion covers
- Climatology explorer (Countries/Spots/Map views)
- Favorites journal + unified SpotDealCard with country flag + visible wind-value math
- Sentry observability (client/server/edge), SEO metadata/sitemap/robots
- Distance-decay ranking + honest forecast horizon

### What Worked

- **Phase 02.1 discipline:** 3 plans, 3 summaries, 1 VERIFICATION.md — cleanest phase in the milestone. The structured wave approach (rate limiter before endpoint) worked well.
- **Mock-mode fallback in flight-api.ts:** Enabled client development (02.2, 02.3) without a live Kiwi/Duffel key. High ROI decision.
- **Each-consumer-owns-fetch pattern:** Avoids hooks-in-loop and kept components independent. Worked well for the informational price display use case.
- **Shipping velocity:** ~94 commits in 93 days including major features not in any GSD plan. The product kept shipping even when GSD bookkeeping fell behind.

### What Was Inefficient

- **Paper trail froze after 02.1:** Phases 02.2–02.7 shipped without SUMMARY or VERIFICATION files. Two milestone audits (April 23, May 14) found the same gaps. The gap between "code shipped" and "GSD acknowledges it" widened throughout.
- **Phase 02.4 was always vapor:** 4 plans, 0 executions — deliverables shipped piecemeal under ad-hoc commits. The phase was too coarsely defined to track meaningfully.
- **Provider pivot not reflected in docs:** Amadeus → Kiwi → Duffel happened in code but REQUIREMENTS.md and ROADMAP.md prose kept saying "Amadeus." Created confusion throughout the milestone.
- **bestPrice sort deferred 3 times:** Was in scope for 02.3, moved to 02.4, then backlog 999.2. Should have been scoped as a separate atomic problem from the start.

### Patterns Established

- **Suspense boundary for useSearchParams** in Next.js 16 App Router — required every time a client component uses `useSearchParams` under `generateStaticParams`. Pattern: extract to sub-component + wrap in `<Suspense>`.
- **Rate limiter inside route handler** (not middleware) — Vercel Hobby billing compatibility. Established in 02.1, must be preserved.
- **Server-only credential pattern** — credentials read only in `src/lib/*.ts`; route handlers import typed functions, never env vars directly.
- **Supabase L2 as flight cache overflow** — in-memory L1 (10min) + Supabase L2 (longer TTL) for cross-instance durability. Replicate for any paid-API caching.

### Key Lessons

1. **Close the loop or admit you won't.** Two audits, same findings. If GSD bookkeeping is going to lag, acknowledge it and close the milestone earlier rather than accumulating fictional "pending" statuses.
2. **Provider pivots need a single commit that updates ALL docs at once.** The Amadeus → Kiwi → Duffel pivot was committed in code but never propagated to specs — created months of "which API are we on?" confusion.
3. **Phase 02.4 anti-pattern:** "Hardening" phases with many deliverables that depend on real traffic or production credentials tend to ship piecemeal. Prefer feature-scoped phases with clear done signals over catch-all hardening phases.
4. **The best-price sort problem is architectural:** Lifting price state from per-card to per-page requires a price registry or context. Don't defer — it compounds. Should have been addressed in 02.3 as a first-class task.
5. **Mock-mode in API wrappers is high ROI.** The `KIWI_TEQUILA_API_KEY ?? ""` fallback in flight-api.ts enabled weeks of client development with no external dependency. Build this in from day one for any paid-API integration.

### Cost Observations

- Model mix: primarily Claude Sonnet 4.x (balanced profile)
- Sessions: multiple over ~3 months
- Notable: YOLO mode was appropriate — the execution track was autonomous; the planning track fell behind

---

## Cross-Milestone Trends

| Milestone | Timeline | Phases | Plans | GSD Discipline | Ship Velocity |
|-----------|----------|--------|-------|---------------|---------------|
| Phase 1 (pre-GSD) | Pre-2026-02 | 1 | n/a | n/a | High |
| v1.0 Flight Prices | 93 days | 7 | 16 | Low (paper ≠ code) | High |
| v2.0 TBD | — | TBD | TBD | Target: Medium | — |

**Trend:** Shipping velocity is strong. GSD bookkeeping hasn't kept pace. v2.0 target: enforce SUMMARY.md per executed plan as a gate (don't mark a plan complete without a summary).
