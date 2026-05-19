# Retrospective: Kite App

---

## Milestone: v1.0 — Flight Price Integration

**Shipped:** 2026-05-19 (re-closed after bestPrice fix + paperwork backfill)
**Timeline:** 2026-02-16 → 2026-05-19 (~93 days)
**Phases:** 7 | **Plans:** 16 (16 with SUMMARY after backfill; 6/7 with VERIFICATION)
**Requirements:** 50 Complete / 3 Partial (tech debt)

### What Was Built

- Secure, rate-limited `GET /api/flights/price` endpoint (Kiwi Tequila → Duffel pivot)
- `useFlightPrice` + `useOriginAirport` hooks with graceful degradation; `<FlightPriceChip />` 3-state component
- Origin airport wired across SpotCard, RoiLeaderboard, DealsClient, SpotDetail
- "By Value" combined wind × price sort on /deals
- **"Best Price" sort actually sorts by price** (fixed at close via PriceRegistry + useSyncExternalStore)
- Price/kiteable-hour on spot detail; Skyscanner deep-link CTA
- Supabase L2 flight price cache + nightly Duffel cache warm-up cron + Frankfurter currency conversion
- Wind AI assistant (Claude Haiku 4.5, marine-grounded), beta signup + password gate
- 363-spot hero photos synced from Notion covers
- Climatology explorer (Countries/Spots/Map views)
- Favorites journal + unified SpotDealCard with country flag + visible wind-value math
- Sentry observability (client/server/edge), SEO metadata/sitemap/robots
- Distance-decay ranking + honest forecast horizon

### What Worked

- **Phase 02.1 discipline:** 3 plans, 3 summaries, 1 VERIFICATION.md — cleanest phase in the milestone. Structured wave approach (rate limiter before endpoint) worked well.
- **Mock-mode fallback in flight-api.ts:** Enabled client development (02.2, 02.3) without a live Kiwi/Duffel key. High ROI decision.
- **PriceRegistry pattern (v1.0 close fix):** Lightweight `useSyncExternalStore` context with per-spotId subscribers — fixed the bestPrice sort bug with minimal blast radius, no architecture rewrite, no re-render storms. Pattern to repeat for any future cross-card coordination need.
- **Parallel agents for paperwork backfill:** 4 paperwork agents + 1 fix agent ran concurrently at close. One agent collision (Agent A swept up Agent B's staged files), but easy to recover. Backfilled 5 phases of docs in ~30 minutes.
- **Shipping velocity:** ~94 commits in 93 days including major features not in any GSD plan. The product kept shipping even when GSD bookkeeping fell behind.

### What Was Inefficient

- **Paper trail froze after 02.1:** Phases 02.2–02.7 shipped without SUMMARY/VERIFICATION files for months. Two milestone audits (April 23, May 14) found the same gaps. The gap between "code shipped" and "GSD acknowledges it" widened throughout. Required a backfill push at close.
- **Phase 02.4 was always vapor:** 4 plans, 0 executions as written — deliverables shipped piecemeal under ad-hoc commits (Sentry, SEO, beta gate). The phase was too coarsely defined to track meaningfully. Some deliverables (audit:secrets script, LAUNCH-SANITY runbook) never landed in any form.
- **Phase 02.6 never shipped:** Plans + CONTEXT exist, but no code changes. The card-lift intent (UI-POLISH-01) was partially addressed by an unrelated redesign, but the other 3 UI-POLISH-* items just didn't happen. A phase that gets added but then never executed is a smell.
- **Provider pivot not reflected in docs:** Amadeus → Kiwi → Duffel happened in code but REQUIREMENTS.md and ROADMAP.md prose kept saying "Amadeus." Created confusion throughout the milestone until backfilled at close.
- **bestPrice sort deferred 3 times:** Was in scope for 02.3, moved to 02.4, then almost punted to backlog. Should have been scoped as a separate atomic problem from the start with a known fix path (lift state to context).
- **Concurrent agent commits:** When 5 agents commit to the same git repo concurrently, `git add` of one can sweep up another's staged-but-not-committed files. Mitigation: explicit `git add <specific-path>` rather than `git add .` or `git commit -a`.

### Patterns Established

- **Suspense boundary for useSearchParams** in Next.js 16 App Router — required every time a client component uses `useSearchParams` under `generateStaticParams`. Pattern: extract to sub-component + wrap in `<Suspense>`.
- **Rate limiter inside route handler** (not middleware) — Vercel Hobby billing compatibility.
- **Server-only credential pattern** — credentials read only in `src/lib/*.ts`; route handlers import typed functions, never env vars directly.
- **Supabase L2 as flight cache overflow** — in-memory L1 (10min) + Supabase L2 (longer TTL) for cross-instance durability. Replicate for any paid-API caching.
- **PriceRegistry pattern for cross-card coordination** — `useSyncExternalStore` with per-key subscribers. When children own a piece of state but a parent needs the aggregate (sort, filter, total), reach for this before lifting state up.
- **Atomic per-path git staging when agents run in parallel** — never `git add .` from an agent; always `git add <specific-file-paths>`.

### Key Lessons

1. **Close the loop or admit you won't.** Two audits, same findings. If GSD bookkeeping is going to lag, acknowledge it and either backfill at close (what we did) or accept the gap and move on. Don't accumulate fictional "pending" statuses for months.
2. **Provider pivots need a single commit that updates ALL docs at once.** The Amadeus → Kiwi → Duffel pivot was committed in code but never propagated to specs — created months of "which API are we on?" confusion.
3. **Phase 02.4 anti-pattern:** "Hardening" phases with many heterogeneous deliverables tend to ship piecemeal. Prefer feature-scoped phases with clear done signals over catch-all hardening phases.
4. **Don't defer architectural problems; fix them at the source.** bestPrice sort lived as known-broken for weeks because the fix required lifting state. The eventual fix (PriceRegistry) was ~250 LOC and shipped in one sitting. Should have been the second commit of Phase 02.3, not the closing commit of v1.0.
5. **Mock-mode in API wrappers is high ROI.** The `KIWI_TEQUILA_API_KEY ?? ""` fallback in flight-api.ts enabled weeks of client development with no external dependency. Build this in from day one for any paid-API integration.
6. **A phase that gets added but never executed is a smell.** Phase 02.6 was created mid-milestone, then never started. If something matters enough to plan, either execute it or close it. Don't let it sit indefinitely in a half-state.
7. **For parallel agents: insist on explicit git add paths.** Concurrent agents in the same git repo can collide if any of them stages broadly. One commit can absorb another agent's work and create commit-message-vs-content mismatches.

### Cost Observations

- Model mix: primarily Claude Sonnet 4.x (balanced profile)
- Sessions: multiple over ~3 months + 1 long close session
- Agent fan-out at close: 6 parallel agents (1 code + 5 paperwork), ~30 minutes wall clock total. Effective for breadth-first backfill.
- Notable: YOLO mode appropriate — the execution track was autonomous; the planning track fell behind

---

## Cross-Milestone Trends

| Milestone | Timeline | Phases | Plans | GSD Discipline | Ship Velocity |
|-----------|----------|--------|-------|---------------|---------------|
| Phase 1 (pre-GSD) | Pre-2026-02 | 1 | n/a | n/a | High |
| v1.0 Flight Prices | 93 days | 7 (5 executed) | 16 (12 executed) | Low during, recovered at close via backfill | High |
| v2.0 TBD | — | TBD | TBD | Target: enforce SUMMARY per plan; cap heterogeneous "hardening" phases | — |

**Trend:** Shipping velocity is strong. GSD bookkeeping hasn't kept pace but the at-close backfill pattern works as a recovery mechanism. v2.0 target: enforce SUMMARY.md per executed plan as a gate (don't mark a plan complete without a summary), and prefer atomic single-deliverable phases over catch-all hardening phases.
