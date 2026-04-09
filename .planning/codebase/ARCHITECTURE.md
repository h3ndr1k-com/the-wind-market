# Architecture

**Analysis Date:** 2026-04-08

## Pattern Overview

**Overall:** Next.js 16 App Router with Server/Client component hybrid pattern. Separates deterministic wind logic (server-side fetching and scoring) from reactive UI (client components with hooks).

**Key Characteristics:**
- **Server-side data fetching and caching** — Wind forecasts fetched once per request using in-memory cache (30-minute TTL)
- **Client-side state management** — Data retrieved via `useWindData` hook, spot ranking computed client-side with `rankSpots`
- **Context-based sport mode** — Global state for kite vs wing mode via `SportModeProvider`, affects wind scoring
- **Lightweight API** — Single `GET /api/wind` endpoint, no auth, no mutations
- **Static generation** — Spot detail pages pre-rendered via `generateStaticParams`
- **Session-scoped caching** — Geolocation cached in sessionStorage, wind data cached client-side via Map in state

## Layers

**Data Fetching & Caching:**
- Purpose: Retrieve wind forecasts from Open-Meteo, apply in-memory cache
- Location: `src/lib/wind-api.ts`, `src/app/api/wind/route.ts`
- Contains: `fetchAllWindForecasts`, `fetchSpotForecast`, `parseResponse`, batch fetcher with 5-spot batches
- Depends on: Open-Meteo API (free, no key required)
- Used by: API route, spot detail page (server-side), home page client components

**Scoring & Ranking:**
- Purpose: Score wind quality, proximity, and composite ranking; group forecasts by day
- Location: `src/lib/scoring.ts`
- Contains: `scoreWind`, `scoreProximity`, `rankSpots`, `rankLocations`, `groupForecastByDay`, `DayForecast` interface
- Depends on: Types, utils (haversine distance)
- Used by: HomeClient, DealsClient, spot detail pages

**Data Models:**
- Purpose: Define all TypeScript types for spots, forecasts, rankings
- Location: `src/types/index.ts`
- Contains: `KiteSpot`, `SpotForecast`, `RankedSpot`, `HourlyWind`, `SearchFilters`, `CommunityUser`, `SpotReview`

**Spot Data:**
- Purpose: Hardcoded kite spot definitions (Phase 1); abstraction layer for Phase 2 Supabase migration
- Location: `src/lib/spots-data.ts`, `src/lib/spots-db.ts`
- Contains: `KITE_SPOTS` array, `KITE_LOCATIONS` array
- Used by: Home page, spot detail pages, search components

**Utilities:**
- Purpose: Math (haversine, circular mean), formatting, lookup tables (airports, cardinal directions)
- Location: `src/lib/utils.ts`
- Contains: `haversineDistance`, `degreesToCardinal`, `windQualityLabel`, `findNearestAirport`

## Data Flow

**Home Page (Wind Search + Browse):**

1. User navigates to `/` (Server: `src/app/page.tsx`)
2. Server calls `getAllSpots()` from `spots-db.ts` → returns hardcoded `KITE_SPOTS`
3. Spots passed to `<HomeClient>` (Client: `src/app/HomeClient.tsx`)
4. HomeClient renders:
   - `<HeroSection>` with `<SearchWindow>` (destination/date picker)
   - `<TrendingSpots>` and `<RoiLeaderboard>` (both use ranked spots)
5. HomeClient calls `useWindData()` hook:
   - Hook fetches `GET /api/wind` (triggers server-side `fetchAllWindForecasts` + 30-min cache)
   - Response parsed into `Map<spotId, HourlyWind[]>`
   - Stored in React state
6. HomeClient memoizes `rankSpots(spots, forecasts, null, location, sportMode)` to produce `RankedSpot[]`
7. `RankedSpot[]` sorted by composite score, top 6 → `TrendingSpots`, all ranked → `RoiLeaderboard`
8. Sport mode toggle (via `useSportMode()`) re-triggers ranking computation

**Spot Detail Page (14-Day Forecast):**

1. User clicks spot from home or search results → `/spots/[id]`
2. Server route (src/app/spots/[id]/page.tsx):
   - Calls `generateStaticParams()` to pre-render all 450+ spots at build time
   - Calls `getSpotBySlug(id)` → spot data
   - Calls `fetchAllWindForecasts([spot])` → single-spot forecast (cached)
   - Calls `groupForecastByDay(hourly, sportMode)` → array of `DayForecast` (one per calendar day)
3. Passes spot, hourly forecast, and location to `<SpotDetail>` (Client)
4. SpotDetail renders:
   - Hero image, spot metadata (skill level, price, best months)
   - Wind metrics (7-day avg score, reliability %, consistency)
   - `<ForecastTable>` (14-day day-by-day breakdown)
   - `<WindRose>` (wind direction distribution)
   - `<QuiverRecommendation>` (board suggestions based on wind)
5. Sport mode toggle re-groups forecast by day with new scoring

**Deals Page (6-Month Opportunities):**

1. User navigates to `/deals` or clicks "Search" in hero
2. Server (`src/app/deals/page.tsx`) fetches spots, passes to `<DealsClient>`
3. DealsClient:
   - Calls `useWindData()` for all forecasts
   - Calls `useGeolocation()` to optionally get user location
   - Reads URL search params for trip dates/filters
   - Memoizes `rankSpots()` with selected date, user location, sport mode
   - Displays results as `DealCard` grid
4. Sorting options: "Trip Score" (composite), "Wind Score", "Lowest Cost"
5. Each card shows spot name, wind score, estimated trip cost, skill level

**Search Window (Destination Picker):**

1. User enters destination (spot, country, or region), dates, preferences
2. Client-side component (`SearchWindow`) builds `SearchFilters` object
3. On submit, encodes filters to URL params and navigates to `/deals?...`
4. DealsClient decodes params, filters/sorts spots accordingly

## Key Abstractions

**RankedSpot:**
- Purpose: Encapsulates a spot with all derived scores and metrics
- Examples: `src/lib/scoring.ts` → `rankSpots()`
- Pattern: Computed once, passed through component tree via props, never mutated

**DayForecast:**
- Purpose: Groups hourly wind data by calendar day with aggregated score
- Pattern: Created by `groupForecastByDay()`, used by ForecastTable and spot-detail metrics
- Contains: date string, daytime hours (8-18 UTC), all hours, wind score, kiteable hours count

**SearchFilters:**
- Purpose: Encapsulates all user-selected trip and wind preferences
- Pattern: Built in SearchWindow, serialized to URL params, deserialized in DealsClient
- Used to compute trip recommendations and filter results

**SportModeContext:**
- Purpose: Global kite vs wing mode state
- Pattern: Stored in localStorage, provided at root level, accessed via `useSportMode()` hook
- Effect: Changes wind scoring thresholds and forces re-ranking

## Entry Points

**Home (`src/app/page.tsx`):**
- Location: `/`
- Triggers: User lands on site
- Responsibilities: Fetch spots, render home layout with hero, search bar, trending spots

**Spot Detail (`src/app/spots/[id]/page.tsx`):**
- Location: `/spots/{spotId}`
- Triggers: User clicks on a spot card
- Responsibilities: Pre-render all spots at build time, fetch single-spot forecast, render 14-day detail view

**Deals (`src/app/deals/page.tsx`):**
- Location: `/deals?...`
- Triggers: User submits search form or navigates from results
- Responsibilities: Fetch spots, apply URL filters, render search results page

**Community (`src/app/community/page.tsx`):**
- Location: `/community`
- Triggers: User navigates to community section
- Responsibilities: Render user profiles and spot reviews (mock data in Phase 1)

**API Wind Route (`src/app/api/wind/route.ts`):**
- Location: `GET /api/wind`
- Triggers: Client-side `useWindData` hook
- Responsibilities: Fetch all spot forecasts, cache 30 minutes, return as JSON

## Error Handling

**Strategy:** Graceful degradation with inline error messages, no fatal crashes

**Patterns:**

- **API failures:** `useWindData` catches fetch errors, stores error message, sets loading=false. UI shows "Failed to load wind data" banner. HomeClient still renders, just with empty rankings.
- **Wind fetch batch errors:** `wind-api.ts` catches per-spot errors, logs them, sets that spot's forecast to empty array `[]`. Other spots proceed.
- **Missing spot data:** Spot detail page shows `notFound()` if spot slug not found.
- **Geolocation denied:** `useGeolocation` stores error message, ranking proceeds with `location=null` (proximity score defaults to 50).

## Cross-Cutting Concerns

**Logging:** Console only, no external service. Errors logged with context (e.g., "Wind API error: {spot.name}").

**Validation:** Type safety via TypeScript strict mode. No runtime validation (Zod imported but not yet used). URL params assumed valid.

**Authentication:** None in Phase 1. MockUser and CommunityUser types defined for Phase 2 (Supabase).

**Caching:** 
- Server-side: 30-minute TTL in-memory cache keyed by sorted spot IDs (`wind-api.ts`)
- Client-side: Forecasts held in React state during page session
- Browser: Geolocation cached in sessionStorage, sport mode cached in localStorage

**Performance:** 
- Open-Meteo requests batched (5 spots per batch) with 200ms delay between batches to respect API
- Spot detail pages pre-rendered at build time to avoid runtime fetch
- Memoization in HomeClient and DealsClient prevents unnecessary ranking recalculation

---

*Architecture analysis: 2026-04-08*
