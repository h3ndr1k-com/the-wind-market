# Milestone v1.0 — The Wind Market — Project Summary

**Generated:** 2026-05-14 (evening)
**Status:** in-progress (private-beta-ready)
**Purpose:** Team / tester onboarding and project review
**Project root:** `kite-app/`
**Live URL:** [thewindmarket.com](https://thewindmarket.com)

---

## 1. Project Overview

**Kite App / The Wind Market** is a travel-booking platform for kite, wing, and windsurf riders: *"the best wind for your money."* A rider picks dates and a home airport; the app ranks 416 global spots by wind quality combined with flight cost, then deep-links to Skyscanner for booking. Think **Expedia meets Windy.com**, wind-first.

Solo-built by Hendrik (kite surfer himself). Currently in private beta — site is live but gated behind a password (`thewindmarket26`) to a small invited group of tester kiters.

### Where we are right now (May 14, 2026)
- 416 spots loaded from Notion-managed master list
- Open-Meteo wind forecasts working (14-day horizon, 30-min cache)
- **Duffel LIVE flight pricing wired today** — real carriers (Avianca, Vueling, KLM, etc.), real prices, cached 24h
- Welcome flow captures email + sport + budget + home airport
- Profile completion banner persists across edits (uses `completedAt` timestamp)
- Beta password gate live in production
- Wing/windsurf size recommendations now use manufacturer-anchored tables (no more 15m wings)
- Round-trip / One-way pills on deal cards
- Notion attachment → spot photo workflow (manual-as-you-go)

---

## 2. Architecture & Technical Decisions

The project follows a **3-layer architecture** designed by Hendrik: directives (Markdown SOPs) → orchestration (Claude) → execution (deterministic scripts). LLM does decisions; deterministic code does the work.

### Tech stack
| Layer | Choice | Why |
|-------|--------|-----|
| Framework | Next.js 16 (App Router) + TypeScript + Tailwind 4 | Default for new web projects; mobile-first |
| Hosting | Vercel | Zero-config + edge middleware via `src/proxy.ts` (Next 16 rename of `middleware.ts`) |
| Wind data | Open-Meteo (free, no key) | Best free wind API; 30-min cache |
| Flight prices | Duffel (live) | Approved 2026-05-14; ~$9/mo for beta scale. Skyscanner deep-link for booking |
| Hotels | Affiliate deep-links only (Booking.com, Agoda, Hostelworld) | Phase 2 hotels-as-passthrough — no own hotel UI |
| Auth | None for beta; mandatory `/welcome` profile stored in `localStorage` | Supabase auth deferred to v4 milestone |
| Email | Resend (alerts) | Free tier 3k emails/mo |
| Observability | Sentry (client + server + edge) | Wired today via commits `b5334fa` / `0d4ea7e` |
| SEO | Per-page `generateMetadata` + sitemap.ts + robots.ts | Commit `7e5d46b` |
| Spot data | Static `src/lib/spots-data.ts` rebuilt from Notion CSV export via `scripts/build_spots_data_from_notion.py` | No DB until accounts ship |

### Big architectural decisions
- **No database in v1.0.** All 416 spots are static-imported TypeScript. Supabase migration deferred until accounts are needed (v4). Wind forecasts are fetched live per-request.
- **Two-tier wind fetching on `/deals`.** Visible cards eager-fetch; next 50 spots prefetch in background; merged so sort modes can surface hidden champions.
- **Server-only secrets.** All flight API tokens (`DUFFEL_ACCESS_TOKEN`) explicitly forbidden the `NEXT_PUBLIC_` prefix. All flight calls go through `/api/flights/*`.
- **In-memory rate limiter, not middleware.** `src/lib/flight-rate-limiter.ts` is a module-scoped Map. 20 req/min/IP. Survives the lifetime of the serverless instance.
- **Cookie-based password gate via Edge middleware (`src/proxy.ts`).** Cookie value is `sha256(GATE_PASSWORD + ":" + GATE_SECRET)` — non-forgeable, instantly revocable by rotating either env var. Gate auto-disables when env vars unset (local dev escape hatch).
- **Manufacturer-anchored gear sizing.** `src/lib/sizing-tables.ts` replaces the broken linear-scaling formula with per-weight-per-wind-column tables for kite, wing, and windsurf. Sizes cap at realistic real-world maxes.

---

## 3. Phases Delivered

| Phase | Name | Plans | Summaries | Verification | Status |
|-------|------|-------|-----------|--------------|--------|
| 02.1 | server-foundation | 3 | 3 | ✓ (human_needed, 14/14 code-level) | **complete (paper + code)** |
| 02.2 | client-hooks | 1 | 0 | ✗ | shipped-on-code, no paper trail |
| 02.3 | ui-integration | 4 | 3 | ✗ | shipped — 02.3-01 plan never summarized |
| 02.4 | hardening | 4 | 0 | ✗ | shipped piecemeal under unrelated commits (Sentry, RLS, SEO) |
| 02.5 | documentation-alignment | 0 | 0 | ✗ | empty — never started |
| 02.6 | ui-fixes | 2 | 0 | ✗ | shipped-on-code, no paper trail |
| 02.7 | nav-favorites-deal-card | 2 | 0 | ✗ | shipped-on-code, no paper trail |

Plus 5 backlog items in 999.x (profile image upload, bestPrice sort fix, self-collected flight prices, magic-link auth, Google Places photos).

### Phase 02.1 one-liners (only fully-documented phase)
- **02.1-01:** Type interfaces (`FlightPrice`, `FlightPriceQuery`, `CombinedRankedSpot`) + 20-req/min IP rate limiter, zero external deps.
- **02.1-02:** Middleware allowlist for `/api/flights` + Zod validation retrofit on `/api/wind`.
- **02.1-03:** Server-only flight-API wrapper with 10-min cache (now 24h) + `GET /api/flights/price` endpoint (Zod → rate-limit → cache → upstream → response).

---

## 4. Requirements Coverage

From `REQUIREMENTS.md`: **53 v1 requirements** total across 7 buckets (FLAPI, ROUTE, RATE, HOOK, UI, RANK, FAIL, SEC, OBS, LAUNCH).

| Bucket | Count | Notes |
|--------|-------|-------|
| Satisfied (paper + code) | 23 | All Phase 2.1 requirements (FLAPI-01..06, ROUTE-01..07, RATE-01..03+06, SEC-02..04, OBS-01) |
| Traceability marks "Complete" | 11 | RATE-04, UI-03..08, RANK-03/04/06, FAIL-03, OBS-02/03 |
| Shipped-in-code, unverified-on-paper | ~9 | HOOK-01..04, UI-01/02, FAIL-01/02/04, RATE-05 |
| Real product gaps | 3 | RANK-01/02/05 — bestPrice sort still partially broken (999.2 backlog item) |
| Unverified, status unclear | 7 | FLAPI-07/08, SEC-01, LAUNCH-01..04 (SEO + Sentry ARE shipped per commits, just no formal verification doc) |

**Audit verdict (2026-05-14):** `gaps_found` — paper-trail audit failure, not product failure. Full details in [`.planning/v1.0-MILESTONE-AUDIT.md`](../v1.0-MILESTONE-AUDIT.md).

---

## 5. Key Decisions Log

| Decision | Rationale | Phase |
|----------|-----------|-------|
| **Drop Amadeus**, swap to Kiwi Tequila, swap again to Duffel | Amadeus signup closed to indies; Kiwi rejected for this user; Duffel approved and cheaper at beta scale | 02.1 mid-flight |
| **Phase 5 (hotels) scrapped** | App is wind-vs-flights only; hotels opaque passthrough via affiliate deep-links | PROJECT-level |
| **Three-sport toggle** (kite/wing/windsurf) — not kite/wing only | User research: many kiters also wing/windsurf | PROJECT-level |
| **No accounts/database in v1.0** | Supabase deferred to v4; localStorage is enough for beta | PROJECT-level |
| **Email-as-contact, not email-as-auth** in `/welcome` | Cheap durable channel (alerts, growth list) without building auth | 2026-05-07 |
| **`closestCity` over airport.city** for deal-card destination labels | "Île de la Madeleine" reads better than "Canada"; per-spot field from authoritative XLSX | 2026-05-14 |
| **Beta password gate** (vs. Vercel Pro / magic-link) | $0 cost vs. $20/mo; instant rotation; magic-link is 999.4 future work | 2026-05-14 |
| **Manufacturer-anchored sizing tables** | Old 70kg × linear scaling produced 15m wings and 11m windsurf sails — sizes that don't exist | 2026-05-14 |
| **Notion attachment → local image** for spot photos | Notion signed URLs expire ~1h; download-once-host-locally is the only durable path | 2026-05-14 |

---

## 6. Tech Debt & Deferred Items

### Carried from prior audit (2026-04-23, still open)
- **bestPrice sort no-op on `/deals` and `/roi-leaderboard`** — sort UI is live but the function falls back to `windScore`. Backlog item 999.2.
- **FlightPrice type drift** — `useFlightPrice` synthesises `flightOfferId=""` because the API route omits it. Cosmetic; hazard for v3 booking.
- **Stale allowed-domain entry** — `flight-price-chip.tsx` still allows `kiwi.com` after the swap to Duffel.

### New (from today's audit)
- **Phase 02.5 (documentation-alignment)** never started. `REQUIREMENTS.md` traceability table last updated 2026-04-09 — all "Pending" statuses are stale.
- **Provider drift** (Amadeus → Kiwi → Duffel) not consistently captured anywhere.
- **REQUIREMENTS.md** still mentions Kiwi/Amadeus in places; CLAUDE.md is mostly current.

### Backlog (999.x — not planned)
1. **999.1** Profile image upload (avatar) via Supabase Storage
2. **999.2** Best Price sort by discount % (fix the no-op)
3. **999.3** Self-collected flight price history (Amadeus replacement strategy)
4. **999.4** Email magic-link auth (replaces the beta password gate)
5. **999.5** Original spot photos via Google Places API

### What's blocking the invite (from Notion Pre-Beta Checklist)
1. Hide or finish `/alerts`, `/community`, `/favorites` — needs product decision *(user passed on this today: ship as-is)*
2. Mobile pass on a real phone *(user confirmed done today)*
3. Brand favicon + OG image PNG — needs a designed asset
4. **Duffel LIVE token swap** *(done today — verified live prices flowing)*
5. Pick the tester group + write invite copy

---

## 7. Getting Started

### Run the project
```bash
cd kite-app
npm install
npm run dev      # → http://localhost:3000
```

The gate auto-disables when `GATE_PASSWORD` and `GATE_SECRET` are unset in `.env.local`, so local dev needs no extra setup.

### Key entry points
- **`src/app/page.tsx`** → `HomeClient.tsx` — homepage with search window, trending spots, ROI leaderboard
- **`src/app/deals/DealsClient.tsx`** — the main ranking surface; wind + flight price + sort modes
- **`src/app/spots/[id]/page.tsx`** — spot detail with 14-day forecast, wind distribution, quiver recommendation
- **`src/proxy.ts`** — Next.js 16 edge middleware. Currently runs the beta gate + auth scaffolding
- **`src/lib/scoring.ts`** — ranking math (windScore, ROI, kiteableHoursPct, etc.)
- **`src/lib/flight-api.ts`** — server-only Duffel wrapper with 24h cache
- **`src/lib/sizing-tables.ts`** — wing/windsurf/kite size recommender

### Key directories
- **`src/lib/`** — all data + scoring + API wrappers (~50 files)
- **`src/components/spots/`** — deal cards, detail pages, quiver UI
- **`src/components/deals/`** — `/deals` filters and kite-size nudge
- **`src/hooks/`** — `useProfile`, `useFlightPrice`, `useOriginAirport`, `useWindData`, etc.
- **`scripts/`** — Python ingest from Notion CSV → `spots-data.ts`; Node fetch-spot-images
- **`.planning/`** — GSD planning artifacts (this file lives here)

### Tests
```bash
npm run test     # vitest run — 15 sizing-tables tests + scoring/sport-config/direction tests
npm run lint
npm run build
```

### Where to look first (as a new contributor)
1. **`CLAUDE.md`** at project root — long-form orientation
2. **`.planning/ROADMAP.md`** — phase structure with goals
3. **`.planning/PROJECT.md`** — core value + constraints
4. **`src/app/HomeClient.tsx`** — most representative client component, shows the integration patterns
5. **`src/lib/scoring.ts`** — the actual product math

---

## Stats

- **Timeline:** 2026-04-09 (REQUIREMENTS.md initial) → 2026-05-14 (current)
- **Duration:** ~5 weeks
- **Phases:** 1/7 fully documented; 6/7 shipped-on-code
- **Commits in milestone:** ~172 (since 2026-04-01)
- **Files changed:** 227 (+56,882 / −3,097)
- **Contributors:** 1 (Hendrik, solo)

---

## TL;DR for a new tester

The Wind Market is a beta wind-first travel planner. Type your dates and home airport in the home page search; the deals page ranks spots by wind quality and flight price. Click "Check flight" to see live Duffel prices, then click through to Skyscanner to book. You'll be asked to fill a 4-field profile on first visit (sport, airport, budget, email) — that personalizes the home page after.

What does NOT work yet: in-app booking, accounts, hotels, saved favorites that sync across devices. Those are all v3/v4 milestones.

Feedback channel: Tally form linked in every page footer.
