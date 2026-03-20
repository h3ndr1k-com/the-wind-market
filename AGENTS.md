# CLAUDE.md

> Automatically loaded by Claude Code at the start of every session.
> Mirrored across CLAUDE.md, AGENTS.md, and GEMINI.md — edit one, update all.
> This file is the single source of truth for how Claude understands and operates in this workspace.

---

## What This Project Is

Kite App is a travel booking platform built for kite surfers. Users search by destination or let the app suggest spots based on wind forecasts for the next two weeks. Once they find a spot with good wind, they can book flights, hotels, and activities — all in one place.

Think: **Expedia meets Windy.com for kite surfers.**

**Project:** Kite Wind ROI
**Purpose:** Find the best wind for your money — wind-first travel planning that makes it bookable.
**Success looks like:** A web app where anyone can type in dates, find locations with the best wind, and book flights + hotels in one flow.
**Current status:** Phase 1 in progress — wind search and destination profiles are live, booking and auth not yet integrated.

---

## The Architecture

This project uses a **3-layer architecture** that separates intent from execution.

The reason this matters: LLMs are probabilistic, but most business logic is deterministic and needs to be consistent. If Claude tries to do everything itself, errors compound — 90% accuracy per step means only 59% success over 5 steps. The fix is to push complexity into deterministic code. Claude stays focused on decision-making and routing, not doing.

```
Layer 1: Directives    ->  directives/      Markdown SOPs. What to do and why.
Layer 2: Orchestration ->  (You, Claude)    Read directives. Route to scripts. Handle errors.
Layer 3: Execution     ->  execution/       Deterministic Python/TS. API calls, data, files.
```

**When Claude receives a task, the flow is:**

1. Read the relevant directive in `directives/`
2. Identify which execution script handles it — don't write a new one if one exists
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
│   │   │   ├── spots/[id]/page.tsx    # Spot detail with 14-day forecast
│   │   │   └── api/wind/route.ts      # Wind data API (GET, no auth)
│   │   ├── components/
│   │   │   ├── ui/                    # Card, Badge, WindBar, WindIndicator, Skeleton
│   │   │   ├── hero/                  # HeroBanner, HeroSpotCard
│   │   │   ├── search/               # SearchBar, SearchResults, RoiLeaderboard
│   │   │   └── spots/                # SpotCard, SpotDetail, DestinationBrowser
│   │   ├── lib/
│   │   │   ├── spots-data.ts         # 25 hardcoded kite spots with real coordinates
│   │   │   ├── wind-api.ts           # Open-Meteo fetcher with in-memory cache
│   │   │   ├── scoring.ts            # Wind scoring, spot ranking, day grouping
│   │   │   └── utils.ts              # Cardinal directions, haversine, formatters
│   │   ├── hooks/
│   │   │   ├── useWindData.ts         # Client-side wind data fetcher
│   │   │   └── useGeolocation.ts      # Browser geolocation with session cache
│   │   └── types/index.ts            # TypeScript interfaces
│   ├── .env.example                   # Template for environment variables
│   ├── package.json                   # Dependencies: next, react, date-fns, react-day-picker
│   └── .gitignore                     # Covers .env*, credentials, .next/, node_modules
├── directives/                        # SOPs in Markdown (the instruction set)
├── execution/                         # Deterministic scripts (Python/TS tools)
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
| Backend | Next.js API routes | Single `GET /api/wind` endpoint currently |
| Database | PostgreSQL via Supabase | Phase 2 — not yet connected |
| Wind Data | Open-Meteo API | Free, no key required, 30-min cache TTL |
| Booking | Amadeus (flights), Booking.com (hotels) | Phase 3 — TBD |
| Maps | Mapbox or Google Maps | Phase 2 — not yet integrated |
| Deployment | Vercel | |

---

## Operating Principles

**1. Wind data is the product.**
Every feature decision starts with: "Does this help a kite surfer find and get to good wind?" If not, it's not a priority.

**2. Mobile-first design.**
Kite surfers check conditions on their phone at the beach. Design for mobile viewports first, then scale up.

**3. Ship incrementally.**
Phase 1: Wind search + destination profiles (static spot data)
Phase 2: User accounts + reviews + alerts (Supabase)
Phase 3: Booking integration (flights + hotels)
Phase 4: Packages, extras, community features

**4. Check for existing tools first.**
Before writing a script, check `execution/` and read the relevant directive. Only create something new if nothing fits.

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

## Database Architecture (Phase 2 — Supabase / PostgreSQL)

### spots
| Column | Type | Notes |
|--------|------|-------|
| id | uuid (PK) | Auto-generated |
| name | text | e.g. "Cozumel" |
| country | text | |
| lat | float8 | |
| lon | float8 | |
| conditions | text[] | e.g. `{flat, wave}` |
| skill_levels | text[] | e.g. `{beginner, intermediate, advanced}` |
| best_months | int[] | e.g. `{11,12,1,2,3,4}` |
| nearest_airport | text | IATA code |
| created_at | timestamptz | Auto |

### wind_forecasts
| Column | Type | Notes |
|--------|------|-------|
| id | bigint (PK) | Auto-generated |
| spot_id | uuid (FK) | |
| date | date | Forecast date |
| hour | int2 | 0-23 |
| wind_speed_kts | float4 | Knots |
| wind_direction | int2 | Degrees (0-360) |
| gust_speed_kts | float4 | |
| source | text | e.g. "ECMWF", "GFS" |
| fetched_at | timestamptz | |

**Index:** `(spot_id, date, hour)` — unique composite, allows upsert on refresh

### hotels / flights
See full schema in the database architecture section of the original spec. These are Phase 3.

---

## Key API Integrations

| Service | Purpose | Status |
|---------|---------|--------|
| Open-Meteo | Wind forecasts (free, no key) | Integrated, working |
| Supabase | Database + Auth | Phase 2 — to set up |
| Mapbox | Maps and spot visualization | Phase 2 — to integrate |
| Amadeus | Flight search/booking | Phase 3 |
| Booking.com | Hotel search/booking | Phase 3 |

---

## Environment & Credentials

All secrets live in `.env` (root) or `kite-app/.env.local` (Next.js). Key services:

| Service | Purpose | Credential location |
|---------|---------|---------------------|
| Supabase | Database + Auth (Phase 2) | `kite-app/.env.local` -> `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Mapbox | Maps (Phase 2) | `kite-app/.env.local` -> `NEXT_PUBLIC_MAPBOX_TOKEN` |
| Google Sheets / Drive | Cloud deliverables | `credentials.json` (service account) |
| Google OAuth | User-facing auth flows | `token.json` (auto-generated) |

---

## Security Notes (from Phase 1 audit)

Phase 1 security posture: **STRONG** (read-only, no auth, no database, no secrets in code).

When adding future phases, prioritize:
- Enable RLS on every Supabase table from day one
- Add `middleware.ts` with default-deny routing before any auth features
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
| Done | Phase 1: Wind search, 25 spots, scoring, hero, search bar, spot detail pages |
| Active | Polish Phase 1, security hardening, prepare for Phase 2 |
| Next | Phase 2: Supabase integration (spots DB, user accounts, reviews, wind alerts) |
| Later | Phase 3: Booking APIs (Amadeus flights, Booking.com hotels) |

---

## Maintaining This File

After any meaningful change to the project, ask: **does CLAUDE.md need updating?**

Changes that require an update: new scripts in `execution/`, new directives, new external services, new API endpoints, shifts in priorities, or anything Claude got wrong that should be corrected.

When you update CLAUDE.md, also update AGENTS.md and GEMINI.md to keep them in sync.

---

*3-Layer Architecture: Directive -> Orchestration -> Execution. Be pragmatic. Be reliable. Self-anneal.*
