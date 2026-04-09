# Architecture Research

**Domain:** Wind-first travel booking — flight price integration into Next.js 16 App Router app
**Researched:** 2026-04-08
**Confidence:** HIGH (based on existing codebase + verified Amadeus SDK docs + Vercel KV docs)

---

## Standard Architecture

### System Overview

```
┌────────────────────────────────────────────────────────────────────┐
│                         Browser (Client)                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │  SpotCard /  │  │  RoiLeader-  │  │    SpotDetail            │  │
│  │  DealCard    │  │  board       │  │    (spot-detail.tsx)      │  │
│  │  + FlightPri │  │  + combined  │  │    + FlightPriceChip      │  │
│  │  ceChip      │  │  score rank  │  │    + deep-link button     │  │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────────┘  │
│         │                 │                      │                  │
│  ┌──────▼─────────────────▼──────────────────────▼───────────────┐  │
│  │              useFlightPrice(origin, dest, depart, return)      │  │
│  │              useWindData() (unchanged)                         │  │
│  │              useOriginAirport()  (new)                         │  │
│  └──────────────────────────┬────────────────────────────────────┘  │
└─────────────────────────────│──────────────────────────────────────┘
                              │ fetch GET /api/flights/price?...
┌─────────────────────────────▼──────────────────────────────────────┐
│                  Next.js API Layer (Server)                          │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  src/app/api/flights/price/route.ts                          │  │
│  │  1. Zod validate query params                                 │  │
│  │  2. In-memory rate limit check (IP-based)                    │  │
│  │  3. Cache lookup (in-memory Map, 10-min TTL)                 │  │
│  │  4. On miss: call Amadeus SDK                                 │  │
│  │  5. Extract cheapest price, store in cache, return           │  │
│  └──────────────────────────┬───────────────────────────────────┘  │
└─────────────────────────────│──────────────────────────────────────┘
                              │ amadeus.shopping.flightOffersSearch.get()
┌─────────────────────────────▼──────────────────────────────────────┐
│                     External APIs                                    │
│  ┌───────────────────────┐    ┌──────────────────────────────────┐  │
│  │  Amadeus Self-Service │    │  Open-Meteo (unchanged)          │  │
│  │  Flight Offers Search │    │  GET /forecast                   │  │
│  │  Sandbox: free        │    │  Free, no key                    │  │
│  │  Prod: 2000 req/month │    │  30-min TTL                      │  │
│  └───────────────────────┘    └──────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| `FlightPriceChip` | Renders cheapest price (or loading/unavailable state) for one route | `src/components/ui/flight-price-chip.tsx` |
| `useFlightPrice` | Fetches `/api/flights/price`, manages loading/error/unavailable states | `src/hooks/useFlightPrice.ts` |
| `useOriginAirport` | Reads/writes home airport to URL param and localStorage | `src/hooks/useOriginAirport.ts` |
| `flight-api.ts` | Amadeus SDK wrapper; in-memory cache; cheapest-price extractor | `src/lib/flight-api.ts` |
| `flight-rate-limiter.ts` | In-memory IP rate limiter for `/api/flights/price` | `src/lib/flight-rate-limiter.ts` |
| `/api/flights/price/route.ts` | Validates params, enforces rate limit, calls `flight-api.ts`, returns JSON | `src/app/api/flights/price/route.ts` |
| `scoring.ts` (modified) | Adds `combinedScore()` without touching existing `rankSpots()` | `src/lib/scoring.ts` |

---

## New Files to Create

```
src/
├── app/
│   └── api/
│       └── flights/
│           └── price/
│               └── route.ts           # GET /api/flights/price
├── components/
│   └── ui/
│       └── flight-price-chip.tsx      # <FlightPriceChip /> atomic component
├── hooks/
│   ├── useFlightPrice.ts              # Data-fetching hook mirroring useWindData
│   └── useOriginAirport.ts            # Home airport state hook
└── lib/
    ├── flight-api.ts                  # Amadeus SDK wrapper + cache
    └── flight-rate-limiter.ts         # In-memory rate limiter
```

## Existing Files to Modify

| File | Change |
|------|--------|
| `src/lib/scoring.ts` | Add `combinedScore()` function; do not change existing `rankSpots()` |
| `src/types/index.ts` | Add `FlightPrice`, `FlightPriceQuery`, `CombinedRankedSpot` interfaces |
| `src/components/spots/spot-card.tsx` | Conditionally render `<FlightPriceChip>` when origin is set |
| `src/components/spots/spot-detail.tsx` | Add flight price section + deep-link-out button |
| `src/app/HomeClient.tsx` | Pass origin airport down; render combined-score toggle |
| `src/app/deals/DealsClient.tsx` | Wire up combined ranking; replace dummy cost estimates |
| `src/components/home/roi-leaderboard.tsx` | Accept optional `flightPrices` map; show price column |
| `src/components/search/search-window.tsx` | Add origin airport field |
| `.env.example` | Add `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET` with Phase 2 marker |
| `src/app/middleware.ts` | Add `/api/flights` to public routes allowlist |

---

## Detailed Design

### 1. New API Route: GET /api/flights/price

**File:** `src/app/api/flights/price/route.ts`

**Request (query params, validated by Zod):**

```
GET /api/flights/price
  ?origin=JFK          # IATA code, 2-3 uppercase letters
  &destination=CUN     # IATA code
  &depart=2026-05-10   # YYYY-MM-DD
  &return=2026-05-17   # YYYY-MM-DD (optional — omit for one-way)
  &adults=1            # integer 1-9, default 1
  &currency=USD        # ISO 4217, default USD
```

**Zod schema (inline in route.ts):**

```typescript
const QuerySchema = z.object({
  origin:      z.string().regex(/^[A-Z]{2,3}$/),
  destination: z.string().regex(/^[A-Z]{2,3}$/),
  depart:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  return:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  adults:      z.coerce.number().int().min(1).max(9).default(1),
  currency:    z.string().length(3).default("USD"),
});
```

**Success response (200):**

```json
{
  "price": {
    "amount": "342.00",
    "currency": "USD",
    "isRoundTrip": true,
    "deepLinkUrl": "https://www.skyscanner.net/transport/flights/jfk/cun/260510/260517/"
  },
  "cachedAt": "2026-04-08T10:30:00Z",
  "source": "amadeus"
}
```

**Unavailable response (200, not an error):**

```json
{
  "price": null,
  "reason": "no_results",
  "cachedAt": "2026-04-08T10:30:00Z"
}
```

**Error responses:**

| Status | Body | When |
|--------|------|------|
| 400 | `{ "error": "invalid_params", "details": [...] }` | Zod validation fails |
| 429 | `{ "error": "rate_limited", "retryAfter": 60 }` | IP over limit |
| 503 | `{ "error": "flight_api_unavailable" }` | Amadeus SDK throws |

All errors follow the existing `{ "error": "..." }` shape used in `api/wind/route.ts`.

**Flow:**

```
Request arrives
  → Zod parse query params → 400 on fail
  → checkRateLimit(ip) → 429 on exceed
  → cacheKey = buildCacheKey(origin, dest, depart, return, adults, currency)
  → cache.get(cacheKey) → return cached if hit and not stale
  → amadeusFetchCheapestPrice(params) → 503 on SDK error
  → cache.set(cacheKey, result, TTL=600_000)  // 10-minute TTL
  → return 200 with result
```

---

### 2. Server-Side Cache Layer

**File:** `src/lib/flight-api.ts`

**Cache strategy:** In-memory Map in module scope, matching the existing `wind-api.ts` pattern. This is intentional for Phase 2 — same tradeoff as wind cache, acceptable because:
- Flight prices do not need to be fresh to the second for an informational display
- No paid external cache service needed for Phase 2 validation
- In-memory is consistent within a single Vercel function instance; multiple instances each cache independently (same pattern the wind cache already uses)

**Cache key strategy:**

```typescript
function buildCacheKey(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): string {
  return [origin, destination, depart, returnDate ?? "OW", adults, currency]
    .join("|")
    .toUpperCase();
}
// Example: "JFK|CUN|2026-05-10|2026-05-17|1|USD"
```

**TTL:** 10 minutes (600,000ms). Rationale: flight prices change faster than wind forecasts (hours not days) but a 10-minute cache gives meaningful protection against repeated re-renders and page refreshes. Users seeing a price that is 10 minutes old is acceptable for informational display; we are not booking.

**Interface:**

```typescript
interface CachedFlightPrice {
  result: FlightPrice | null;    // null means "checked, no results"
  reason?: string;               // "no_results" | "api_error" stored so we don't retry immediately
  fetchedAt: number;             // Date.now()
}

const FLIGHT_CACHE = new Map<string, CachedFlightPrice>();
const FLIGHT_CACHE_TTL = 600_000; // 10 minutes
```

**Amadeus extraction — cheapest price only:**

The Amadeus `flightOffersSearch.get()` returns up to 250 offers sorted by price ascending. We take `data[0].price.grandTotal` and `data[0].price.currency`. We do not store or expose the full offer graph — only the cheapest scalar price and a pre-built Skyscanner deep-link URL.

**Skyscanner deep-link format (no API key needed):**

```
https://www.skyscanner.net/transport/flights/{origin_lower}/{dest_lower}/{depart_yymmdd}/{return_yymmdd}/
```

Example: `https://www.skyscanner.net/transport/flights/jfk/cun/260510/260517/`

This is a reliable, parameter-driven URL that takes users directly to the Skyscanner results page. No affiliate account needed for Phase 2.

---

### 3. Rate Limiting

**File:** `src/lib/flight-rate-limiter.ts`

**Why in-memory (not Vercel KV/Upstash):** Vercel KV requires an external service provisioned before coding begins. For Phase 2 validation — where real traffic is low and we are using the Amadeus sandbox — in-memory rate limiting per function instance is sufficient. The primary goal is to protect against accidental loops or a single bad actor hammering the endpoint, not industrial-scale DDoS. Migrate to Upstash if/when production traffic warrants it.

**Implementation pattern (matching existing project convention — Module-scope Map):**

```typescript
const RATE_LIMIT_MAP = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT_MAX   = 20;    // requests per window
const RATE_LIMIT_WINDOW = 60_000; // 1 minute

export function checkRateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const entry = RATE_LIMIT_MAP.get(ip);

  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW) {
    RATE_LIMIT_MAP.set(ip, { count: 1, windowStart: now });
    return { allowed: true };
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfter = Math.ceil((RATE_LIMIT_WINDOW - (now - entry.windowStart)) / 1000);
    return { allowed: false, retryAfter };
  }

  entry.count++;
  return { allowed: true };
}
```

**Limit:** 20 requests/minute per IP. The Amadeus sandbox allows 10 req/s; our cache means most requests never reach Amadeus. 20 req/min is liberal enough not to block legitimate usage (25 spots × 1 search = 25 requests in a burst) while blocking hammering.

**IP extraction in route.ts:**

```typescript
const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim()
        ?? request.headers.get("x-real-ip")
        ?? "unknown";
```

---

### 4. Client Hook: useFlightPrice

**File:** `src/hooks/useFlightPrice.ts`

Pattern mirrors `useWindData.ts` exactly: `"use client"`, `useEffect` + `useState`, cancellation flag to prevent state updates on unmount.

**Signature:**

```typescript
interface UseFlightPriceOptions {
  origin: string | null;
  destination: string;         // spot's nearest_airport IATA code
  depart: string | null;       // YYYY-MM-DD
  returnDate: string | null;   // YYYY-MM-DD or null for one-way
  enabled?: boolean;           // default true; set false to defer fetch
}

interface UseFlightPriceResult {
  price: FlightPrice | null;
  loading: boolean;
  error: string | null;
  unavailable: boolean;        // true when API returned null result (not an error)
}

export function useFlightPrice(opts: UseFlightPriceOptions): UseFlightPriceResult
```

**Fetch trigger:** `useEffect` runs when `origin`, `destination`, `depart`, or `returnDate` change. Skips fetch if `origin` is null (no home airport set yet).

**SWR note:** The existing codebase does not use SWR — it uses `useEffect` + `useState` directly (see `useWindData.ts`). This hook follows the same pattern for consistency. SWR can be evaluated in a later phase if deduplication becomes a concern.

**Loading/error/unavailable states drive `<FlightPriceChip>` rendering:**

| State | Chip renders |
|-------|--------------|
| `loading: true` | Skeleton pulse (same class as `loading-skeleton.tsx`) |
| `error !== null` | Nothing rendered (chip is absent, not an error message) |
| `unavailable: true` | "Price unavailable" in muted text |
| `price !== null` | "from $342" with deep-link anchor |
| `origin === null` | Nothing rendered (no airport set) |

---

### 5. Origin Airport State: useOriginAirport

**File:** `src/hooks/useOriginAirport.ts`

**Decision: URL param as primary, localStorage as persistence layer.**

Rationale:
- URL param makes trips shareable ("send this deal link to my kite buddy, prices shown for their airport too")
- localStorage persists the airport across sessions without requiring auth
- Reading priority: URL param wins over localStorage (explicit always beats default)
- Writing: any change writes to both URL param and localStorage simultaneously

```typescript
export function useOriginAirport(): {
  origin: string | null;
  setOrigin: (iata: string) => void;
  clearOrigin: () => void;
}
```

**URL param name:** `origin` — already present in SearchFilters pattern; matches the Amadeus parameter name.

**localStorage key:** `kite_origin_airport` — namespaced to avoid collision.

**Hydration safety:** Same `mounted` pattern used by `sport-mode-provider.tsx` — return `null` until `useEffect` has run, to avoid SSR/client mismatch.

---

### 6. FlightPriceChip Component

**File:** `src/components/ui/flight-price-chip.tsx`

Single atomic component consumed by every card and detail page. This is the only place price rendering logic lives — no inline price formatting anywhere else.

```typescript
interface FlightPriceChipProps {
  price: FlightPrice | null;
  loading: boolean;
  unavailable: boolean;
  deepLinkUrl?: string;
  size?: "sm" | "md";       // sm for cards, md for spot detail
  className?: string;
}

export function FlightPriceChip({
  price, loading, unavailable, deepLinkUrl, size = "sm", className = ""
}: FlightPriceChipProps)
```

**Rendering rules (in order):**
1. `loading` → skeleton div with `animate-pulse` (no text)
2. `unavailable || price === null` and not loading → `<span>` with muted "—" (no price shown, card still usable)
3. `price !== null` → if `deepLinkUrl`, render as `<a target="_blank" rel="noopener noreferrer">`, else `<span>`

**Styling:** Uses existing `badge.tsx` visual language — small pill with `bg-surface-container text-on-surface` base, `text-primary` for the price number. No new Tailwind tokens needed.

---

### 7. Scoring Extension: combinedScore

**File:** `src/lib/scoring.ts` (addition only)

**Principle:** Do not modify `rankSpots()` or any existing scoring function. Add a pure function and a new derived type.

```typescript
/**
 * Combines wind score (0-100) with an affordability score derived from
 * flight price. Returns a value in [0, 100].
 *
 * priceUsd: cheapest round-trip price in USD; null means unknown.
 * windScore: existing score from scoreWind().
 * windWeight: 0-1, default 0.6 (60% wind, 40% price).
 *
 * When price is unknown, falls back to windScore only (weight=1.0 for wind).
 */
export function combinedScore(
  windScore: number,
  priceUsd: number | null,
  windWeight: number = 0.6
): number
```

**Price → affordability score mapping:**

```
priceUsd < 200   → affordability = 100
priceUsd 200-400 → affordability = linear 100→75
priceUsd 400-800 → affordability = linear 75→40
priceUsd > 800   → affordability = 20
```

These brackets are intentionally conservative and easy to adjust. Document them in a comment, not as magic numbers. The 60/40 wind/price weight keeps the "wind first" product promise while surfacing value.

**New type (add to `src/types/index.ts`):**

```typescript
export interface FlightPrice {
  amount: string;        // e.g. "342.00"
  currency: string;      // ISO 4217
  isRoundTrip: boolean;
  deepLinkUrl: string;   // Skyscanner URL
}

export interface FlightPriceQuery {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
}

export interface CombinedRankedSpot extends RankedSpot {
  flightPrice: FlightPrice | null;
  flightPriceLoading: boolean;
  combinedScore: number;         // from combinedScore()
}
```

---

### 8. Component Integration — Where FlightPriceChip Goes

**`src/components/spots/spot-card.tsx`** (modify)
- Accept optional `flightPrice: FlightPrice | null`, `flightPriceLoading: boolean` props
- Render `<FlightPriceChip>` below the wind score pill when `origin` is set
- When `origin` is not set, chip is absent — card looks identical to Phase 1

**`src/components/home/roi-leaderboard.tsx`** (modify)
- Accept optional `flightPrices: Map<string, FlightPrice | null>` prop
- Render a "Price" column that shows `<FlightPriceChip size="sm">` per row
- Column only visible when `origin` is set (progressive disclosure)

**`src/components/spots/spot-detail.tsx`** (modify)
- Add a "Flights from [origin]" section below the wind metrics block
- Render `<FlightPriceChip size="md">` with a "Book on Skyscanner" CTA button
- The CTA links out with `target="_blank"` — never attempts in-app booking

**`src/app/deals/DealsClient.tsx`** (modify)
- Replace the dummy `estimatedCost` calculation with real `flightPrice` data
- Add "Combined Score" sort option alongside existing "Wind Score" and "Trip Score"
- The "Combined Score" uses `combinedScore(windScore, priceUsd)` — only appears when origin is set

**`src/components/search/search-window.tsx`** (modify)
- Add an "Origin airport" field (IATA text input with autocomplete from the existing `AIRPORTS` lookup table in `utils.ts`)
- Encode `origin` into the URL params on submit (already in SearchFilters shape)
- Pre-fill from `useOriginAirport()` hook

---

## Data Flow

### Full Flight Price Request Flow

```
User sets origin airport (e.g. "JFK") in SearchWindow
  → useOriginAirport.setOrigin("JFK")
  → writes to URL param ?origin=JFK AND localStorage kite_origin_airport

Deals page renders with origin="JFK"
  → DealsClient renders SpotCards for each ranked spot
  → Each SpotCard calls useFlightPrice({origin:"JFK", destination: spot.nearestAirport, ...})
  → useFlightPrice fires: GET /api/flights/price?origin=JFK&destination=CUN&depart=...

/api/flights/price route.ts:
  → Zod validates params
  → checkRateLimit(ip) → pass
  → buildCacheKey("JFK","CUN","2026-05-10","2026-05-17",1,"USD")
  → FLIGHT_CACHE.get(cacheKey) → miss (first request)
  → amadeusFetchCheapestPrice({...}) via amadeus Node SDK
    → amadeus.shopping.flightOffersSearch.get({...})
    → response.data[0].price.grandTotal = "342.00"
  → FLIGHT_CACHE.set(cacheKey, { result: {amount:"342.00",...}, fetchedAt: now })
  → return 200 { price: { amount:"342.00", currency:"USD", deepLinkUrl:"..." } }

useFlightPrice receives response
  → setPrice(data.price), setLoading(false)

SpotCard re-renders
  → <FlightPriceChip price={price} loading={false} />
  → renders "from $342" pill with Skyscanner deep-link
```

### Graceful Degradation Flow

```
Amadeus SDK throws (API down, quota exhausted, network error):
  → flight-api.ts catches error
  → Stores { result: null, reason: "api_error", fetchedAt: now } in FLIGHT_CACHE
    (cached for 10 min — prevents retry storms during an outage)
  → Throws a typed ApiUnavailableError up to route.ts
  → route.ts returns 503 { error: "flight_api_unavailable" }

useFlightPrice receives 503:
  → setError("flight_api_unavailable"), setLoading(false)
  → Does NOT set unavailable=true (that's for "no results")

SpotCard re-renders:
  → <FlightPriceChip price={null} loading={false} unavailable={false} />
  → Renders nothing (chip is absent)
  → Wind data, scoring, spot navigation all work normally
  → User sees a full leaderboard ranked by wind only — core value intact
```

**Key principle:** `FlightPriceChip` renders nothing (not an error message) when `error !== null`. This means flight API failure is invisible to the user. The wind-only experience is the fallback, not a degraded mode.

---

## Graceful Degradation Strategy

Three distinct failure modes, each with a specific response:

| Failure | API Response | Client behavior | User sees |
|---------|-------------|-----------------|-----------|
| Amadeus SDK throws (outage) | 503 `flight_api_unavailable` | `error` set, chip absent | Wind-only ranking, no price column |
| Amadeus returns no offers | 200 `price: null, reason: no_results` | `unavailable` set, chip shows "—" | Wind ranking intact, price shows dash |
| Rate limit hit | 429 with retryAfter | `error` set, chip absent | Same as outage above |
| Origin airport not set | (no fetch) | hook returns loading=false, price=null | No price chips anywhere; CTA to add airport |
| Zod validation fails | 400 `invalid_params` | `error` set | Same as outage |

The `/deals` page combined-score sort is only shown when origin is set. If origin is absent or flight data is unavailable, the page falls back to wind-only ranking with no UI gaps or empty states.

---

## Build Order

Dependencies drive order. Each step leaves the app in a deployable state.

**Step 1: Types foundation**
File: `src/types/index.ts` — add `FlightPrice`, `FlightPriceQuery`, `CombinedRankedSpot`
No runtime change. Required by all subsequent steps.

**Step 2: Scoring extension**
File: `src/lib/scoring.ts` — add `combinedScore()` function
Pure function, no side effects. Wind-only path untouched. Add unit tests here.

**Step 3: Amadeus wrapper + cache**
File: `src/lib/flight-api.ts`
Install `amadeus` npm package. Wire `AMADEUS_CLIENT_ID` and `AMADEUS_CLIENT_SECRET` env vars.
Can be tested in isolation with `amadeus.sandbox` mode — no UI needed yet.

**Step 4: Rate limiter**
File: `src/lib/flight-rate-limiter.ts`
Pure utility, no dependencies. Unit-testable.

**Step 5: API route**
File: `src/app/api/flights/price/route.ts`
Wires steps 2-4. At this point `GET /api/flights/price?origin=JFK&destination=CUN&depart=2026-05-10` is callable and testable via curl/Postman.
Deploy check: existing app still works, new endpoint returns prices or 503 gracefully.

**Step 6: useOriginAirport hook**
File: `src/hooks/useOriginAirport.ts`
No visual change yet. Provides state management for origin airport.

**Step 7: useFlightPrice hook**
File: `src/hooks/useFlightPrice.ts`
Depends on Step 5 (route) and Step 6 (origin state). Can be tested with a simple dev page.

**Step 8: FlightPriceChip component**
File: `src/components/ui/flight-price-chip.tsx`
Atomic, self-contained. Depends only on types from Step 1.
Visual review: render in isolation with mock price data.

**Step 9: Origin airport input in SearchWindow**
File: `src/components/search/search-window.tsx` (modify)
Adds the "home airport" field. Wires `useOriginAirport` for persistence.
Deploy check: search form works, origin persists to URL + localStorage.

**Step 10: SpotCard integration**
File: `src/components/spots/spot-card.tsx` (modify)
Add optional flight price props; render `<FlightPriceChip>`.
Deploy check: cards with no origin look identical to Phase 1.

**Step 11: ROI leaderboard + DealsClient**
Files: `src/components/home/roi-leaderboard.tsx`, `src/app/deals/DealsClient.tsx` (modify)
Wire combined score; add price column; replace dummy cost estimates.
Deploy check: leaderboard shows prices when origin is set; falls back to wind-only when not.

**Step 12: SpotDetail integration**
File: `src/components/spots/spot-detail.tsx` (modify)
Add flights section with `<FlightPriceChip size="md">` and Skyscanner CTA.
Deploy check: spot detail still loads, flight section appears/absent based on origin.

---

## Anti-Patterns to Avoid

### Anti-Pattern 1: Fetch flight prices server-side at page render

**What it looks like:** Calling Amadeus inside `src/app/deals/page.tsx` (server component) and passing prices as props.

**Why wrong:** The deals page shows 25+ spots. Fetching 25 flight prices server-side before the page renders means a 5-10 second TTFB. Amadeus SDK calls take 300-800ms each; even with batching this destroys mobile performance. The existing wind data already takes 2-3 seconds via in-memory cache.

**Do this instead:** Client-side fetch via `useFlightPrice` hook. Each card fetches its own price independently and updates as data arrives. The page renders immediately with wind data; prices fill in progressively.

### Anti-Pattern 2: One hook fetching all 25 prices at once

**What it looks like:** A `useAllFlightPrices(spots, origin, dates)` hook that fires 25 parallel requests.

**Why wrong:** 25 simultaneous requests to `/api/flights/price` in a burst will hit the in-memory rate limiter (20 req/min per IP) for the user's own requests.

**Do this instead:** Each `SpotCard` owns its `useFlightPrice` call. React's concurrent rendering naturally staggers them. Add a small `delay` prop to `useFlightPrice` in ROI leaderboard context (e.g., index * 100ms) to spread the burst without blocking the UI.

### Anti-Pattern 3: Exposing Amadeus credentials client-side

**What it looks like:** `NEXT_PUBLIC_AMADEUS_CLIENT_ID` in `.env.local`.

**Why wrong:** Anyone can view the page source and steal the API key, using your quota (2000 free requests/month in production) for their own requests.

**Do this instead:** `AMADEUS_CLIENT_ID` (no `NEXT_PUBLIC_` prefix) — server-only. The API key never leaves `src/app/api/flights/price/route.ts`.

### Anti-Pattern 4: Breaking the wind-only path when no origin is set

**What it looks like:** Showing an empty state or "Add origin to see results" wall when the user hasn't set a home airport.

**Why wrong:** The Phase 1 wind-first experience is the fallback, not a prompt. New users who don't know about the flight feature should see a fully functional wind ranking.

**Do this instead:** Origin airport is entirely additive. When `origin === null`, every component renders exactly as it did in Phase 1. Flight chips are absent, not empty. Combined score sort option is absent from the UI.

### Anti-Pattern 5: Storing the full Amadeus offer object in cache

**What it looks like:** Caching `response.data[0]` (the full offer, ~2KB of nested JSON per offer, 250 offers).

**Why wrong:** The in-memory cache would grow to tens of MB with many destination/date combinations. Serverless functions have limited memory.

**Do this instead:** Extract and cache only `{ amount, currency, deepLinkUrl }` — the three fields `FlightPriceChip` needs.

---

## Integration Points

### Amadeus Self-Service API

| Attribute | Value |
|-----------|-------|
| SDK package | `amadeus` (npm, currently v9.x) |
| Endpoint used | `amadeus.shopping.flightOffersSearch.get()` |
| Auth | OAuth2 client credentials — SDK handles token refresh automatically |
| Sandbox base URL | `https://test.api.amadeus.com` (SDK default in test mode) |
| Production base URL | `https://api.amadeus.com` |
| Sandbox free quota | ~10,000 requests/month (varies by API) |
| Production free quota | 2,000 requests/month for Flight Offers Search |
| Rate limit | 10 req/s per user (sandbox), 40 req/s (production) |
| Error on quota exceeded | HTTP 429 |
| Response time | 300-800ms typical |

**SDK initialization pattern:**

```typescript
// src/lib/flight-api.ts (server-only, never imported client-side)
import Amadeus from "amadeus";

const amadeus = new Amadeus({
  clientId:     process.env.AMADEUS_CLIENT_ID!,
  clientSecret: process.env.AMADEUS_CLIENT_SECRET!,
});
```

**Environment toggle:** Set `amadeus` client to use sandbox vs production via `hostname: "test.api.amadeus.com"` (sandbox) or default (production). In `.env.local`, add `AMADEUS_HOSTNAME=test.api.amadeus.com` for development, leave unset for production.

### Skyscanner Deep-Link (No API)

No Skyscanner API key needed. Deep-link format is public:

```
https://www.skyscanner.net/transport/flights/{origin}/{dest}/{depart_yymmdd}/{return_yymmdd}/
```

Date format: `YYMMDD` (not `YYYY-MM-DD`). Conversion: `new Date(date).toISOString().slice(2,10).replace(/-/g,"")`.

---

## Scaling Considerations

| Scale | Architecture Adjustment |
|-------|------------------------|
| Phase 2 validation (< 500 users/day) | In-memory cache + in-memory rate limiter is sufficient |
| Growing traction (500-5000 users/day) | Migrate `FLIGHT_CACHE` to Upstash Redis via `@upstash/redis` — swap the Map for `redis.get/set` calls, no other code change needed if flight-api.ts is well-abstracted |
| High traffic (5000+ users/day) | Rate limiter also moves to Upstash `@upstash/ratelimit`; add Vercel Edge middleware for rate limiting before serverless function invocation |

The abstraction in `flight-api.ts` isolates cache mechanics from business logic. Migrating from Map to Redis requires only changing the cache implementation in one file.

---

## Sources

- Amadeus Self-Service developer guide: https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/resources/flights/
- Amadeus API rate limits: https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/api-rate-limits/
- Amadeus Node SDK (GitHub): https://github.com/amadeus4dev/amadeus-node
- Upstash rate limiting with Next.js: https://upstash.com/blog/nextjs-ratelimiting
- Vercel KV / Upstash relationship: https://upstash.com/examples/ratelimitingwithvercelkv
- Next.js in-memory rate limiter pattern: https://www.freecodecamp.org/news/how-to-build-an-in-memory-rate-limiter-in-nextjs/
- Existing codebase architecture: `.planning/codebase/ARCHITECTURE.md`
- Existing concerns: `.planning/codebase/CONCERNS.md`

---

*Architecture research for: Kite App — Phase 2 flight price integration*
*Researched: 2026-04-08*
