---
gsd_state_version: 1.0
milestone: v3.0
milestone_name: Accounts & Profile Sync
status: planning
stopped_at: v3.0 milestone defined 2026-05-22
last_updated: "2026-05-22T00:00:00.000Z"
last_activity: 2026-05-22 — v3.0 requirements + roadmap drafted, ready for Phase 04.1 planning
progress:
  total_phases: 4
  completed_phases: 0
  total_plans: 7
  completed_plans: 0
  percent: 0
---

# Project State

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-05-22 with v3.0 milestone)

**Core value:** The best wind for your money — Kite App must answer "where should I go and how much will it cost?" in one screen for a kite surfer.
**Current focus:** v3.0 Phase 04.1 — Supabase Auth + profiles table

## Current Position

Phase: 04.1 (Supabase Auth + profiles table)
Plan: 0 of 2 (not started — run `/gsd:plan-phase 04.1`)
Status: Ready to plan
Last activity: 2026-05-22 — milestone defined

Progress: [░░░░░░░░░░] 0% (0 of 4 phases complete)

## Deferred Items (carried from v2.0)

| Category | Item | Status |
|----------|------|--------|
| tech-debt | DealsClient migration to `useDeals()` hook | Backlog 999.6 |
| ops | vercel.json cron entries for `warm-wind` | Backlog 999.6 |
| ops | supabase db push migrations 004 + 005 | Backlog 999.6 |
| data | usableDirections OSM scrape wiring | ✅ Fixed 2026-05-21 (commit 60360a8) |
| product | Native mobile distribution | Backlog 999.7, post-PMF |
| monitoring | Price history medians need 1-3 months traffic | Organic |

## v3.0 Accumulated Context

### Why now (not v4)
- Public beta launch is imminent; without cross-device profile sync, beta loop is broken (gear/favorites/alerts don't follow users)
- Migration path was pre-designed in useProfile.ts comment block — execution is straightforward
- Supabase infra already wired (service client, env vars, RLS pattern proven with alerts table)
- Resend already wired for transactional email
- Magic-link is the canonical pattern for travel/booking apps; no passwords to leak

### Scope boundaries (locked at definition time)
- **In:** Magic-link auth, profiles table + RLS, useProfile rewrite, one-shot LS migration, beta gate replacement, save-error surfacing
- **Out:** OAuth, passwords, recovery flows beyond magic-link, profile photo, alerts migration, account deletion UI, presence

### Key Decisions

- **Magic-link only (no passwords)** — eliminates password reset flows, vendor lock, OAuth complexity. Standard for travel/booking apps.
- **Email via Resend** — already wired for alerts; reuse infra, point Supabase Auth SMTP at it.
- **Supabase wins on profile conflict** — simpler, cross-device truthful; LS data discarded with explicit toast on migration.
- **Debounce profile writes 600ms** — coalesce rapid edits, keep Supabase write rate reasonable.
- **Realtime for cross-tab sync** — fall back to window.focus if quota exhausted.
- **Beta password gate → magic-link gate** — one auth path, not two.

### Pending Todos

None. Capture with `/gsd-add-todo`.

### Blockers / Concerns

- **Email deliverability** (BLOCKER for AUTH-02): DKIM + SPF must be on `thewindmarket.com` before broad magic-link rollout. Without them, ~30% land in spam.
- **No test suite** — wind scoring, haversine math, and now auth flow untested (standing concern). Auth flow is integration-heavy; manual test is acceptable for v3.0.

## Session Continuity

Last session: 2026-05-22
Stopped at: v3.0 milestone defined; ready for Phase 04.1 planning
Resume file: None
Next step: `/gsd:plan-phase 04.1` to plan Supabase Auth + profiles table
