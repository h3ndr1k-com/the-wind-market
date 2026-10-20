# Review and repair — 20 October 2026

## Implemented findings

| Severity | Failure and impact | Repair / regression evidence |
| --- | --- | --- |
| Critical | Alert creation returned email-wide management authority to an unverified caller. | Verified Supabase session required for create/list/delete; ownership derived server-side; strict payload rejects email/token authority. `alert-owner.test.ts`, alerts route tests, migration 019 SQL tests. |
| High | Caller-supplied IP headers and process-local limits allowed paid provider spend across instances. | Trusted platform identity, durable client quotas and global outbound quotas, including retries and alternate Duffel path. Missing storage fails closed. Provider-budget, provider-outbound and client-identity tests. |
| High | Public warm-origin endpoint exposed paid lookup fan-out without a product caller. | Endpoint and obsolete local limiters removed. |
| High | Hourly Vercel cron conflicted with the selected Hobby deployment. | Hourly bearer-authenticated GitHub Action; only daily alert and prune jobs remain on Vercel. |
| Medium | Missing Supabase caused gated pages/API failures and top-navigation errors. | Explicit account-unavailable 503; null auth session for public browsing. Unauthenticated gated APIs return JSON 401. Proxy tests. |
| Medium | Null, truncated or nonfinite hourly weather could become valid wind or enter caches. | Strict hourly validation before scoring/caching; unusable model throws into existing fallback. Wind-validation tests. Unknown IDs return 400. |
| Medium | Cache-only SSR miss populated the shared forecast cache with no data, suppressing a later live fetch. | Only complete cache-only results populate L1. Wind-recovery regression failed before repair. |
| Medium | Empty trending response was cached for a day following unavailable weather/storage. | Empty results are no-store and not inserted into the server ranking cache. Trending regression failed before repair. |
| Medium | Alert dates looked like a range while flight queries interpreted departure/return; wind could notify for a different trip date. | Consistent departure/return UI and API, wind restricted to trip dates. Trip-window regression previously fired for a trip in 2099 using today's forecast. |
| Medium | Display-currency price could become a USD alert ceiling. | Default threshold uses amountUsd, or USD display amount only. |
| Medium | Null/non-string auth payload fields could throw during normalization. | Schema validation before string operations; malformed-input tests. Auth throttles now durable when configured. |

## Coverage and boundaries

Reviewed the original 36 route files (including the three `/auth/*` handlers), their shared auth, pricing, wind, cache and ownership helpers, and relevant migrations. Removing warm-origin leaves 35 route files:

- Discovery: `/api`, `/api/search`, `/api/wind`, `/api/wind-ai`, `/api/trending`, `/api/destinations`.
- Flights: `/api/flights`, `/price`, `/deal-prices`, `/month-windows`, `/prices/batch`; removed `/warm-origin`.
- Accounts: `/api/auth`, `/me`, `/signup`, `/signin`, `/reset-password`, `/set-password`; `/auth/callback`, `/confirm`, `/signout`; `/api/profile/load`, `/save`.
- Alerts/jobs: `/api/alerts`, `/[id]`, `/check`; `/api/cron/warm-prices`, `/prune-caches`.
- Community: `/api/community/reviews`, `/reviews/[id]/vote`, `/riders`, `/riders/[userId]`, `/trips`.
- Messaging: `/api/messages/conversations`, `/[conversationId]`, `/[conversationId]/messages`.

Public discovery and outbound booking links were reviewed alongside account and community paths. Tests with mocks verify application decisions, not live provider contracts. No live booking, email delivery, paid provider transaction or staging deployment was performed.

A further messaging regression reproduced a competing decline being overwritten by accept after a stale pending read (HTTP 200). The update now atomically requires pending status, preserves the winning response and returns HTTP 409 for an opposite response. The route regression passes; live multi-connection verification remains a staging check.

## Ownership migration and rollout

1. Back up staging. Apply all migrations in order, especially existing **018** (shared rate limits), then **019** (alert ownership), before deploying this application version. Migration 019 is transactional and intended to run once.
2. Migration 019 pauses unowned legacy subscriptions and records which were active. The no-argument claim RPC derives the authenticated user and confirmed email from Supabase; no caller-supplied email or user ID is trusted. First authenticated alert operation claims matching legacy rows. Previously inactive or expired subscriptions stay inactive. Cron excludes unowned records.
3. Existing database date column names remain for compatibility; the API now accepts `departDate` and `returnDate`. Old email/token clients must update. `ALERTS_TOKEN_SECRET` is no longer used.
4. Configure Supabase URL, anon key and service-role key through secure deployment settings. Enable confirmed-email authentication and configure allowed redirect URLs. Add provider and Resend credentials only in secure settings; configure a verified sender. See `.env.example` for names.
5. Set the same strong `CRON_SECRET` in Vercel and GitHub repository Actions secrets. The workflow calls the canonical production endpoint hourly at minute 43. The two Vercel jobs run daily (alerts 07:00 UTC, pruning 03:00 UTC); verify the actual Hobby schedule after deployment. GitHub scheduled executions may be delayed.
6. Review/apply the saved cloud network domain draft for Google Fonts, weather and FX. This session can save a draft but has no tool to publish it to the active policy. Repeat the production build and real weather fetch afterward.
7. In staging, verify two separate confirmed accounts cannot list/delete/claim each other's alerts, an unconfirmed account is denied, matching legacy claims work, and cron excludes paused rows. Verify actual Supabase RLS/PostgREST behavior, password/email flows, messaging, booking links and provider failure responses. Trigger jobs only against controlled recipients/data. Then deploy the tested migration/application pair.

## Budget defaults

- Flight requests: 120 per client per minute (supports normal card bursts).
- AI requests: 10 per five minutes and 30 per day per client.
- Duffel and Travelpayouts separately: 300 outbound calls per minute and 5,000 per day, shared across requests, retries and scheduled jobs.
- AI outbound: 60 per minute and 1,000 per day.
- Auth: 8 per client and 5 per normalized hashed email per 15 minutes. Alert creation: 10 per account per day.

These are fixed-window ceilings backed by migration 018, not monetary guarantees. Review them against provider pricing and production traffic before enabling live keys. Outside Vercel, unauthenticated requests share an untrusted identity bucket. Provider HTTP requests and limiter RPCs now have bounded timeouts; unavailable durable budgets prevent paid outbound calls.

## Validation

- Unit suite: **573 passed across 106 files**.
- Type checking: passed. ESLint: passed with zero warnings.
- Migration 019 executed with an embedded PostgreSQL engine (PGlite): legacy pause, verified ownership claim, unverified/anonymous denial, idempotence, inactive retention and cron exclusion passed. Committed SQL fixture: `supabase/tests/019_alert_ownership.sql`.
- Migration 018 admitted exactly 10 of 30 simultaneous submissions to one embedded database connection. This verifies SQL quota behavior; production multi-connection contention still needs staging verification.
- Production `npm run build`: failed fetching Inter and Space Grotesk from Google Fonts. Direct requests also returned network-policy 403; no successful production build is claimed. The prebuild-generated snapshot was restored.
- Real Open-Meteo fetch: blocked by network-policy 403. No live weather correctness claim.
- Desktop/mobile browser suite: **18 passed**, one worker, system Chromium. This run used the development server with fallback fonts; it is not a production-build check.
- No staging credentials were present. Signed-in live flows, real migrations on Supabase, provider integration and scheduled-job delivery remain deployment acceptance gates.

## GitHub delivery

Repairs are published on branch `fix/review-and-repair` in `h3ndr1k-com/the-wind-market`. Latest main (4346e66) was merged without conflicts. Combined code: 589 unit tests passed; lint and type checking passed. GitHub API access returned Forbidden, so automatic pull-request creation and inspection of failed Actions logs were blocked. A draft pull request can be opened at https://github.com/h3ndr1k-com/the-wind-market/pull/new/fix/review-and-repair . Keep it unmerged until the database/deployment checks above are complete.

The existing `warm-wind` workflow runs every two hours. Repeated entries are scheduled executions, not newly created repositories or these repair changes. Its actual failure cause requires the failed-step logs.
