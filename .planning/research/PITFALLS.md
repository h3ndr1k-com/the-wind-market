# Pitfalls Research

**Domain:** Flight price API integration into Next.js 16 / Vercel serverless app
**Researched:** 2026-04-08
**Confidence:** HIGH (Amadeus-specific claims verified against official docs; architecture patterns verified against Vercel/Upstash docs)

---

## Critical Pitfalls

### Pitfall 1: Sandbox Prices Are Not Real — Shipping Against Them Destroys Trust

**What goes wrong:**
The Amadeus Self-Service sandbox returns static, cached flight data — not live inventory. Prices are indicative test values. Carriers like American Airlines, Delta, British Airways, and most low-cost carriers are absent entirely. Users who see a €180 Lisbon–Tarifa price in a dev build will click through to Skyscanner and see €320. First visit, trust gone.

**Why it happens:**
Developers build the wind × price ranking against sandbox data, the numbers look plausible, they ship. The sandbox never throws a "this is fake" error — it just returns JSON. The discrepancy only surfaces when a real user clicks through.

**How to avoid:**
Label all sandbox-sourced prices in the UI explicitly: "Estimated price — final price at airline." Add a visible "data source: test" badge on any non-production build. Before any public launch, test against the production Amadeus endpoint with a live API key. Use the `lastTicketingDate` and `numberOfBookableSeats` fields returned by Flight Offers Search as a proxy for offer freshness — sandbox values here are often stale or null.

**Warning signs:**
- Prices that never change between searches
- Round numbers (€150, €200, €250) that appear suspiciously consistent
- `numberOfBookableSeats` returning null or 0
- The same carrier appearing on every route regardless of geography

**Phase to address:** Phase 2 — before any price is shown to a real user. Add a `NEXT_PUBLIC_AMADEUS_ENV=sandbox|production` env var and conditionally render the disclaimer.

---

### Pitfall 2: OAuth2 Token Expiry Causes Silent Failures or Token Storms on Serverless

**What goes wrong:**
Amadeus OAuth2 access tokens expire after 30 minutes. In a serverless environment (Vercel), each function instance is stateless — there is no shared in-process token cache across instances. On a cold start, 5 concurrent requests each independently call the token endpoint, each getting their own token, each burning quota. If the token refresh logic is not atomic (check-then-fetch), a race condition produces redundant token requests. On token expiry, if error handling silently swallows the 401, the API call fails with no user-facing feedback.

**Why it happens:**
Developers store the token in module scope (`let cachedToken = null`) expecting it to persist like a Node.js singleton. Vercel serverless functions are not singletons — each invocation may be a fresh process.

**How to avoid:**
Store the OAuth2 token in Upstash Redis (or Vercel KV equivalent) with a TTL of 28 minutes (2-minute buffer before Amadeus expires it at 30). Use a `SET NX` (set-if-not-exists) pattern on token fetch to prevent stampede: the first cold-start wins the write; subsequent concurrent requests read from cache. The `amadeus-node` SDK handles token management automatically but still requires an external cache layer to survive across serverless instances. Pattern:

```typescript
// In /api/flights/route.ts — never store token in module scope
const token = await redis.get('amadeus:token')
  ?? await fetchAndCacheNewToken(redis) // uses SET NX with 28min TTL
```

**Warning signs:**
- Amadeus token endpoint is being called more than once per 28-minute window under normal traffic
- API calls sporadically returning 401 after working fine earlier
- Logs showing token fetch latency on every request rather than only on cold start

**Phase to address:** Phase 2 — must be correct from day one. Amadeus token endpoint is rate-limited; hammering it produces authentication failures that are hard to distinguish from credential errors.

---

### Pitfall 3: 2,000 Free Calls/Month Disappear in Hours Without Rate Limiting

**What goes wrong:**
Amadeus Self-Service sandbox provides 2,000 free Flight Offers Search calls per month and 3,000 Flight Offers Price calls per month. With 25 spots displayed on the homepage and a per-mount fetch strategy (every card triggers a price lookup), one user loading the homepage costs 25 API calls. 80 unique visitors = quota gone. A single automated bot, a scraper, or even aggressive client-side retry logic after a failed search can burn the entire month's quota in under an hour. When quota is exhausted, Amadeus returns 429 and all prices disappear — the app degrades completely.

**Why it happens:**
The existing `/api/wind` route has no rate limiting (documented concern in CONCERNS.md). The same pattern applied to `/api/flights` under a paid API is catastrophic. The 25-spot × page-load multiplication is not obvious until you run the numbers.

**How to avoid:**
- Add `@upstash/ratelimit` to the `/api/flights` route with a sliding window of 30 requests/minute per IP before any Amadeus call is made. Return 429 with `Retry-After` header if exceeded.
- Do not fetch prices for all 25 spots on page load. Fetch prices only for the top N (5–8) spots by wind score, or lazily on scroll/hover. A single "search" action should trigger at most one Amadeus call for a specific origin/destination/date pair.
- Debounce the origin airport input — at minimum 600ms, preferably 1000ms — so autocomplete does not call Amadeus on every keystroke.
- Cache flight search results in Upstash Redis with a 4-hour TTL keyed by `{origin}:{destination}:{outbound-date}:{return-date}:{cabin}:{currency}`. A 4-hour TTL for informational prices balances freshness against cost.
- Set a Amadeus monthly spending alert in the developer console.

**Warning signs:**
- API calls visible in browser DevTools (means price lookup is client-side — wrong)
- More API calls per minute than concurrent users
- No debounce on search inputs
- Each destination card mounting and independently fetching prices

**Phase to address:** Phase 2 blocker. Without this, the free tier is exhausted before Phase 2 goes live.

---

### Pitfall 4: In-Memory Flight Price Cache Is Useless on Serverless

**What goes wrong:**
The existing wind cache uses a module-scoped `Map` that dies on every cold start. If the same pattern is applied to flight prices, each cold-start Vercel instance gets a cache miss, calls Amadeus, and the result is discarded when the function terminates. With 10-minute function lifetimes typical on Hobby tier, the effective cache hit rate can be near zero during moderate traffic, making the paid API quota burn at the full uncached rate.

**Why it happens:**
It is the natural instinct to cache in-process. It works in development (long-lived Node server) and appears to work in brief testing. The issue only surfaces in production under real traffic.

**How to avoid:**
Use Upstash Redis (formerly Vercel KV) as the shared cache layer. The free tier of Upstash provides 10,000 commands/day, sufficient for Phase 2 validation traffic. Cache key structure: `flights:{origin}:{dest}:{outDate}:{retDate}:{cabin}:{currency}`. TTL: 4 hours for displayed "informational" prices (Phase 2). TTL must be stored as metadata alongside the price so that Phase 3 can check offer freshness.

**Warning signs:**
- Amadeus call count is proportional to page loads rather than unique search queries
- Cache metrics show 0% hit rate after deployment
- Response times for flight data are consistently slow (3–5s) rather than fast for repeated searches

**Phase to address:** Phase 2 — required before launch. This is the same structural gap as the wind cache, already documented in CONCERNS.md.

---

### Pitfall 5: Displaying Flight Offers Search Prices as Bookable Prices

**What goes wrong:**
The Flight Offers Search endpoint (`/v2/shopping/flight-offers`) returns "indicative" prices — they are not guaranteed bookable fares. Between the time the search result is displayed and the time the user clicks through, inventory shifts, fare classes close, and prices change. Users who deep-link out to Skyscanner and see a different (higher) price will not blame dynamic pricing — they will blame Kite App for showing fake prices.

**Why it happens:**
Developers see Flight Offers Search return a price and treat it as the price. There are actually three distinct endpoints in the Amadeus booking flow: Search (indicative) → Price (`/v1/shopping/flight-offers/pricing`, confirms current fare) → Create Order (book). For Phase 2 (informational only), Search is appropriate, but the price must be displayed with explicit caveats.

**How to avoid:**
- Always display prices with "from approx." prefix on any informational price card
- Add "Prices updated N hours ago" timestamp sourced from the cache entry's `cachedAt` metadata
- On the spot detail page, if a price is more than 4 hours old in cache, show a "Check current prices" CTA that re-fetches rather than displaying a stale number confidently
- Do NOT call the Flight Offers Price endpoint in Phase 2 (it counts against a separate 3,000/month quota and is only meaningful immediately before booking)
- For Phase 3 booking: Search → Price (within seconds of user click "Book") → Create Order. Never skip the Price step before booking.

**Warning signs:**
- Prices shown without any "approximate" disclaimer
- Cache TTL set to more than 6 hours for price display
- Price shown on the card is identical to what the deep-link target site shows (lucky coincidence, not reliable)

**Phase to address:** Phase 2 — UX copy must include disclaimer. Phase 3 — must call Flight Offers Price before Create Order, no exceptions.

---

### Pitfall 6: API Key Leaked to Client Bundle via NEXT_PUBLIC_ Prefix

**What goes wrong:**
Amadeus API credentials (client ID + client secret) are bundled into the client-side JavaScript if named with `NEXT_PUBLIC_` prefix. Any user who opens DevTools can extract the key and make unlimited Amadeus calls at your cost. The Amadeus client secret is particularly dangerous — it is used to generate OAuth2 tokens that authorize paid API calls.

**Why it happens:**
Developers familiar with `NEXT_PUBLIC_SUPABASE_ANON_KEY` (safe for client) apply the same pattern to Amadeus credentials. The Supabase anon key has row-level security protecting it. Amadeus has no equivalent — anyone with the key and secret can call the API.

**How to avoid:**
- Name all Amadeus credentials WITHOUT the `NEXT_PUBLIC_` prefix: `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`
- All Amadeus API calls must originate from Next.js API routes (server-side only), never from client components or hooks
- Add a startup validation in `src/env.ts` (Zod schema) that throws if `AMADEUS_CLIENT_ID` is missing, preventing accidental deployment without keys
- Code review checklist: grep the built `.next/static` directory for the first 8 characters of the Amadeus client ID before shipping

**Warning signs:**
- Any `NEXT_PUBLIC_AMADEUS_*` environment variable in `.env.local`
- `amadeus` imported inside a client component (`'use client'`)
- `useEffect` or `useState` hooks making direct calls to Amadeus endpoints

**Phase to address:** Phase 2 blocker — must be correct before any key is issued. This is architecture, not polish.

---

### Pitfall 7: Unauthenticated /api/flights Endpoint Becomes a Free API Proxy

**What goes wrong:**
A public, unauthenticated `/api/flights?origin=MAD&dest=CPT&date=2026-06-01` endpoint is an open proxy for anyone on the internet to query Amadeus flight prices at Kite App's expense. Scrapers, competitor bots, and fare-monitoring tools will discover and hammer it. Without rate limiting and origin validation, a single bot script can exhaust monthly quota in minutes. The CONCERNS.md documents that the wind endpoint already has this gap — adding a paid-API-backed endpoint with the same pattern is a critical failure mode.

**Why it happens:**
Phase 2 has no user auth (deferred per PROJECT.md). Without auth, there is no obvious gating mechanism. Developers who are not thinking adversarially ship the endpoint unprotected.

**How to avoid:**
- Per-IP rate limiting with `@upstash/ratelimit`: sliding window 20 requests/minute per IP on `/api/flights`
- Add `Origin` / `Referer` header validation in the route handler — reject requests not originating from your own domain (protects against external scripts, not browser-based abuse)
- Add Vercel WAF rules (available on Pro; alternative: Cloudflare free tier in front of Vercel) to block known scraper user-agents
- Consider a low-entropy CSRF-style token per session (set via cookie at page load, required on `/api/flights` call) — this gates access to sessions that actually loaded your UI without requiring full auth

**Warning signs:**
- Amadeus quota draining faster than user sessions suggest
- API call logs showing high frequency from a small number of IPs
- Requests arriving with no `Referer` header or with automated user-agents

**Phase to address:** Phase 2 blocker. Rate limiting must be live before the endpoint is deployed.

---

### Pitfall 8: Wind × Price Ranking Score Becomes Opaque and Untrustworthy

**What goes wrong:**
The core value proposition is "best wind for your money." If the combined ranking just shows a score (8.2/10) with no explanation of why Tarifa beats Essaouira, users will not trust it and will not book. Worse: if the price component is weighted on a raw euro scale and the wind score is 0–100, a €50 price difference can dominate the ranking, making it pure price comparison with wind as a tiebreaker — not the wind-first tool it is meant to be.

**Why it happens:**
Combining two metrics of different scales (wind score: 0–100 normalized, price: €150–€600 raw) without normalization produces meaningless rankings. This is a silent bug — the ranking "works" but produces wrong results. The existing scoring.ts already has arbitrary thresholds; adding price without explicit normalization compounds this.

**How to avoid:**
- Normalize both components to [0, 1] before combining: `normalizedPrice = (maxPrice - price) / (maxPrice - minPrice)` across the current result set
- Expose the components on each card: "Wind: 82 | Price: from €210" not just "Score: 7.4"
- Add a user-adjustable weighting slider ("More wind / Better price") rather than a fixed 50/50 blend — this validates the ranking model while giving users agency
- Test the ranking with synthetic edge cases: "what if one spot has perfect wind but costs €600 vs another with marginal wind at €120?" — does the output match user intuition?

**Warning signs:**
- Ranking changes wildly when a single cheap flight becomes available at a destination
- Destinations close to the user's origin consistently rank top regardless of wind quality
- Users in user testing express confusion about why spot X ranks above spot Y

**Phase to address:** Phase 2 — core to the product's value. Get normalization right from the first price-bearing deployment.

---

### Pitfall 9: Airport Code Mismatches Break Searches Silently

**What goes wrong:**
Amadeus Flight Offers Search uses IATA airport codes. "New York" is not a valid code — NYC was a metropolitan area code that lost EWR (Newark) in 2022 and now means only JFK/LGA. Paris has CDG (Charles de Gaulle) and ORY (Orly); Amadeus treats them as distinct airports. If the kite spots dataset uses city names or inconsistent codes, Amadeus returns zero results instead of an error. The user sees "no flights found" and assumes the API is broken.

**Why it happens:**
The existing `spots-data.ts` has a `nearest_airport` field with IATA codes, but these were entered manually and may contain city-level codes, ICAO codes (4-letter, e.g., EGLL instead of LHR), or stale values (airports open and close). Amadeus strictly requires current IATA airport codes, not city codes, in its Flight Offers Search parameters.

**How to avoid:**
- Audit all 25+ `nearest_airport` values in `spots-data.ts` against the current IATA database before Phase 2 launch
- For major multi-airport cities (London: LHR/LGW/STN/LTN/LCY; Paris: CDG/ORY; NYC: JFK/LGA/EWR), store the specific airport code, not the city code, and consider offering the user a choice
- Add server-side validation: if Amadeus returns zero results for a search, log the origin/destination pair — this catches stale codes in production
- Test each spot's `nearest_airport` code against `GET /v1/reference-data/locations?keyword={code}&subType=AIRPORT` (Amadeus Airport Search API, free) to confirm validity

**Warning signs:**
- Amadeus returning zero offers for routes that logically should have flights
- `nearest_airport` values that are 4 characters (ICAO) rather than 3 (IATA)
- Missing `nearest_airport` values (currently some spots may have null)

**Phase to address:** Phase 2 — fix the data before the API call, not after.

---

### Pitfall 10: Locking Into Skyscanner Affiliate Prevents Phase 3 Booking

**What goes wrong:**
Skyscanner's partner/affiliate API is metasearch-only. It provides prices and deep links; it does not provide bookable flight offer objects, seat availability, or create-order endpoints. If Phase 2 is built entirely on Skyscanner affiliate links, the transition to Phase 3 in-app booking requires replacing the entire integration — there is no upgrade path. Duffel and Amadeus both provide bookable inventory with offer IDs that survive into a create-order flow.

**Why it happens:**
Skyscanner affiliate is the fastest path to showing flight prices with zero API approval friction. Developers ship it for Phase 2 without checking whether it supports Phase 3 needs.

**How to avoid:**
Use Amadeus Self-Service for Phase 2 price display. Deep-link to Skyscanner as a fallback CTA ("Search on Skyscanner") but do not build the ranking engine on top of affiliate data. When Phase 2 displays a price from Amadeus Flight Offers Search, store the full `flightOfferId` and `lastTicketingDate` in the cache entry alongside the price. This is the object Phase 3 will pass to Flight Offers Price → Create Order.

Per PROJECT.md key decisions: Duffel is the preferred Phase 3 booking provider (real bookable inventory, no enterprise contract). Phase 2 on Amadeus + Phase 3 on Duffel is a valid split — both return structured offer objects, both support the search → price → book workflow.

**Warning signs:**
- Phase 2 implementation stores only a price number and a Skyscanner deep-link URL, nothing else
- No `flightOfferId` or `lastTicketingDate` in any cached flight data structure
- All flight price CTA buttons are affiliate deep links with no structured data behind them

**Phase to address:** Phase 2 architecture decision — must be made before implementation begins, not during Phase 3.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| In-process token cache (module scope) | Zero infra cost, simple code | Cache miss on every cold start; token storms under load; Amadeus token quota risk | Never in serverless deployment |
| Fetching prices for all 25 spots on page load | Complete data on homepage | 25 Amadeus calls per user visit; quota gone in ~80 visits/month | Never — fetch top N by wind score only |
| Skyscanner affiliate for Phase 2 prices | No API approval required | Phase 3 booking requires full integration replacement | Only if Phase 3 booking is explicitly cancelled |
| 24-hour price cache TTL | Maximize cache hits | Prices shown that differ from live by €100+; regulatory grey area in some jurisdictions | Never for prices shown as booking-relevant |
| Hardcoded `nearest_airport` without validation | Fast to implement | Silent zero-result failures for stale IATA codes | Never — validate against Amadeus location API before launch |
| Single global rate limit (not per-IP) | Simpler implementation | One aggressive user burns quota for all users | MVP acceptable for internal testing only |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Amadeus OAuth2 | Store token in module-scope variable | Store in Upstash Redis with 28-min TTL, use SET NX for atomic fetch |
| Amadeus Flight Offers Search | Call once per destination card on page load | Call once per user-initiated search action, return batch of destinations |
| Amadeus Flight Offers Price | Call as part of price display refresh cycle | Only call immediately before Create Order (Phase 3); burns separate quota |
| Amadeus sandbox → production | Use same code, just change base URL | Change base URL (`test.api.amadeus.com` → `api.amadeus.com`) AND rotate credentials; they are different key pairs |
| Amadeus date parameters | Pass user's local date | Always pass dates in ISO 8601 UTC; the API interprets departure dates in the airline's local timezone |
| Upstash ratelimit | Rate limit by session ID | Rate limit by IP (`request.headers.get('x-forwarded-for') ?? request.ip`) — no session exists in Phase 2 |
| CORS on `/api/flights` | Add wildcard `Access-Control-Allow-Origin: *` to fix dev errors | Remove CORS headers entirely — same-origin calls from your own Next.js frontend need no CORS headers; wildcard enables cross-domain proxying |

---

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Price fetch per destination card on render | TTB (time-to-booking) of 3–5s; Amadeus quota gone fast | Fetch top 5 spots only; lazy-load remaining on demand | Immediately, even at 10 users/day |
| No debounce on origin airport input | Every keystroke triggers `/api/flights`; Amadeus responds in 1–3s creating racing responses | 600ms debounce minimum, cancel in-flight requests with AbortController | Day 1 without debounce |
| Amadeus latency baked into critical path | Homepage render blocked on 1–3s flight API response | Render wind scores immediately; overlay prices asynchronously once cached data is available | All the time — Amadeus averages 1.5–3s per search |
| Flight search results not deduplicated | User changes origin airport rapidly; multiple stale responses arrive out of order and overwrite each other | Track request ID in state; discard responses where requestId !== currentRequestId | Any time the user types fast |
| Cache miss storm on new deployment | Every Vercel instance starts cold after deploy; all first requests call Amadeus simultaneously | Warm popular routes (top 10 destinations from origin hub) in a background cron after deploy | Every deploy without warmup |

---

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| `NEXT_PUBLIC_AMADEUS_CLIENT_ID` or `NEXT_PUBLIC_AMADEUS_CLIENT_SECRET` in env | Any user can extract key; unlimited billing exposure | Name without `NEXT_PUBLIC_` prefix; all calls server-side only |
| No per-IP rate limiting on `/api/flights` | Single bot drains monthly quota in minutes; Phase 2 goes dark | `@upstash/ratelimit` sliding window 20 req/min per IP before any Amadeus call |
| Wildcard CORS on `/api/flights` | Other sites can proxy through Kite App, burning your Amadeus quota | No CORS headers needed for same-origin; add explicit `allowedOrigins` check if cross-origin calls are intentional |
| Logging full Amadeus API responses to server logs | Flight offer objects may contain PII-adjacent data (passenger counts, cabin class implied by fare basis) | Log only request metadata (origin, dest, date, response time, cache hit/miss); never log full Amadeus JSON in production |
| No Zod validation on `/api/flights` route inputs | Malformed airport codes or date strings passed to Amadeus; unexpected error responses; potential for injection-style abuse | Zod schema: `origin: z.string().length(3).toUpperCase()`, `departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)` |

---

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Showing a price with no "from" or "approx." qualifier | User clicks through to Skyscanner and sees a different price; blames app for deception | Always prefix with "from approx. €" and show cache timestamp |
| Price disappears when Amadeus is down or quota exhausted | The core value proposition (wind × price) vanishes; users see a broken app | Graceful degradation: show wind score with "Price unavailable — search on Skyscanner" CTA; the wind data alone is valuable |
| Combined wind+price rank with no component breakdown | Users don't understand why Tarifa (€280) beats Dahkla (€190); assume the app is wrong | Show both components on every card: wind score badge + price. Let the user see the tradeoff |
| "Cheapest flight" shown is 30-hour triple-layover | Users see €89 to Cape Town and click through to find it's 3 stops 34 hours; trust collapse | Filter results by `numberOfStops <= 1` by default; show max-connections filter |
| Prices refreshed on every destination browser interaction | Stale price on card vs. fresh price on detail page causes price discrepancy within the same session | Use a single cache entry per search query; the card and detail page read from the same cache key |
| No loading state during price fetch | Users see blank price fields for 1–3s with no indication of activity | Show skeleton loader ("---") in price position during fetch; never show nothing |

---

## "Looks Done But Isn't" Checklist

- [ ] **Flight price display:** Visually shows a number — verify it has "from approx." qualifier AND a cache timestamp, not a bare number.
- [ ] **API key safety:** Endpoint works in dev — verify `AMADEUS_CLIENT_SECRET` does NOT appear in `.next/static/` after build (`grep -r "your_actual_secret" .next/`).
- [ ] **Rate limiting:** `/api/flights` returns data — verify it returns 429 after 20 rapid-fire requests from the same IP.
- [ ] **Graceful degradation:** Happy path works — verify the app renders correctly when `/api/flights` returns 503 (kill your key temporarily and load the homepage).
- [ ] **Cache sharing:** Price shows on the card — verify the same price shows on the spot detail page without a second Amadeus call (check server logs for duplicate calls).
- [ ] **IATA code validity:** All spots show prices — verify no spot shows "no flights found" due to a bad IATA code in `spots-data.ts`.
- [ ] **Phase 3 readiness:** Prices are stored — verify the cache entry includes `flightOfferId`, `lastTicketingDate`, and `cachedAt`, not just a price number.

---

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Amadeus monthly quota exhausted | MEDIUM | Wait for month reset (no rollover); or move to production tier with pay-per-use billing; add cache and rate limiting before re-enabling |
| API key leaked in client bundle | HIGH | Rotate Amadeus credentials immediately in developer console; audit logs for unauthorized calls; redeploy with corrected env config |
| Sandbox prices shipped to production users | MEDIUM | Add disclaimer copy + "prices approximate" label in a hotfix; no data migration needed; update cache TTL to trigger refresh |
| Stale IATA codes causing zero-result routes | LOW | Update `spots-data.ts` with correct codes; redeploy; cache is keyed by airport code so invalid-code entries auto-expire |
| Token storm exhausting Amadeus auth endpoint | MEDIUM | Deploy Redis-backed token cache immediately; existing instances will recover on next cold start after cache is warm |

---

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Sandbox prices shown as real | Phase 2 — before any public URL | Visual disclaimer present on all price displays in staging |
| OAuth2 token expiry in serverless | Phase 2 — before first paid API call | Redis contains `amadeus:token` key; Amadeus token endpoint called < once per 28 min per deployment |
| 2,000 free calls/month exhausted | Phase 2 blocker | Rate limiter returns 429 under load test; daily Amadeus call count < 50 at baseline |
| In-memory cache useless on serverless | Phase 2 — same sprint as flight integration | Cache hit rate > 80% for same-route repeated queries (verify in Redis monitor) |
| Search prices shown as bookable | Phase 2 UX copy / Phase 3 architecture | Price label includes qualifier; Phase 3 calls `/pricing` endpoint before Create Order |
| API key in client bundle | Phase 2 blocker — day 1 | `grep AMADEUS .next/static/` returns no matches post-build |
| Unauthenticated open proxy | Phase 2 blocker | Automated load test from external IP triggers 429 after 20 requests/min |
| Opaque combined ranking | Phase 2 — core feature | Score components visible on every destination card |
| Airport code mismatches | Phase 2 — data validation sprint | All 25+ spots return flight results in staging; zero "no flights" errors in logs |
| Skyscanner-only lock-in | Phase 2 architecture decision | Cache entries contain `flightOfferId` and `lastTicketingDate` |

---

## Sources

- [Amadeus Test Environment Data Collections](https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/test-data/) — sandbox limitations, available carriers
- [Amadeus API Rate Limits](https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/api-rate-limits/) — TPS limits, 10/40 req/sec test vs production
- [Amadeus Flight Offers Search API](https://developers.amadeus.com/self-service/category/flights/api-doc/flight-offers-search) — 2,000 free/month, indicative pricing
- [Amadeus Flight Offers Price API](https://developers.amadeus.com/self-service/category/flights/api-doc/flight-offers-price) — 3,000 free/month, required before booking
- [Amadeus API OAuth2 Authorization](https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/API-Keys/authorization/) — 30-minute token lifetime
- [Amadeus Test vs Production Environments](https://developers.amadeus.com/blog/test-and-production-environments-for-amadeus-self-service-apis-) — key differences
- [Amadeus Pricing](https://developers.amadeus.com/pricing) — free tier quotas, overage billing
- [Upstash Rate Limiting for Next.js](https://upstash.com/blog/nextjs-ratelimiting) — implementation pattern
- [Upstash Redis Pricing](https://upstash.com/pricing/redis) — 10K commands/day free
- [Next.js CORS security discussion](https://github.com/vercel/next.js/discussions/52933) — open proxy risk
- [Metropolitan Area Airport Codes — Wikivoyage](https://en.wikivoyage.org/wiki/Metropolitan_area_airport_codes) — NYC/PAR multi-airport city codes
- [Newark loses NYC IATA code 2022 — AeroTime](https://www.aerotime.aero/articles/32201-newark-lose-nyc-city-code-iata) — EWR code change
- [Duffel vs Amadeus comparison — DEV Community](https://dev.to/ravi_makhija/duffel-vs-amadeus-which-works-better-for-modern-api-first-integration-49p4) — Phase 3 provider analysis
- [Skyscanner Partners API](https://www.partners.skyscanner.net/product/travel-api) — metasearch-only, no bookable inventory

---

*Pitfalls research for: flight price API integration, Kite App (Next.js 16 / Vercel)*
*Researched: 2026-04-08*
