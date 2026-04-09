# Testing Patterns

**Analysis Date:** 2026-04-08

## Test Framework

**Status:** No test framework currently configured or in use.

**Not Installed:**
- No Jest, Vitest, Mocha, or other test runner in `package.json`
- No test configuration files (`jest.config.js`, `vitest.config.ts`, etc.)
- No test files in codebase (`*.test.ts`, `*.test.tsx`, `*.spec.ts`, `*.spec.tsx`)
- No `__tests__` directories

## Current Safety Net

**Static Type Checking:**
- TypeScript with strict mode enabled (`tsconfig.json`: `"strict": true`)
- Provides compile-time type safety for all exported functions and components
- Catches type mismatches, missing properties, and invalid function calls

**Linting:**
- ESLint with Next.js rules (`eslint.config.mjs`)
- Core web vitals enforcement
- TypeScript linting rules
- **Run:** `npm run lint`

**Build Verification:**
- Next.js `next build` validates TypeScript and component structure
- **Run:** `npm run build`

**Current npm scripts:**
```json
{
  "dev": "next dev --webpack",
  "build": "next build",
  "start": "next start",
  "lint": "eslint"
}
```

## Code Testability (Current State)

**Pure Functions:**
Utility functions are testable but not currently tested:
- `src/lib/scoring.ts` — Pure wind scoring and ranking logic:
  - `scoreWindSpeed(avgKts: number, sportMode?: "kite" | "wing"): number`
  - `scoreConsistency(speeds: number[]): number`
  - `scoreGustFactor(speeds: number[], gusts: number[]): number`
  - `dominantDirection(directions: number[]): number`
  - `rankSpots(spots, forecasts, filters?, location?, sportMode?): RankedSpot[]`

**Example scoring function to test:**
```typescript
// src/lib/scoring.ts
function scoreWindSpeed(avgKts: number, sportMode: "kite" | "wing" = "kite"): number {
  const effectiveKts = sportMode === "wing" ? avgKts + 2 : avgKts;
  if (effectiveKts < 8) return 0;
  if (effectiveKts < 12) return 10 + ((effectiveKts - 8) / 4) * 30;
  if (effectiveKts < 15) return 40 + ((effectiveKts - 12) / 3) * 30;
  if (effectiveKts <= 25) return 80 + ((Math.min(effectiveKts, 22) - 15) / 7) * 20;
  if (effectiveKts <= 30) return 100 - ((effectiveKts - 25) / 5) * 40;
  return Math.max(20, 60 - ((effectiveKts - 30) / 10) * 40);
}
```

**Example utility function to test:**
```typescript
// src/lib/utils.ts
export function haversineDistance(
  lat1: number, lon1: number,
  lat2: number, lon2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
```

**API Routes (testable):**
- `src/app/api/wind/route.ts` — GET handler that fetches and caches wind data
- No logic to test beyond error handling (main logic delegated to `fetchAllWindForecasts`)

**Components (testable with React Testing Library, currently not tested):**
- Presentational components in `src/components/ui/` (Card, Badge, WindIndicator, etc.) — simple prop-based rendering
- Layout components in `src/components/layout/` — mostly composition
- Client components with hooks (HomeClient, ThemeProvider, SportModeProvider) — would need mock providers

**Hooks (testable):**
- `src/hooks/useWindData.ts` — Fetches from `/api/wind`, manages loading/error state
- `src/hooks/useGeolocation.ts` — Browser geolocation with session cache
- Both would require mocking fetch or navigator APIs

## Gaps and Risks

**Untested Core Logic:**
- Wind scoring algorithm (`scoreWindSpeed`, `scoreConsistency`, `scoreGustFactor`, `rankSpots`)
  - Critical for product accuracy
  - Complex mathematical logic prone to bugs in scoring thresholds
  - **Risk:** Incorrect spot rankings could degrade product value
  - **File:** `src/lib/scoring.ts`

**Untested Utilities:**
- Haversine distance calculation (`haversineDistance`)
  - Math-heavy, edge cases at poles/dateline
  - **Risk:** Incorrect proximity scoring
  - **File:** `src/lib/utils.ts`

**Untested API Integration:**
- Open-Meteo API response parsing and caching (`fetchAllWindForecasts`, `parseResponse`)
  - Handles real API responses with specific field names
  - **Risk:** API changes could silently break without tests
  - **File:** `src/lib/wind-api.ts`

**Untested Component State:**
- Theme toggle and persistence (`ThemeProvider`)
  - localStorage interaction
  - **Risk:** Theme preference loss on updates
  - **File:** `src/components/theme-provider.tsx`

**Untested UI Components:**
- Conditional rendering and error states not verified
- Icon rotation and SVG rendering untested
- **File:** `src/components/ui/*`

## Recommended Test Infrastructure

**Phase 1 (Immediate):**
Add Vitest for fast unit testing:
```json
{
  "devDependencies": {
    "vitest": "^2.0.0",
    "@vitest/ui": "^2.0.0"
  }
}
```

**Setup:**
```typescript
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: [],
  },
});
```

**Phase 2 (Next):**
Add React Testing Library for component testing:
```json
{
  "devDependencies": {
    "@testing-library/react": "^16.0.0",
    "@testing-library/jest-dom": "^6.0.0"
  }
}
```

**Phase 3 (Later):**
Add e2e testing with Playwright or Cypress for critical user flows (destination search, booking integration).

## Where to Add Tests

**File structure when tests are added:**
```
src/
├── lib/
│   ├── scoring.ts
│   ├── scoring.test.ts          # Unit tests for wind scoring
│   ├── utils.ts
│   ├── utils.test.ts            # Unit tests for math utilities
│   ├── wind-api.ts
│   └── wind-api.test.ts         # API integration tests (mocked)
├── hooks/
│   ├── useWindData.ts
│   ├── useWindData.test.ts      # Hook tests with mocked fetch
│   └── useGeolocation.test.ts
├── components/
│   ├── ui/
│   │   ├── card.tsx
│   │   └── card.test.tsx        # Component rendering tests
│   └── theme-provider.tsx
└── app/
    └── api/
        └── wind/
            ├── route.ts
            └── route.test.ts    # API route tests
```

## Critical Test Priorities (if testing is added)

**Priority 1 (Must Test):**
- Wind scoring logic (`scoreWindSpeed`, `rankSpots`) — Business-critical accuracy
- Haversine distance — Affects proximity calculations
- API response parsing — Handles external data

**Priority 2 (Should Test):**
- Theme persistence (localStorage read/write)
- Hook state management (useWindData loading/error flows)
- Component rendering with different props

**Priority 3 (Nice to Have):**
- Full component integration tests
- E2E user flows (destination search → spot detail)
- Error recovery in API calls

## Current Risk Assessment

**Code Coverage:** 0% (no tests)

**Mitigation Today:**
- TypeScript strict mode catches type errors
- ESLint enforces best practices
- Manual testing during development (`npm run dev`)
- Code review catches logic errors

**Acceptable Until:** Phase 2 (when user accounts and persistent data introduced)

**Must Test Before:** Phase 3 (booking integration) to ensure transaction integrity

---

*Testing analysis: 2026-04-08*
