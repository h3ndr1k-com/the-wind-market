# Project State

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-04-09)

**Core value:** The best wind for your money — Kite App must answer "where should I go and how much will it cost?" in one screen for a kite surfer.
**Current focus:** v2 — Flight Price Integration (Phase 2.1 first)

## Current Position

Phase: 2.1 of 2.4 (Server Foundation)
Plan: 0 of N (not yet planned)
Status: Ready to plan
Last activity: 2026-04-09 — Project initialization complete (PROJECT.md, REQUIREMENTS.md, ROADMAP.md, research synthesis)

Progress: [██░░░░░░░░] 20% (Phase 1 shipped, Phase 2.1–2.4 ahead)

## Performance Metrics

**Velocity:**
- Total plans completed: 0 (Phase 1 was shipped pre-GSD)
- Average duration: —
- Total execution time: —

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|---|---|---|---|
| 1 (Foundation) | — | shipped pre-GSD | — |
| 2.1 Server Foundation | — | — | — |
| 2.2 Client Hooks | — | — | — |
| 2.3 UI Integration | — | — | — |
| 2.4 Hardening | — | — | — |

**Recent Trend:** N/A — first GSD-tracked phase ahead.

## Accumulated Context

### Decisions

Full log in `.planning/PROJECT.md` Key Decisions table. Recent decisions affecting current work:

- **Phase 2 scope swap (2026-04-09):** Flight prices replace accounts/Supabase as Phase 2. Prices unlock more value than persistence for an unvalidated product.
- **Split flight integration (2026-04-09):** Phase 2 = informational prices + deep-link out. Phase 3 = real booking with Duffel/Amadeus production. Keeps commercial overhead out of the first shipped phase.
- **Dates-first primary flow (2026-04-09):** "I have dates, find spots" is the core flow; spot-first is secondary.
- **In-memory cache first, Upstash later (2026-04-09):** Matches existing `wind-api.ts` pattern; Upstash is a named migration step when traffic warrants.
- **Amadeus Self-Service, not Duffel (2026-04-09):** Free 2,000-call/month sandbox + single SDK upgrades to Phase 3 booking. Duffel has no free tier for search.

### Pending Todos

None yet. Capture with `/gsd-add-todo`.

### Blockers / Concerns

Carried forward from `.planning/codebase/CONCERNS.md` and Phase 2 research (addressed during Phase 2.x):

- **[2.1]** No input validation on existing `/api/wind` route — SEC-03 closes this gap.
- **[2.1]** No rate limiting anywhere — must be live before Phase 2.1 endpoint deploys (RATE-03).
- **[2.3]** All 25 `nearest_airport` IATA codes are unvalidated — pre-launch audit (FLAPI-07).
- **[2.4]** Amadeus sandbox prices are non-real — must be labelled "test prices" until production credentials are wired (LAUNCH-03).
- **No test suite** — wind scoring and haversine math remain untested. Not blocking, but a standing concern.

## Session Continuity

Last session: 2026-04-09
Stopped at: `/gsd-new-project` completed — all init docs in place, ready to plan Phase 2.1.
Resume file: None. Next action: `/gsd-plan-phase 2.1`.
