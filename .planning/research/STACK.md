# Stack Research — Flight Price Integration

**Domain:** Flight price lookup (informational, no booking) in a Next.js 16 travel meta-search app
**Researched:** 2026-04-08
**Confidence:** MEDIUM — free-tier quotas verified via official Amadeus docs; Duffel pricing verified via official pricing page; Upstash pricing verified; Skyscanner access model verified via partner portal. Overage per-call costs for Amadeus not publicly listed (contact sales for exact figures).

---

## Context (do not duplicate from existing STACK.md)

The existing stack (Next.js 16.1.6, React 19.2.3, TypeScript 5.x strict, Tailwind 4, Zod 4.3.6 installed but unused, Vercel Hobby) is fixed. This file covers only the **new additions** required for Phase 2 flight-price integration. Wind data (Open-Meteo) and base framework are already documented in `.planning/codebase/STACK.md`.

---

## Recommended Stack

### Flight Data Provider

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Amadeus Self-Service (`amadeus` npm) | 11.0.0 | Round-trip price lookup per destination | **Phase 2:** 2,000 free requests/month in both sandbox and production. No commercial contract needed. Flight Offers Search returns IATA-to-IATA prices in one call. Direct upgrade path to Phase 3 booking (same SDK, add `flightOffers.pricing.post` + `flightCreateOrders`). Aligns with existing PROJECT.md decision to use Amadeus sandbox for Phase 2. |

**Free-tier detail (HIGH confidence — verified via official docs):**
- Test environment: 2,000 free requests/month for Flight Offers Search; 3,000/month for Flight Offers Price
- Production environment: same monthly free quota carries over; pay-as-you-go for overages
- Rate limit: 10 TPS in test, 40 TPS in production — well within Kite App's needs
- Sandbox uses real inventory copy; responses are realistic for display purposes

**Phase 3 upgrade path:** Add `AMADEUS_API_KEY` + `AMADEUS_API_SECRET` (same env vars), use `flightOffers.pricing.post()` to confirm live price, then `flightCreateOrders.post()` for booking. No provider switch needed.

**Installation:**
```bash
npm install amadeus
```

**Core usage pattern for Phase 2:**
```typescript
// server-side only, never import in client components
import Amadeus from 'amadeus';
const amadeus = new Amadeus({
  clientId: process.env.AMADEUS_API_KEY!,
  clientSecret: process.env.AMADEUS_API_SECRET!,
});
const { data } = await amadeus.shopping.flightOffersSearch.get({
  originLocationCode: 'AMS',
  destinationLocationCode: 'AGP',
  departureDate: '2026-07-01',
  returnDate: '2026-07-14',
  adults: 1,
  max: 1,            // cheapest offer only — minimize response payload
  currencyCode: 'EUR',
});
```

---

### Affiliate / Deep-Link for Booking Redirect

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Skyscanner Partners deep-link (URL template, no SDK) | N/A | Outbound booking deep-link | Generates a pre-filled search URL that opens Skyscanner with origin, destination, and dates populated. Zero API quota consumed. Commission tracking via Impact affiliate network. No price data from Skyscanner — use Amadeus for prices, Skyscanner for the "Book" CTA. |

**Key insight on Skyscanner:** Skyscanner's Flights API requires manual approval and is aimed at high-traffic partners. For Phase 2, the affiliate deep-link URL is sufficient and free:

```
https://www.skyscanner.com/transport/flights/{ORIGIN}/{DEST}/{DEPART_DATE}/{RETURN_DATE}/
```

This pattern requires no API key. Affiliate revenue can be layered on later via Skyscanner's Impact-based partner programme.

**Alternative if Skyscanner partner approval takes too long:** Kiwi.com Tequila API (register at tequila.kiwi.com) provides both price data and affiliate deep-links in a single response. Free to use once registered. The revenue model is commission-based, so no per-call cost for informational queries. Use as a fallback or secondary data source, but keep Amadeus as primary due to broader GDS coverage.

---

### Caching Layer

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Upstash Redis (`@upstash/redis`) | latest (check npm at install) | Persistent cross-instance flight price cache | Flight prices are expensive to fetch (quota-limited) and change slowly (hourly). In-memory cache (current wind pattern) doesn't survive Vercel cold starts or share across function instances. Upstash is HTTP-based — works in serverless with zero connection pooling. Free tier: 500K commands/month (updated March 2025). One provisioned Redis instance serves both caching and rate limiting. |
| `@upstash/ratelimit` | 2.0.8 | Per-IP rate limiting on `/api/flights` | Same Upstash Redis instance; no extra cost. Sliding window algorithm prevents quota exhaustion from scrapers or misconfigured clients. The only connectionless rate-limit library designed for Next.js serverless. |

**Free-tier detail (HIGH confidence — verified via Upstash docs):**
- 500,000 commands/month on free tier (as of March 2025 pricing change)
- 100GB storage free
- First 200GB bandwidth/month free
- HTTP-based: no persistent connections, no connection pooling issues on Vercel

**Recommended caching TTL for flight prices:** 60 minutes. Prices change less frequently than wind; 1-hour stale prices are acceptable for an informational ranking. Wind cache stays at 30 minutes (unchanged).

**Cache key pattern:**
```
flight:{origin}:{destination}:{depart_date}:{return_date}
```

**Installation:**
```bash
npm install @upstash/redis @upstash/ratelimit
```

**Do NOT use:** Next.js `'use cache'` / `cacheLife()` for flight prices. This is an in-memory per-instance cache. It does not share across Vercel function instances and evicts on cold start — the same problem as the existing wind cache, but worse because flight price calls consume paid quota.

---

### Input Validation

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Zod | 4.3.6 (already installed) | Validate `/api/flights` query params | Already in `package.json`. Validate `origin` (IATA, 3-letter uppercase), `destination` (same), `departureDate` (ISO date, future), `returnDate` (ISO date, after departure), `adults` (int 1-9). Prevents malformed calls from hitting the Amadeus quota. Zero additional dependencies. |

**Prescriptive validation schema for the flights route:**
```typescript
import { z } from 'zod';

const iataCode = z.string().length(3).toUpperCase().regex(/^[A-Z]{3}$/);
const futureDate = z.string().date().refine(
  (d) => new Date(d) >= new Date(new Date().toDateString()),
  { message: 'Date must be today or future' }
);

export const FlightsQuerySchema = z.object({
  origin:        iataCode,
  destination:   iataCode,
  departureDate: futureDate,
  returnDate:    futureDate,
  adults:        z.coerce.number().int().min(1).max(9).default(1),
}).refine(
  (d) => d.returnDate > d.departureDate,
  { message: 'returnDate must be after departureDate' }
);
```

Apply in the route handler before any Amadeus or Redis call:
```typescript
const parsed = FlightsQuerySchema.safeParse(
  Object.fromEntries(new URL(request.url).searchParams)
);
if (!parsed.success) return Response.json({ error: parsed.error.flatten() }, { status: 400 });
```

---

### Rate Limiting

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| `@upstash/ratelimit` | 2.0.8 | IP-based rate limiting on `/api/flights` | Sliding window, 20 requests per minute per IP. Same Redis instance as caching (no extra cost). Applied in the route handler before Amadeus call and after Zod validation. |

**Implementation pattern (Next.js App Router route handler):**
```typescript
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const ratelimit = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(20, '1 m'),
  analytics: false,
});

// In route handler:
const ip = request.headers.get('x-forwarded-for') ?? '127.0.0.1';
const { success } = await ratelimit.limit(ip);
if (!success) return Response.json({ error: 'Too many requests' }, { status: 429 });
```

**Vercel Hobby note:** Vercel Hobby plan does not include Edge Middleware execution on every request (it counts toward function invocations). Rate limiting inside the route handler (not middleware) avoids unexpected billing surprises at this stage.

**Cost implication:** At 500K Upstash commands/month free, rate-limit checks (2 Redis ops per request) plus cache reads/writes (~4 ops per cache miss, ~1 op per cache hit) comfortably fit within free tier for Phase 2 traffic volumes.

---

### Airport Code Lookup / Autocomplete

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| `iata-location` (npm) | latest | Client-side IATA code autocomplete | Tree-shakeable: only imported airport shards end up in the bundle. Zero external dependencies. Data sourced from OurAirports (updated daily via GitHub submodule). Supports both `lookupAirport(code)` and static imports. Prevents the user from typing invalid codes that would pass Zod but fail at Amadeus. Alternative: `airports-json` if you want the full static JSON at build time — acceptable for server-side validation but too large for client bundle. |

**Client bundle strategy:** Import only the lookup function; the tree-shaker removes unused airport shards. For the origin-airport input (likely 1-2 airports per session), the bundle cost is negligible.

**Fallback:** The existing `findNearestAirport` in `src/lib/utils.ts` already resolves a spot's nearest IATA code from coordinates. For Phase 2 origin input, a minimal curated list of ~100 popular departure airports is sufficient — consider a hand-curated `popular-airports.ts` constant if full library is overkill.

**Installation:**
```bash
npm install iata-location
```

---

### Currency & Localisation

**Recommendation:** Display raw API response currency for Phase 2. Do not add a currency conversion library.

**Rationale:** Amadeus returns prices in the currency requested via `currencyCode` parameter. Set `currencyCode: 'EUR'` as the fixed display currency for Phase 2. All 25 kite spots are international destinations predominantly priced in EUR-adjacent currencies. Showing "€ 342" is unambiguous and requires zero additional libraries.

Currency conversion (e.g., `dinero.js`, `currency.js`, or a forex API) adds maintenance overhead, exchange rate staleness risk, and potential inaccuracy. PROJECT.md explicitly defers multi-currency/i18n. Do not add it in Phase 2.

**When to revisit:** When real users from non-EUR markets request it. Then add a forex rate cache (single daily fetch from a free API like `frankfurter.app`) + `Intl.NumberFormat` for display.

---

## New Environment Variables

```
# kite-app/.env.local
AMADEUS_API_KEY=...
AMADEUS_API_SECRET=...
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```

**Never prefix these with `NEXT_PUBLIC_`** — all flight API calls must be server-side only.

---

## Full Installation (Phase 2 additions only)

```bash
# Flight data
npm install amadeus

# Caching + rate limiting (same Redis instance for both)
npm install @upstash/redis @upstash/ratelimit

# Airport lookup (optional, if building autocomplete UI)
npm install iata-location
```

No new dev dependencies required. Zod is already installed.

---

## Alternatives Considered

| Recommended | Alternative | Why Not |
|-------------|-------------|---------|
| Amadeus (Phase 2) | Duffel | Duffel charges $3.00 per confirmed booking — no free search tier. Excess searches billed at $0.005 each beyond 1500:1 search-to-book ratio. Optimised for booking, not informational price display. Better fit for Phase 3 booking than Phase 2 prices. |
| Amadeus (Phase 2) | Skyscanner Flights API | Requires manual approval and is partner-only. Not suitable for a pre-launch product. The affiliate deep-link (no API) is the right Skyscanner integration for Phase 2. |
| Amadeus (Phase 2) | Kiwi.com Tequila | Viable free-tier alternative with commission-based deep-links. Weaker GDS coverage than Amadeus; inventory gaps on longer-haul routes from European origins. Use as a secondary source or fallback if Amadeus sandbox quota is exhausted during development. |
| Amadeus (Phase 2) | Travelpayouts / Aviasales Data API | Provides cached price trends (7-day cache) via affiliate affiliate programme. Data is from search history, not real inventory. Acceptable for a "price trend" widget, but not reliable enough for the wind×price ranking. |
| Upstash Redis | Vercel KV | Vercel KV is Upstash under the hood with Vercel billing markup. Going direct to Upstash gives the same technology with better pricing control and no vendor lock-in to Vercel's billing. |
| Upstash Redis | Next.js `'use cache'` / `unstable_cache` | In-memory, per-instance, evicts on cold start. Serverless flight price calls would hit the quota on every cold-start instance. Unacceptable for a paid API. |
| Upstash Redis | Self-hosted Redis | Requires persistent infrastructure. Incompatible with Vercel serverless. |
| `iata-location` | `airports-json` | Full JSON of 12K+ airports; not tree-shakeable. Too large for client bundle. Fine for server-side validation if `iata-location` is overkill. |

---

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| Google Flights API | Not a public API. No official integration path. | Amadeus or Kiwi Tequila |
| Amadeus Enterprise (SOAP/GDS) | Requires commercial contract, volume commitments, and a travel-agent license. Overkill for Phase 2. | Amadeus Self-Service (same company, different tier) |
| `amadeus-ts` (unofficial) | Community TypeScript wrapper, not maintained by Amadeus. Official `amadeus` package now includes type definitions via DefinitelyTyped. | `amadeus` official npm |
| Stripe or payment SDK | Phase 2 is informational prices + deep-link only. No in-app payment. | Deep-link to Skyscanner/airline |
| `dinero.js` / forex API | Multi-currency deferred per PROJECT.md. Adds staleness risk and complexity for no Phase 2 user value. | `Intl.NumberFormat` + fixed EUR display |
| Next.js Middleware for rate limiting | On Vercel Hobby, Edge Middleware invocations count against function limits. More complex to debug than in-route handler. | `@upstash/ratelimit` inside the route handler |

---

## Phase Upgrade Path

| Phase | Provider | Integration | New Cost Risk |
|-------|----------|-------------|---------------|
| 2 (informational prices) | Amadeus Self-Service sandbox | `flightOffersSearch.get()` — read-only | 2,000 free calls/month; pay-per-call overage if exceeded |
| 3 (booking) | Amadeus Self-Service production | Add `flightOffers.pricing.post()` + `flightCreateOrders.post()` | Booking fee per order (confirm with Amadeus at signup); consider Duffel as alternative |
| 3 (booking alt) | Duffel | Replace Amadeus; $3/confirmed booking, searches free within 1500:1 ratio | Per-booking revenue model; no subscription cost |

---

## Sources

- Amadeus Self-Service pricing docs — `https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/pricing/` — free quota in both test and production confirmed (MEDIUM confidence; exact overage per-call pricing not publicly listed)
- Amadeus rate limits — `https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/api-rate-limits/` — 10 TPS test / 40 TPS production (HIGH confidence)
- Amadeus npm package — `https://www.npmjs.com/package/amadeus` — v11.0.0, last published ~1 year ago (MEDIUM confidence; verify at install time)
- Duffel pricing page — `https://duffel.com/pricing` — $3.00/confirmed booking, excess search fee $0.005 above 1500:1 ratio (HIGH confidence; fetched directly)
- Skyscanner Partners — `https://www.partners.skyscanner.net/product/travel-api` — manual approval required; affiliate via Impact (MEDIUM confidence)
- Upstash Redis pricing — `https://upstash.com/docs/redis/overall/pricing` — 500K commands/month free (updated March 2025, HIGH confidence)
- `@upstash/ratelimit` — `https://www.npmjs.com/package/@upstash/ratelimit` — v2.0.8, sliding window support confirmed (MEDIUM confidence; verify at install time)
- Kiwi Tequila — `https://tequila.kiwi.com/` — free search on registration, commission-based deep-links (MEDIUM confidence; rate limits unverified)
- Travelpayouts — `https://travelpayouts.github.io/slate/` — cached price data from 7-day search history, affiliate model (MEDIUM confidence)
- Zod 4.3.6 — already in `package.json`; stable release confirmed (HIGH confidence)
- `iata-location` — `https://github.com/elsbrock/iata-location` — tree-shakeable, zero deps, daily OurAirports data (MEDIUM confidence; version not pinned — check npm at install)
- Next.js `'use cache'` caching guide — `https://nextjs.org/docs/app/getting-started/caching` — in-memory per-instance, not suitable for cross-instance shared cache (HIGH confidence)

---

*Stack research for: Kite App Phase 2 — flight price integration*
*Researched: 2026-04-08*
