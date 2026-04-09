# Codebase Structure

**Analysis Date:** 2026-04-08

## Directory Layout

```
kite-app/
├── src/
│   ├── app/                           # Next.js App Router pages and API routes
│   │   ├── layout.tsx                 # Root layout with providers
│   │   ├── page.tsx                   # Home page (server, fetches spots)
│   │   ├── HomeClient.tsx             # Home page client component (wind search, trending)
│   │   ├── middleware.ts              # Request middleware (placeholder for Phase 2)
│   │   │
│   │   ├── api/
│   │   │   └── wind/
│   │   │       └── route.ts           # GET /api/wind — fetch all forecasts
│   │   │
│   │   ├── spots/[id]/
│   │   │   └── page.tsx               # Spot detail page (14-day forecast)
│   │   │
│   │   ├── deals/
│   │   │   ├── page.tsx               # Deals page (server, fetches spots)
│   │   │   └── DealsClient.tsx        # Deals page client (search results, sorting)
│   │   │
│   │   ├── community/
│   │   │   ├── page.tsx               # Community page (server)
│   │   │   └── CommunityClient.tsx    # Community page client (activity feed, reviews)
│   │   │
│   │   └── locations/[slug]/
│   │       └── page.tsx               # Location detail page (future)
│   │
│   ├── components/                    # Reusable React components
│   │   ├── providers/
│   │   │   ├── sport-mode-provider.tsx    # Context for kite/wing toggle
│   │   │   └── theme-provider.tsx         # Dark/light theme context
│   │   │
│   │   ├── ui/                        # Primitive UI components
│   │   │   ├── card.tsx               # Reusable card container
│   │   │   ├── badge.tsx              # Skill/water condition badge
│   │   │   ├── wind-bar.tsx           # Horizontal wind speed bar
│   │   │   ├── wind-indicator.tsx     # Wind compass/direction indicator
│   │   │   ├── loading-skeleton.tsx   # Skeleton loaders for cards
│   │   │   ├── star-rating.tsx        # Star rating display (for reviews)
│   │   │   ├── sport-toggle.tsx       # Kite/Wing toggle button
│   │   │   ├── icons.tsx              # Material Symbols icon wrapper
│   │   │   └── theme-toggle.tsx       # Light/dark mode toggle
│   │   │
│   │   ├── layout/                    # Page layout components
│   │   │   ├── top-nav.tsx            # Header navigation
│   │   │   ├── bottom-nav.tsx         # Mobile bottom navigation
│   │   │   └── footer.tsx             # Footer
│   │   │
│   │   ├── home/                      # Home page specific components
│   │   │   ├── hero-section.tsx       # Hero banner with headline and search
│   │   │   ├── trending-spots.tsx     # Top 6 spots grid
│   │   │   ├── roi-leaderboard.tsx    # Full leaderboard/ranking
│   │   │   └── upgrade-banner.tsx     # Upsell/CTA banner
│   │   │
│   │   ├── search/                    # Search and filter components
│   │   │   ├── search-window.tsx      # Destination/date picker form
│   │   │   ├── search-bar.tsx         # Search text input
│   │   │   ├── search-results.tsx     # Results grid with filter tabs
│   │   │   ├── roi-leaderboard.tsx    # Leaderboard on results page
│   │   │   ├── OpportunityCard.tsx    # Single opportunity card in grid
│   │   │   └── SixMonthResults.tsx    # 6-month opportunity results
│   │   │
│   │   ├── spots/                     # Spot-specific components
│   │   │   ├── spot-detail.tsx        # Spot detail page main component
│   │   │   ├── spot-card.tsx          # Spot card in grid (with ranking badge)
│   │   │   ├── destination-browser.tsx    # Spot directory/browse
│   │   │   ├── forecast-table.tsx     # 14-day hourly forecast table
│   │   │   ├── wind-rose.tsx          # Wind direction rose plot
│   │   │   ├── wind-tip-panel.tsx     # Wind education panel
│   │   │   └── quiver-recommendation.tsx  # Board size/type recommendations
│   │   │
│   │   ├── community/                 # Community page components
│   │   │   ├── activity-feed.tsx      # Recent check-ins and reviews
│   │   │   ├── activity-card.tsx      # Single activity item
│   │   │   ├── community-hero.tsx     # Community page hero
│   │   │   ├── user-profiles.tsx      # User card grid
│   │   │   ├── user-card.tsx          # Single user card
│   │   │   ├── user-avatar.tsx        # User profile picture
│   │   │   ├── spot-reviews.tsx       # Reviews for a spot
│   │   │   ├── review-card.tsx        # Single review card
│   │   │   └── star-rating.tsx        # Star rating display (duplicate)
│   │   │
│   │   ├── locations/                 # Location/area components
│   │   │   ├── location-detail.tsx    # Location page main
│   │   │   ├── location-card.tsx      # Location card in grid
│   │   │   └── hotel-card.tsx         # Hotel recommendation card
│   │   │
│   │   ├── hero/                      # Legacy hero components (deprecated)
│   │   │   ├── hero-banner.tsx        # Banner component
│   │   │   └── hero-spot-card.tsx     # Spot card variant
│   │   │
│   │   └── theme-provider.tsx         # Theme context provider
│   │
│   ├── hooks/                         # Custom React hooks
│   │   ├── useWindData.ts             # Fetch forecasts from API
│   │   └── useGeolocation.ts          # Browser geolocation with session cache
│   │
│   ├── lib/                           # Utilities and data
│   │   ├── wind-api.ts                # Open-Meteo fetcher with 30-min cache
│   │   ├── scoring.ts                 # Wind scoring and spot ranking
│   │   ├── spots-data.ts              # Hardcoded 450+ spot definitions
│   │   ├── spots-db.ts                # Spot data abstraction (Phase 1 = spots-data, Phase 2 = Supabase)
│   │   ├── community-data.ts          # Mock community data (users, reviews, activity)
│   │   ├── hotels-data.ts             # Mock hotel data
│   │   ├── spot-images.ts             # Map spot IDs to image URLs
│   │   ├── locations-data-helpers.ts  # Helper functions for location data
│   │   ├── utils.ts                   # Math and formatting utilities
│   │   └── supabase/
│   │       ├── client.ts              # Supabase client (Phase 2)
│   │       └── server.ts              # Supabase server client (Phase 2)
│   │
│   └── types/
│       └── index.ts                   # All TypeScript interfaces and types
│
├── public/                            # Static assets
│   ├── images/                        # Spot images, logos, icons
│   └── ...
│
├── .planning/
│   └── codebase/                      # This folder — architecture docs
│
├── package.json                       # Dependencies
├── tsconfig.json                      # TypeScript config with @ path alias
├── tailwind.config.js                 # Tailwind CSS config
├── next.config.ts                     # Next.js config
├── eslint.config.mjs                  # ESLint rules
├── postcss.config.js                  # PostCSS config for Tailwind
├── .gitignore                         # Git ignore rules
└── .env.local                         # Environment variables (gitignored)
```

## Directory Purposes

**`src/app/`:**
- Purpose: Next.js App Router pages and API routes
- Contains: Server-side page components, API handlers, layout wrapping
- Key files: `page.tsx` (home), `layout.tsx` (root), `api/wind/route.ts` (forecast API)

**`src/components/`:**
- Purpose: Reusable React components organized by feature
- Contains: Client components (marked "use client"), provider contexts, UI primitives
- Key files: `ui/` folder for shared primitives, `home/`, `search/`, `spots/` for feature-specific components

**`src/components/ui/`:**
- Purpose: Atomic UI components used across multiple features
- Contains: Card, Badge, WindBar, WindIndicator, Skeleton, SportToggle, ThemeToggle
- Pattern: Fully reusable, no business logic, styled with Tailwind

**`src/components/providers/`:**
- Purpose: React Context providers for global state
- Contains: `SportModeProvider` (kite vs wing), `ThemeProvider` (dark/light)
- Pattern: Wrap root layout, accessed via hooks (`useSportMode`, `useTheme`)

**`src/components/home/`:**
- Purpose: Home page specific components
- Contains: `HeroSection` (headline + search), `TrendingSpots` (top 6), `RoiLeaderboard` (full ranking), `UpgradeBanner`

**`src/components/search/`:**
- Purpose: Search form and search results display
- Contains: `SearchWindow` (destination picker), `SearchResults` (results grid), filter tabs
- Used by: Home hero, deals page

**`src/components/spots/`:**
- Purpose: Spot detail page and spot card components
- Contains: `SpotDetail` (14-day page), `SpotCard` (grid card), `ForecastTable`, `WindRose`, `QuiverRecommendation`
- Key abstraction: `SpotDetail` is large client component that renders all spot-specific sections

**`src/components/community/`:**
- Purpose: Community page components
- Contains: Activity feed, user profiles, spot reviews
- Status: Mock data in Phase 1, will integrate Supabase reviews in Phase 2

**`src/hooks/`:**
- Purpose: Custom React hooks for data fetching and browser APIs
- Contains: `useWindData` (fetch from `/api/wind`), `useGeolocation` (browser location)
- Pattern: Return loading/error state, cache data client-side

**`src/lib/`:**
- Purpose: Business logic, data, utilities
- Contains: Wind scoring, spot data, Open-Meteo fetching, formatting utilities
- Key files:
  - `wind-api.ts` — Orchestrates Open-Meteo requests with in-memory caching
  - `scoring.ts` — Wind quality score, proximity score, spot ranking algorithm
  - `spots-db.ts` — Data abstraction layer (currently hardcoded, will switch to Supabase)
  - `utils.ts` — Haversine distance, cardinal directions, formatting

**`src/types/`:**
- Purpose: TypeScript type definitions
- Contains: `KiteSpot`, `HourlyWind`, `RankedSpot`, `SearchFilters`, community types
- Pattern: Single file, import throughout codebase as `import { KiteSpot } from "@/types"`

## Key File Locations

**Entry Points:**
- `src/app/page.tsx` → Home
- `src/app/spots/[id]/page.tsx` → Spot detail
- `src/app/deals/page.tsx` → Deals/search results
- `src/app/community/page.tsx` → Community

**Configuration:**
- `tsconfig.json` → TypeScript, sets `@/*` alias to `src/*`
- `tailwind.config.js` → Tailwind CSS theme (colors, fonts)
- `next.config.ts` → Next.js settings
- `package.json` → Dependencies

**Core Logic:**
- `src/lib/wind-api.ts` → Wind data fetching and caching
- `src/lib/scoring.ts` → Wind scoring and ranking algorithm
- `src/lib/spots-data.ts` → 450+ spot definitions

**Data Types:**
- `src/types/index.ts` → All TypeScript interfaces

**Testing:**
- Not yet set up (Phase 2+)

## Naming Conventions

**Files:**
- **Component files (React):** Lowercase with hyphens, e.g., `spot-detail.tsx`, `hero-section.tsx`
- **Utility/data files:** Lowercase with hyphens, e.g., `wind-api.ts`, `spots-db.ts`
- **API routes:** Folder + `route.ts`, e.g., `api/wind/route.ts`
- **Dynamic routes:** Brackets, e.g., `spots/[id]/page.tsx`

**Directories:**
- Feature-specific: Singular or plural matching domain, e.g., `components/spots/`, `components/search/`
- Utility directories: Descriptive, e.g., `lib/`, `hooks/`, `types/`

**Components:**
- **Function name:** PascalCase, e.g., `SpotDetail`, `HeroSection`
- **File name:** Lowercase with hyphens, e.g., `spot-detail.tsx`, `hero-section.tsx`
- **Exception:** If filename starts uppercase (e.g., `OpportunityCard.tsx`), function is already PascalCase

**Variables/Functions:**
- **camelCase:** Normal functions and variables, e.g., `rankSpots()`, `windScore`, `formatDate()`
- **UPPER_SNAKE_CASE:** Constants, e.g., `KITE_SPOTS`, `CACHE_TTL`, `REGIONS`

**Types:**
- **PascalCase:** All interfaces and types, e.g., `KiteSpot`, `RankedSpot`, `SearchFilters`

## Where to Add New Code

**New Feature (e.g., reviews, alerts):**
- Page route: `src/app/feature-name/page.tsx` (server) + `src/app/feature-name/FeatureClient.tsx` (client)
- Components: `src/components/feature-name/*.tsx` (feature-specific) + `src/components/ui/*.tsx` (if reusable)
- Logic: `src/lib/feature-data.ts` (data/mocking) or `src/lib/feature-helpers.ts` (utilities)
- Types: Add to `src/types/index.ts`

**New Component (e.g., card variant, button):**
- Shared/reusable: `src/components/ui/component-name.tsx`
- Feature-specific: `src/components/feature-name/component-name.tsx`
- Pattern: Function component with typed props, no side effects

**New Utility/Helper:**
- Math/formatting: Add to `src/lib/utils.ts`
- Feature-specific: `src/lib/feature-helpers.ts`
- Data transform: `src/lib/feature-data.ts`

**New Hook:**
- Browser API (geolocation, storage): `src/hooks/useBrowserApi.ts`
- Data fetching: `src/hooks/useFetch.ts`
- Pattern: Use `"use client"`, return loading/error/data state

**New API Endpoint:**
- Create folder: `src/app/api/endpoint-name/`
- Add file: `src/app/api/endpoint-name/route.ts`
- Pattern: Export named function `export async function GET/POST/PUT/DELETE()`

## Special Directories

**`.next/`:**
- Purpose: Next.js build output
- Generated: Yes
- Committed: No (in `.gitignore`)

**`node_modules/`:**
- Purpose: Installed dependencies
- Generated: Yes (from `package.json` + `npm install`)
- Committed: No

**`public/`:**
- Purpose: Static assets served directly
- Generated: No
- Committed: Yes

**`.planning/`:**
- Purpose: Architecture and planning documents
- Generated: Yes (by GSD mapper)
- Committed: Yes

## Import Patterns

**Path alias:**
- Use `@/` prefix for imports from `src/`: `import { SpotDetail } from "@/components/spots/spot-detail"`
- Defined in `tsconfig.json`: `"paths": { "@/*": ["./src/*"] }`

**Relative imports (rare):**
- Only use for same-folder imports: `import { helper } from "./helper"`

**Module structure:**
- Components: `export function ComponentName() { ... }`
- Utils: `export function functionName() { ... }`, `export const CONSTANT = ...`
- Hooks: `export function useHookName() { ... }`
- Types: `export type TypeName = ...`, `export interface InterfaceName { ... }`

## Component Patterns

**Server Components (most pages):**
```typescript
// src/app/feature/page.tsx
import { DataComponent } from "@/components/feature/data-component";

export default async function Page() {
  const data = await fetchData();
  return <DataComponent data={data} />;
}
```

**Client Components (interactive state):**
```typescript
// src/components/feature/feature-client.tsx
"use client";

import { useState, useEffect } from "react";
import { useCustomHook } from "@/hooks/useCustomHook";

export function FeatureClient({ initialData }: Props) {
  const [state, setState] = useState(initialData);
  const { data, loading } = useCustomHook();
  
  return <div>{/* render */}</div>;
}
```

**Provider Pattern (global state):**
```typescript
// src/components/providers/feature-provider.tsx
"use client";

const Context = createContext<State | undefined>(undefined);

export function FeatureProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>(initialState);
  return <Context.Provider value={{ state, setState }}>{children}</Context.Provider>;
}

export function useFeature() {
  const context = useContext(Context);
  if (!context) throw new Error("useFeature must be within FeatureProvider");
  return context;
}
```

---

*Structure analysis: 2026-04-08*
