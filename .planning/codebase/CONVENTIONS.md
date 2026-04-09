# Coding Conventions

**Analysis Date:** 2026-04-08

## Naming Patterns

**Files:**
- Kebab-case for component files: `loading-skeleton.tsx`, `wind-indicator.tsx`, `sport-toggle.tsx`
- Kebab-case for utility files: `spots-db.ts`, `spots-data.ts`, `wind-api.ts`, `locations-data-helpers.ts`
- PascalCase only for exported React components and types
- Directories use kebab-case: `src/components/ui/`, `src/components/home/`, `src/components/search/`

**Functions:**
- camelCase for all function exports: `fetchAllWindForecasts()`, `rankSpots()`, `scoreWind()`, `useWindData()`
- Private functions (not exported) also use camelCase: `parseResponse()`, `fetchSpotForecast()`, `fetchBatch()`, `dominantDirection()`
- React component functions are PascalCase: `Card`, `Badge`, `WindIndicator`, `HomeClient`, `ThemeProvider`
- Hooks are PascalCase starting with `use`: `useWindData()`, `useGeolocation()`, `useSportMode()`, `useTheme()`

**Variables:**
- camelCase for all variables and constants: `windSpeedKts`, `windDirectionDeg`, `gustSpeedKts`, `temperatureC`
- UPPERCASE for immutable constants: `CARDINALS`, `CACHE`, `CACHE_TTL`, `SIZES`, `VARIANT_STYLES`, `PUBLIC_ROUTES`, `AIRPORTS`
- Interface type parameters follow camelCase: `directionDeg`, `speedKts`, `className`, `onClick`

**Types:**
- PascalCase for interfaces: `CardProps`, `WindIndicatorProps`, `BadgeProps`, `HomeClientProps`, `SportModeContextProps`
- Type aliases use PascalCase: `BadgeVariant`, `Theme`, `SportMode`, `DestinationType`, `DateMode`, `Region`, `ActivityType`, `SeasonLabel`
- Union type values are lowercase: `"light" | "dark"`, `"kite" | "wing"`, `"flat" | "wave" | "chop"`, `"beginner" | "intermediate" | "advanced"`

## Code Style

**Formatting:**
- No `.prettierrc` file — uses Next.js defaults (2-space indentation, no semicolons in some contexts but mixed usage in actual code)
- Actual code uses semicolons consistently: `const CACHE = new Map<string, ...>();`
- Template literals for multi-line strings and dynamic values
- Inline styles and className concatenation with template literals

**Linting:**
- ESLint with Next.js config: `eslint.config.mjs`
- Next.js core web vitals rules enabled via `eslint-config-next/core-web-vitals`
- TypeScript type checking enabled via `eslint-config-next/typescript`
- No custom ESLint rules beyond Next.js defaults

## Import Organization

**Order:**
1. React/Next.js framework imports (react, next)
2. Internal `@/` alias imports for types, lib, components, hooks
3. Conditional imports (e.g., next/server for API routes)

**Example from `src/app/api/wind/route.ts`:**
```typescript
import { NextResponse } from "next/server";
import { getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";
```

**Example from `src/app/HomeClient.tsx`:**
```typescript
import { useMemo } from "react";
import { KiteSpot } from "@/types";
import { rankSpots } from "@/lib/scoring";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { TopNav } from "@/components/layout/top-nav";
```

**Path Aliases:**
- `@/*` maps to `./src/*` (defined in `tsconfig.json`)
- All internal imports use `@/` alias (never relative `../../../`)

## Error Handling

**Pattern: Try-Catch with Error Type Guard**

In async functions, catch errors and check `instanceof Error`:
```typescript
// From src/lib/wind-api.ts, fetchBatch():
try {
  const forecast = await fetchSpotForecast(spot);
  results.set(spot.id, forecast);
} catch (err) {
  console.error(`Failed to fetch forecast for ${spot.name}:`, err instanceof Error ? err.message : "Unknown error");
  results.set(spot.id, []);
}
```

**Pattern: Fallback to Empty Data**

When fetching fails, store empty array or empty Map rather than throwing:
```typescript
// From src/lib/wind-api.ts, fetchBatch():
results.set(spot.id, []);  // Empty array on error
```

**Pattern: API Route Error Response**

API routes return structured error responses with HTTP status:
```typescript
// From src/app/api/wind/route.ts:
catch (error) {
  console.error("Wind API error:", error instanceof Error ? error.message : "Unknown error");
  return NextResponse.json(
    { error: "Failed to fetch wind data" },
    { status: 500 }
  );
}
```

**Pattern: UI-Level Error Display**

Client components conditionally render error messages:
```typescript
// From src/app/HomeClient.tsx:
{error && (
  <div className="px-6 md:px-12 mb-8">
    <div className="rounded-xl bg-error-container/20 border border-error/30 p-4 text-sm text-error">
      Failed to load wind data. Please try refreshing the page.
    </div>
  </div>
)}
```

## Logging

**Framework:** Console only (no structured logging library)

**Patterns:**
- Use `console.error()` for errors with context: `console.error("Failed to fetch forecast for ${spot.name}:", err instanceof Error ? err.message : "Unknown error")`
- Use `console.error()` in API routes for server-side debugging
- No info/debug/warn logging in current codebase — only errors

## Comments

**When to Comment:**
- Comments are minimal and used only for important context
- No JSDoc/TSDoc currently in use
- Inline comments explain *why*, not *what*

**Example from `src/lib/wind-api.ts`:**
```typescript
// Small delay between batches to be respectful
if (i + batchSize < spots.length) {
  await new Promise((resolve) => setTimeout(resolve, 200));
}
```

**Example from `src/middleware.ts`:**
```typescript
// Default-deny: only these routes are publicly accessible.
// Everything else will require auth once Phase 2 is live.
const PUBLIC_ROUTES = [
  "/",
  "/spots",
  ...
];
```

**Example from `src/components/providers/sport-mode-provider.tsx`:**
```typescript
// Prevent hydration mismatch by optionally fading in or just rendering children
// Always wrap with Provider so hooks don't error during SSR
```

## Function Design

**Size:** Functions are focused, typically 10-50 lines
- `scoreWindSpeed()`: 10 lines (pure scoring logic)
- `fetchSpotForecast()`: 12 lines (single API call)
- `parseResponse()`: 9 lines (data transformation)
- Larger functions like `rankSpots()` and `scoreWind()` are ~100 lines (complex business logic, acceptable)

**Parameters:**
- Typed with explicit types: `spot: KiteSpot`, `hourly: HourlyWind[]`, `sportMode: "kite" | "wing" = "kite"`
- Default parameters used where appropriate: `size = "md"`, `sportMode = "kite"`, `className = ""`
- Destructuring in props (React components): `{ children, className = "", onClick, hover = true }`

**Return Values:**
- Explicit return type annotations on all exported functions:
  ```typescript
  export async function fetchAllWindForecasts(
    spots: KiteSpot[]
  ): Promise<Map<string, HourlyWind[]>>
  ```
- Objects returned with clear structure: `{ score: number; avgSpeedKts: number; peakSpeedKts: number; dominantDirection: number }`

## React Patterns

**Client vs Server Components:**
- Server components by default (no `"use client"` directive)
- Client components explicitly marked: `"use client"` at top of file
- Client components used for: interactive state, hooks (useState, useContext), event handlers
- Server components used for: data fetching, layout, passing data to client components

**Examples:**
- `src/app/page.tsx` — Server component that fetches spots and passes to client
- `src/app/HomeClient.tsx` — Client component with hooks and state management
- `src/components/ui/card.tsx` — Client component (has onClick handler)
- `src/components/theme-provider.tsx` — Client component (uses createContext and useState)

**Props Interface Pattern:**
Every component has an interface extending children/props:
```typescript
interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  hover?: boolean;
}

export function Card({ children, className = "", onClick, hover = true }: CardProps) {
  return (...)
}
```

**Context Provider Pattern:**
Contexts use typed values and custom hooks for safe consumption:
```typescript
const ThemeContext = createContext<{
  theme: Theme;
  toggle: () => void;
}>({ theme: "dark", toggle: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}
```

Context consumers throw if used outside provider:
```typescript
export function useSportMode() {
  const context = useContext(SportModeContext);
  if (context === undefined) {
    throw new Error("useSportMode must be used within a SportModeProvider");
  }
  return context;
}
```

## State Management

**Client-Side State:**
- `useState` for simple local state (theme, sport mode, loading flags)
- `useContext` + Provider for app-level state (theme, sport mode)
- `useMemo` for derived state based on props/state: `rankSpots(spots, forecasts, null, location, sportMode)`
- Cancellation flags in async effects to prevent state updates on unmounted components:
  ```typescript
  let cancelled = false;
  useEffect(() => {
    async function fetchData() { ... }
    return () => { cancelled = true; };
  }, []);
  ```

**Hydration Safety:**
Context providers use `mounted` state to prevent hydration mismatches:
```typescript
const [mounted, setMounted] = useState(false);
useEffect(() => {
  const stored = localStorage.getItem("theme");
  setMounted(true);
}, []);

if (!mounted) return null;  // or display loading state
```

## Styling

**Framework:** Tailwind CSS 4 with CSS custom properties for themes

**Theme Variables:**
- Defined in `src/app/globals.css` under `@theme` block
- Two themes: dark (default) and light (with `html.light` selector)
- Color system based on Material Design 3:
  - Surface colors: `surface`, `surface-bright`, `surface-container`, `surface-container-low`, etc.
  - Semantic colors: `primary`, `secondary`, `tertiary`, `error`
  - Text colors: `on-surface`, `on-surface-variant`, `on-primary`, etc.

**Examples from actual usage:**
```typescript
// From src/components/ui/card.tsx:
className={`rounded-xl border border-tertiary/30 bg-surface-bright shadow-sm ${
  hover ? "card-hover" : ""
} ${onClick ? "cursor-pointer" : ""} ${className}`}

// From src/components/ui/badge.tsx:
const VARIANT_STYLES: Record<BadgeVariant, string> = {
  beginner: "bg-emerald-100 text-emerald-700",
  intermediate: "bg-sky-100 text-sky-700",
  advanced: "bg-red-100 text-red-700",
  flat: "bg-teal-100 text-teal-700",
  wave: "bg-blue-100 text-blue-700",
  chop: "bg-amber-100 text-amber-700",
  default: "bg-surface-container text-on-surface",
};

// From src/app/HomeClient.tsx:
className="px-6 md:px-12 mb-8"  // Mobile-first with responsive prefixes
```

**Custom Utilities (defined in globals.css):**
- `.glass-card`, `.glass-panel` — glassmorphism with backdrop blur
- `.text-glow` — text shadow for emphasis
- `.no-scrollbar` — hide scrollbar while keeping scroll
- `.riding-time-gradient` — linear gradient for wind quality visualization
- `.card-hover` — hover state (referenced but not shown in globals.css excerpt)

**Theme Toggle:**
- Stored in localStorage: `localStorage.getItem("theme")`
- Applied to `document.documentElement`: `root.classList.add(theme)`
- CSS respects theme: `html.light { --color-primary: #0071e3; }`

## Type System

**TypeScript Config (`tsconfig.json`):**
- `strict: true` — Full strict mode enabled
- `noEmit: true` — Type checking only, no JS output (Next.js handles compilation)
- `jsx: "react-jsx"` — React 17+ syntax

**Interface vs Type:**
- Interfaces preferred for object shapes and component props: `interface CardProps { ... }`
- Type aliases used for unions and literal types: `type BadgeVariant = "beginner" | "intermediate" | "advanced" | ...`
- No mixing — consistent choice per domain

**Explicit Type Annotations:**
- Function return types always specified: `Promise<Map<string, HourlyWind[]>>`, `number`, `DayForecast[]`
- Map/Object values explicitly typed: `Map<string, HourlyWind[]>`, `Record<BadgeVariant, string>`
- Optional properties marked with `?`: `className?: string`, `size?: "sm" | "md" | "lg"`

## Module Exports

**Barrel Files:**
- Not currently used (`src/components/ui/` exports individual files)
- Could be added for easier imports if component count grows

**Export Patterns:**
- Named exports for utilities and functions: `export function scoreWind(...)`
- Named exports for components: `export function Card({ ... })`
- Default exports only for page components in App Router: `export default async function HomePage()`
- Single export per utility file (focused responsibility)

---

*Convention analysis: 2026-04-08*
