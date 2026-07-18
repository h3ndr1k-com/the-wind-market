# CLAUDE.md

> Automatically loaded by Claude Code at the start of every session.
> Operational guidance is mirrored in CLAUDE.md and GEMINI.md — update both.
> This file is the single source of truth for how Claude understands and operates in this workspace.

---

## What This Project Is

Kite App is a wind-first travel planning platform for kite surfers. Users search by destination or let the app suggest spots based on wind forecasts for the next two weeks. Once they find a spot with good wind, the app shows accurate flight prices and sends them out to book flights (Skyscanner) and hotels (Booking.com) via affiliate links — we plan the trip, partners handle the booking.

Think: **Expedia meets Windy.com for kite surfers.**

**Project:** The Wind Market
**Live URL:** [thewindmarket.com](https://thewindmarket.com) (apex 307→www, both SSL)
**Purpose:** Find the best wind for your money — wind-first travel planning that makes it bookable.
**Success looks like:** A web app where anyone can type in dates, find locations with the best wind, and book flights + hotels in one flow.
**Current status:** Beta — wind search, deals, Travelpayouts/Duffel flight prices, 416 spots, Supabase auth and profiles, alerts, reviews, trips, and direct messaging are implemented.

---

## The Architecture

This project uses a **3-layer architecture** that separates intent from execution.

The reason this matters: LLMs are probabilistic, but most business logic is deterministic and needs to be consistent. If Claude tries to do everything itself, errors compound — 90% accuracy per step means only 59% success over 5 steps. The fix is to push complexity into deterministic code. Claude stays focused on decision-making and routing, not doing.

```
Layer 1: Directives    ->  directives/      Markdown SOPs. What to do and why.
Layer 2: Orchestration ->  (You, Claude)    Read directives. Route to scripts. Handle errors.
Layer 3: Execution     ->  kite-app/src/lib, kite-app/scripts, and API routes.
                                         Deterministic TypeScript/Python, data, and integrations.
```

**When Claude receives a task, the flow is:**

1. Read the relevant directive in `directives/`
2. Check `kite-app/scripts/`, `kite-app/src/lib/`, and the relevant API routes before adding code
3. Prepare inputs and run the script
4. Self-anneal if something breaks (see below)
5. Deliver output to the cloud or commit to the codebase

---

## Project Structure

```
.
├── CLAUDE.md                          # This file — always loaded first
├── kite-app/                          # Next.js application
│   ├── src/
│   │   ├── app/                       # App Router pages + API routes
│   │   │   ├── page.tsx               # Home page (wind search + hero + browser)
│   │   │   ├── spots/[id]/page.tsx    # Spot detail with forecast and booking links
│   │   │   └── api/                    # Wind, search, flight, alert, and community APIs
│   │   ├── components/
│   │   │   ├── ui/                    # Card, Badge, WindBar, WindIndicator, Skeleton
│   │   │   ├── hero/                  # HeroBanner, HeroSpotCard
│   │   │   ├── search/               # Search window and date controls
│   │   │   └── spots/                # SpotCard, SpotDetail, DestinationBrowser
│   │   ├── lib/
│   │   │   ├── spots-data.ts         # Generated static catalog of 416 spots
│   │   │   ├── wind-api.ts           # Open-Meteo fetcher with in-memory cache
│   │   │   ├── scoring.ts            # Wind scoring, spot ranking, day grouping
│   │   │   └── utils.ts              # Cardinal directions, haversine, formatters
│   │   ├── hooks/
│   │   │   ├── useWindData.ts         # Client-side wind data fetcher
│   │   │   └── useGeolocation.ts      # Browser geolocation with session cache
│   │   └── types/index.ts            # TypeScript interfaces
│   ├── scripts/                        # Maintenance, audit, and data-refresh tools
│   ├── execution/                      # Reserved; currently empty
│   ├── supabase/migrations/            # Live schema migrations (001–016)
│   ├── .env.example                   # Template for environment variables
│   ├── package.json                   # Dependencies: next, react, date-fns, react-day-picker
│   └── .gitignore                     # Covers .env*, credentials, .next/, node_modules
├── directives/                        # SOPs in Markdown (the instruction set)
├── .tmp/                              # Intermediate files — never commit, always regeneratable
├── .env                               # API keys and secrets (gitignored)
├── credentials.json                   # Google service account credentials (gitignored)
└── token.json                         # Google OAuth token (gitignored)
```

---

## Tech Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind CSS 4 | Mobile-first design |
| Backend | Next.js API routes | `/api/wind`, `/api/flights/*`, `/api/search`, `/api/alerts` |
| Database | PostgreSQL via Supabase | Live — auth, community, alerts, messaging, and caches |
| Wind Data | Open-Meteo API | Free, no key required, 30-min cache TTL |
| Flight prices | Travelpayouts (cached, primary) + Duffel (live fallback) | Affiliate-only; no in-app booking |
| Affiliate out | Skyscanner (flights), Booking.com (hotels) | Deep-link CTAs — how we monetize |
| Maps | Mapbox or Google Maps | Phase 2 — not yet integrated |
| Deployment | Vercel | |

---

## Operating Principles

**1. Wind data is the product.**
Every feature decision starts with: "Does this help a kite surfer find and get to good wind?" If not, it's not a priority.

**2. Mobile-first design.**
Kite surfers check conditions on their phone at the beach. Design for mobile viewports first, then scale up.

**3. Ship incrementally.**
Phase 1: Wind search + destination profiles (static spot data) ✓
Phase 2: Flight prices alongside wind (Travelpayouts cached + Duffel live fallback + affiliate CTAs) ✓
Current: Search trust, pricing coverage/performance, and conversion polish
Shipped platform capabilities: Supabase accounts/profiles, alerts, reviews, trips, and direct messaging
Later: deeper hotel discovery and community refinements

**4. Check for existing tools first.**
Before adding a tool, check `kite-app/scripts/`, `kite-app/src/lib/`, existing API routes, and the relevant directive. `kite-app/execution/` is reserved and currently empty.

**5. Self-anneal when things break.**
Errors are learning opportunities:
- Read the full error message and stack trace
- Fix the script
- If re-running costs money or API credits, confirm with the user first
- Test the fix
- Update the directive with what you learned
- The system is now stronger

The loop is: **Fix -> Test -> Update directive -> Continue.**

**6. Directives are living documents.**
When you discover a better approach, an API constraint, or an edge case — update the relevant directive. Never create or overwrite a directive without asking first.

**7. Ask before spending.**
Never re-run a script that uses paid API credits after a failure without confirming with the user.

**8. Keep API costs low early on.**
Use free tiers (Open-Meteo, Supabase free) during development. Only integrate paid booking APIs when the UX is proven.

---

## Commands

```bash
cd kite-app && npm run dev       # Start development server
cd kite-app && npm run build     # Production build
cd kite-app && npm run lint      # Run linter
cd kite-app && npm run test      # Run tests
```

---

## Multi-Model Review (Claude is the primary agent for this repo)

Claude builds. Two other models are on call as checks. These are REAL CLI calls.
If the CLI is missing or not authenticated, the command fails — report that and
do NOT fabricate a review or a summary. A faked review is worse than none.

### Code review — Codex / GPT  (gate: run before calling anything "done")

After writing or changing any feature:

```bash
codex review --uncommitted "Review for bugs, security, edge cases, and API-contract breaks. Be specific, cite files/lines, separate blocking issues from nits."
```

Scriptable fallback (pipes the diff, read-only so Codex can't edit files):

```bash
git diff HEAD | codex exec --sandbox read-only --full-auto "Review this diff. List blocking issues vs nits, cite files/lines."
```

- Read findings → fix what's blocking → re-run until clean → THEN say done.
- `--full-auto` (or non-interactive exec) is REQUIRED, or Codex hangs waiting
  for approval.
- Spends OpenAI credits per run. Skip the full review on trivial diffs.

### Large / binary files — Gemini  (read first, don't flood context)

Any file over ~1,000 lines, or any PDF or video: do NOT read it straight into
context. Route it through Gemini and work from the summary it returns.

```bash
gemini -p "Summarize this — structure, key logic, and anything risky. @path/to/file"
```

- `@file` injection handles source, PDFs, and video.
- Huge logs/diffs can be piped instead:  `gemini -p "Summarize, flag root cause:" < big.log`

---

## Planning Structure (GSD)

Detailed requirements, roadmap, research, and codebase analysis live in `kite-app/.planning/`:

```text
kite-app/.planning/
├── PROJECT.md          # Project context, core value, key decisions
├── STATE.md            # Current position, session continuity
├── REQUIREMENTS.md     # 53 v1 requirements mapped to Phase 2.1–2.4
├── ROADMAP.md          # Phase structure with goals, deps, success criteria
├── config.json         # GSD workflow config (YOLO, coarse, parallel)
├── research/           # 5 docs: stack, features, architecture, pitfalls, summary
└── codebase/           # 7 docs: architecture, stack, structure, conventions, etc.
```

**Source of truth for phase priorities:** `.planning/ROADMAP.md` (not this file).

## Database Architecture (live)

Supabase PostgreSQL is in production. Migrations `001`–`016` cover alerts, beta signups, profiles, community trips and reviews, direct messaging, wind and flight caches, price history, route baselines, and current flight quotes. The generated `spots-data.ts` catalog remains the source of truth for spot metadata; it is not evidence that the rest of the product is database-free.

Browser-facing tables use RLS. Service-role access stays server-only for caches, alert cron work, and administrative writes. Any schema change must be an ordered, uniquely numbered migration and preserve those access boundaries.

---

## Key API Integrations

Revenue model is **affiliate-only** — no in-app booking. We show accurate wind + an accurate flight price, then send the user out to Skyscanner (flights) and Booking.com (hotels) affiliate links. We never process a payment or hold an order.

Flight price resolution chain (see `src/lib/pricing.ts`): short-TTL cache → **Travelpayouts** (cached Aviasales fares, free, primary) → **Duffel live** (only on a Travelpayouts cache-miss). Baseline/typical price + deal detection layer on top (`computeDeal`, `DEAL_THRESHOLD_PCT`).

| Service | Purpose | Status |
|---------|---------|--------|
| Open-Meteo | Wind forecasts (free, no key) | Integrated, working |
| Travelpayouts | Flight prices (cached Aviasales, primary) + affiliate ticket links | Integrated, working |
| Duffel | Live flight price fallback (cache-miss only) | Integrated, working |
| Skyscanner | Flight affiliate deep-link CTA (no API key needed) | Integrated, working |
| Booking.com | Hotel affiliate links | Integrated (links); deeper hotel search later |
| Amadeus Self-Service | Legacy price fallback + price quartiles | Wired but dormant — signups closed May 2026 (enterprise-only) |
| Supabase | Database + Auth | Integrated (auth, profiles, alerts, community, messaging, caches) |
| Mapbox | Maps and spot visualization | Deferred |

---

## Environment & Credentials

All secrets live in `.env` (root) or `kite-app/.env.local` (Next.js). Key services:

| Service | Purpose | Credential location |
|---------|---------|---------------------|
| Travelpayouts | Flight prices (cached, primary) + affiliate links | `kite-app/.env.local` -> `TRAVELPAYOUTS_TOKEN` |
| Duffel | Live flight price fallback (cache-miss only) | `kite-app/.env.local` -> `DUFFEL_ACCESS_TOKEN`, `DUFFEL_API_VERSION` |
| Amadeus | Legacy price fallback + quartiles (dormant) | `kite-app/.env.local` -> `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `AMADEUS_HOSTNAME` |
| Supabase | Database + Auth | `kite-app/.env.local` -> `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Mapbox | Maps (deferred) | `kite-app/.env.local` -> `NEXT_PUBLIC_MAPBOX_TOKEN` |
| Google Sheets / Drive | Cloud deliverables | `credentials.json` (service account) |
| Google OAuth | User-facing auth flows | `token.json` (auto-generated) |

**CRITICAL:** Flight API credentials (`DUFFEL_ACCESS_TOKEN`, `AMADEUS_CLIENT_ID`/`SECRET`) must NEVER use `NEXT_PUBLIC_` prefix. They are server-only — all flight API calls go through `/api/flights/*` routes, not the client.

---

## Security Notes

The application now has authentication, database-backed community features, and unauthenticated write endpoints, so the old read-only Phase 1 posture no longer applies.

Prioritize:
- Enable RLS on every browser-accessible Supabase table
- Maintain the existing `src/middleware.ts` auth boundaries as protected routes evolve
- Use `supabase.auth.getUser()` (not `getSession()`) for server-side validation
- Never put service_role key in client code (use `NEXT_PUBLIC_` only for anon key)
- Add rate limiting to any endpoint calling paid APIs
- Validate all user input server-side with Zod

---

## Key People & Context

**Primary user:** Hendrik — kite surfer building a tool for fellow kite surfers to find wind and book trips.

---

## Current Priorities

| Status | Task |
|--------|------|
| Done | Phase 1: Wind search, 416 spots (Notion-managed), scoring, hero, search bar, spot detail, quiver, deals filters |
| Done | Phase 2: Flight price integration (Travelpayouts cached primary + Duffel live fallback + deal detection), kiteable-days rating, ROI |
| Active | Search trust, flight-price coverage/performance, mobile UX, and conversion polish |
| Done | Supabase auth/profiles, alerts, reviews, trips, and direct messaging |
| Later | Deeper hotel discovery and community refinements |

**Detailed roadmap:** See `kite-app/.planning/ROADMAP.md` for Phase 2.1–2.4 breakdown with requirements, success criteria, and dependencies.

---

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

---

## Maintaining This File

After any meaningful change to the project, ask: **does CLAUDE.md need updating?**

Changes that require an update: new scripts or deterministic modules, new directives, new external services, new API endpoints, schema changes, shifts in priorities, or anything Claude got wrong that should be corrected.

When you update this operational guidance, update GEMINI.md to keep it in sync.

---

*3-Layer Architecture: Directive -> Orchestration -> Execution. Be pragmatic. Be reliable. Self-anneal.*
