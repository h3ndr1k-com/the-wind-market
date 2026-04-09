# Codebase Concerns

**Analysis Date:** 2026-04-08

## Tech Debt

### Static Spot Data Blocks Database Integration

**Issue:** All kite spot data is hardcoded in `src/lib/spots-data.ts` (768 lines, 50+ locations and 68 spots).

**Files:** `src/lib/spots-data.ts`, `src/lib/spots-db.ts`

**Impact:**
- Cannot add new spots, update coordinates, or modify conditions without code changes
- No way to track which spots are trending with users
- Community reviews in `src/lib/community-data.ts` (327 lines) are mock data with hardcoded spot IDs; switching to Supabase breaks if spot IDs change
- Phase 2 database migration will require manual data mapping and potential ID conflicts
- Discoverability: hidden gems can't be added without deployment

**Fix Approach:**
- Phase 2: Migrate spots table to Supabase with UUID primary keys
- Establish migration script mapping hardcoded IDs to Supabase UUIDs
- Add spot submission/moderation workflow in admin UI
- Keep in-memory cache in `src/lib/spots-db.ts` for read-heavy queries (currently just returns `KITE_SPOTS`)

---

### In-Memory Wind Forecast Cache Has No Cross-Request Persistence

**Issue:** `src/lib/wind-api.ts` uses a single Map stored in the module scope (line 3: `const CACHE = new Map(...)`). Cache is lost on every server restart or instance change.

**Files:** `src/lib/wind-api.ts`

**Impact:**
- Every Vercel deployment clears the cache
- Serverless function cold starts refetch all 50+ spots (28 API calls to Open-Meteo in batches of 5)
- In production, repeated deployments or auto-scaling wipes cache
- 30-minute TTL is ineffective if server restarts happen within window
- No cache visibility: if data is stale, users won't know

**Fix Approach:**
- Phase 2: Use Supabase cache table with timestamps instead of in-memory Map
- Add `Last-Updated` header to `/api/wind` response so client can detect stale data
- Implement Redis cache (Vercel KV) for 30-min TTL across serverless instances
- Add cache hit/miss metrics to monitor effectiveness

---

### Open-Meteo Rate Limit and Downtime Risk Not Mitigated

**Issue:** `src/lib/wind-api.ts` fetches from Open-Meteo with no timeout, retry, or fallback. If Open-Meteo is slow or down, `/api/wind` blocks and returns 500 error.

**Files:** `src/lib/wind-api.ts`, `src/app/api/wind/route.ts`, `src/hooks/useWindData.ts`

**Impact:**
- No resilience: single API down = no wind forecasts
- Batch fetching (5 spots at a time, 200ms delay between) takes ~2 seconds for 50 spots; if one fails, entire response fails
- Client-side error handling (line 27-29 in `useWindData.ts`) shows generic "Failed to fetch wind data" — no actionable feedback
- Users can't see "data 4 hours old" vs "fresh data" distinction
- Open-Meteo free tier has no published rate limits; assume ~1000 req/day for safe operation

**Fix Approach:**
- Add 10-second request timeout per batch fetch
- Implement exponential backoff (3 retries, 500ms/1s/2s delays)
- Serve stale cache data if fresh fetch fails (with "Offline" badge)
- Log Open-Meteo errors to Slack/monitoring (Phase 2)
- Add circuit breaker: if >50% of spot fetches fail, return 503 with stale cache instead of 500

---

### API Input Validation Missing on `/api/wind` Endpoint

**Issue:** `src/app/api/wind/route.ts` has no coordinate or date validation. Accepts any request, returns forecasts for all hardcoded spots regardless.

**Files:** `src/app/api/wind/route.ts`

**Impact:**
- API is read-only now, but if Phase 2 adds write endpoints (weather alerts, favorite spots) without validation, data corruption risk
- No rate limiting: any client can hammer endpoint 1000s of times
- Forecast data is bound to hardcoded coordinates — can't be parameterized anyway, but pattern is fragile

**Fix Approach:**
- Add request validation with Zod (already in `package.json`)
- Implement rate limiting (e.g., 10 requests/minute per IP) using Vercel KV or in-memory counter
- Document that endpoint is read-only and returns fixed spot set
- Once dynamic spot parameters are supported, validate lat/lon bounds and date ranges

---

### Arbitrary Scoring Thresholds Have No Tuning Data

**Issue:** Wind scoring logic in `src/lib/scoring.ts` uses hardcoded thresholds: wind sweet spot is 18-25 kts for kite (line 22), consistency threshold is "stdev < 3" (line 32), gust factor penalty at 1.4x (line 45). Quiver recommendation wind brackets (line 86-90 in `src/components/spots/quiver-recommendation.tsx`) use fixed 12/18/24 kts boundaries.

**Files:** `src/lib/scoring.ts`, `src/components/spots/quiver-recommendation.tsx`

**Impact:**
- No A/B testing or user feedback loop to validate if these thresholds match kite surfer preferences
- Quiver sizing can recommend sub-optimal kites if rider's actual sweet spot differs (e.g., wing foil riders prefer 12-20 kts, not 18-25)
- Seasonal month scoring (line 229-237 in `src/lib/scoring.ts`) simple binary: prime=85, shoulder=50, off=15 — no gradients
- Proximity scoring (line 99-113) uses hard distance brackets; intermediate distances (500-2000km) decay linearly but may be unintuitive
- Composite scoring is 75% wind + 25% proximity (line 169 in `src/lib/scoring.ts`) — not validated against user behavior

**Fix Approach:**
- Phase 2: Add telemetry to track which scoring results users click/book
- Create tuning dashboard to adjust thresholds and see ranking shifts
- Run user surveys (kite surfers in Tarifa, Cape Town, etc.) to validate brackets
- Document the rationale for each threshold in code comments

---

## Security Concerns

### Middleware Allows All Traffic (Phase 2 Default-Deny Not Yet Active)

**Issue:** `src/middleware.ts` has a public routes allowlist but no authentication check. Phase 2 comment on line 29 indicates auth is not yet implemented.

**Files:** `src/middleware.ts`

**Impact:**
- Phase 1 is safe (read-only), but once Phase 2 adds user accounts, this middleware will allow ANY request that's not explicitly public
- Community reviews, user profiles, trip bookings will be accessible without auth if routes aren't added to PUBLIC_ROUTES
- Default-deny pattern is in place but disabled (line 31: `return NextResponse.next()`); easy to forget to enable
- No CSRF protection on any form submissions yet

**Fix Approach:**
- Phase 2: Before enabling auth, audit all new routes and decide public/private
- Implement Supabase middleware check: `const user = await supabase.auth.getUser()`
- Add `403 Forbidden` response for private routes without auth
- Add CSRF token validation to all POST/PUT/DELETE routes
- Document PUBLIC_ROUTES in this file with security rationale

---

### No Rate Limiting on `/api/wind` Endpoint (Paid API Blocker)

**Issue:** `/api/wind` is free today (Open-Meteo), but Phase 3 will add Amadeus (flights) and Booking.com (hotels) APIs which cost per request. No rate limiting exists.

**Files:** `src/app/api/wind/route.ts`, `src/lib/wind-api.ts`

**Impact:**
- Malicious actor could call `/api/wind` 1000s of times, no cost to them
- Once paid APIs are integrated, each call could cost $0.01-0.10; 1000 requests = $10-100
- Client-side can retry on network error with no backoff
- SPA can issue multiple requests simultaneously with no deduplication

**Fix Approach:**
- Implement rate limiting: 10 requests/minute per IP (Vercel KV or in-memory)
- Return 429 Too Many Requests with `Retry-After` header
- Client-side: debounce wind data requests (useWindData hook), single inflight request
- Phase 3: Set spending alerts on Amadeus/Booking.com accounts

---

### Community Data and Reviews Are Fully Mockdata With No Consent Model

**Issue:** `src/lib/community-data.ts` contains MOCK_USERS (line 3) and MOCK_REVIEWS (line 86) with fake names, emails, and review text. No real users are stored.

**Files:** `src/lib/community-data.ts` (327 lines), components using it: `src/app/community/` (pages), `src/components/community/`

**Impact:**
- Phase 1 is mock-safe, but when Phase 2 integrates real Supabase users, code has no:
  - User consent for profile visibility
  - GDPR right-to-deletion workflow
  - Data retention policy
  - Spam/abuse moderation
  - Ability to opt out of appearing in "trending users" leaderboards
- No privacy controls on review text (could leak sensitive info about kite spots, security, access)

**Fix Approach:**
- Phase 2: Add `profile_visibility` enum (public/private/friends-only) to users table
- Implement soft-delete: mark users as deleted, keep reviews but anonymize author
- Add terms of service stating reviews are moderated and may be featured
- Create admin dashboard to flag/remove reviews for content policy violations
- Implement GDPR right-to-deletion API endpoint

---

## Performance Bottlenecks

### Batch Fetching of Wind Data Is Sequential With Fixed Delays

**Issue:** `src/lib/wind-api.ts` lines 62-71 process spots in batches of 5 with 200ms delay between batches. For 50 spots = 10 batches = 1800ms minimum + network time.

**Files:** `src/lib/wind-api.ts`

**Impact:**
- Total fetch time = 2-3 seconds for homepage load
- Vercel serverless function timeout is 10 seconds; margin is tight if multiple concurrent requests
- Cold start adds another 1-2 seconds
- Next.js revalidate (line 5 in `/api/wind/route.ts`) = 1800 seconds (30 min); if server restarts within window, all users get cache miss

**Fix Approach:**
- Increase batch size to 10-15 (Open-Meteo likely allows it without documented rate limit)
- Reduce delay between batches to 100ms (or remove if not necessary)
- Pre-fetch wind data in background job (Phase 2 with cron trigger)
- Implement incremental streaming: return wind data as each batch completes instead of waiting for all

---

### No Lazy Loading or Pagination on Search Results

**Issue:** `src/components/search/SixMonthResults.tsx` filters and displays 24 opportunities but fetches ALL 6-month opportunities (stored in memory). With 50 spots × 6 months = 300 items, component slices to top 24 without virtualization.

**Files:** `src/components/search/SixMonthResults.tsx`

**Impact:**
- If future phases expand to 500 spots, rendering 300+ items in browser memory becomes slow
- No pagination UI; users can't navigate beyond top 24 results
- Sorting/filtering re-renders all items (line 25-31: filter happens on every state change)

**Fix Approach:**
- Implement cursor-based pagination: load 24 at a time, fetch next 24 on demand
- Use React virtualization library (e.g., react-window) for >100 items
- Memoize filtered results to avoid re-render on unrelated state changes
- Phase 2: Move filtering to server-side database query (Supabase)

---

### QuiverRecommendation Hardcoded to 70kg Reference, Linear Interpolation Only

**Issue:** `src/components/spots/quiver-recommendation.tsx` uses a fixed 70kg reference table (KITE_TABLE_70KG, WING_TABLE_70KG) and scales linearly by weight. No actual wind data validation; just calculates ideal sizes and shows % of daytime hours in each bracket.

**Files:** `src/components/spots/quiver-recommendation.tsx`

**Impact:**
- Recommendation is always "you should own 3 kites": light (14m)/medium (10m)/strong (8m) at 75kg (default preset)
- No distinction between "rare 5 kts days" vs "50% of forecast is 5 kts" — bracket with 0% hours still shows
- If actual data shows zero hours in a bracket, component still recommends a kite for it
- Visibility threshold: a bracket only hides if 0% hours; no "< 10% visibility" filter (mentioned in CLAUDE.md as arbitrary)

**Fix Approach:**
- Add `minVisibilityThreshold` parameter (default 10%, e.g., hide brackets <10% of hours)
- Display "rare" label for <15% brackets instead of always treating equally
- Cross-reference with real user trip logs (Phase 2): "Did anyone actually use a 14m on this day?"
- Allow custom reference weight (currently 70kg hardcoded, input in UI is cosmetic)

---

## Fragile Areas

### Spot ID Conflicts Between Hardcoded and Future Supabase

**Issue:** Spot IDs are slugs like `"valdevaqueros-tarifa"` (string concatenation of name and location). If a user-submitted spot has the same name, ID collision occurs.

**Files:** `src/lib/spots-data.ts` (all spot definitions), `src/lib/spots-db.ts` (just returns KITE_SPOTS)

**Impact:**
- Phase 2 migration: manual spot additions by community will collide with hardcoded IDs
- Reviews and saved favorites reference spot IDs; collision = wrong spot
- No namespace isolation (e.g., `official-valdevaqueros-tarifa` vs `user-submitted-valdevaqueros-tarifa`)

**Fix Approach:**
- Phase 2: Use Supabase UUIDs (auto-generated) instead of slugs
- Provide slug as secondary indexed field for URLs: `/spots/[slug]` looks up by slug → UUID
- Create migration: pre-generate stable UUIDs for all hardcoded spots, keep mapping in code

---

### Community Reviews Tied to Hardcoded Spot IDs with No Versioning

**Issue:** Mock reviews in `src/lib/community-data.ts` (lines 86+) reference spot IDs as strings (e.g., `"spotId: 'valdevaqueros-tarifa'"`). If spot is updated or renamed, references break.

**Files:** `src/lib/community-data.ts`, functions: `getReviewsForSpot()` (line 311), `getReviewsByUser()` (line 315)

**Impact:**
- Review history is lost if a spot is updated (e.g., if "Valdevaqueros" is split into two spots)
- No way to track "this review is about Valdevaqueros pre-2024 update"
- Rating aggregation doesn't account for changing conditions (e.g., reef construction might change water flatness)

**Fix Approach:**
- Phase 2: Add `spot_version` column to reviews table, reference versioned spot snapshots
- When spot is updated, create new version, archive old reviews as "historical"
- Display disclaimer on old reviews: "This review is from before [recent update]"

---

### Wind Scoring Doesn't Account for Seasonal Outliers

**Issue:** `src/lib/scoring.ts` averages last 7 days (line 90-94 in `src/components/spots/spot-detail.tsx`: `recentDays.slice(0, 7)`). If forecast window crosses seasonal boundary (e.g., monsoon onset), early days are unrepresentative.

**Files:** `src/lib/scoring.ts`, `src/components/spots/spot-detail.tsx`

**Impact:**
- Spring forecast (last 7 days May 1-7) may include April's tail (off-season for some spots) — scoring misleads
- Seasonal label doesn't sync with actual forecast window shown
- User sees "Shoulder Season" label but 7-day average wind is off-season quality

**Fix Approach:**
- Segment forecast by season: if window crosses month boundary, score each segment separately
- Display "3 days Prime, 4 days Shoulder" breakdown instead of single label
- Seasonality in scoring (line 254 in `src/lib/scoring.ts`) is separate from 7-day average; reconcile them

---

### Sport Mode Toggle Not Validated Server-Side

**Issue:** `src/components/providers/sport-mode-provider.tsx` stores `sportMode` ("kite" | "wing") in React Context. Client sends it to scoring functions, but API endpoint `/api/wind` doesn't accept sport mode parameter.

**Files:** `src/components/providers/sport-mode-provider.tsx`, `/api/wind`, `/hooks/useWindData.ts`

**Impact:**
- If server-side wind data is ever cached/revalidated, sport mode isn't part of cache key
- Two clients with different sport modes get identical data from API, then rescored client-side
- This is inefficient (duplicate work) and fragile (if logic diverges between server/client, responses differ)

**Fix Approach:**
- Phase 2: Accept `?sport=kite|wing` query param in `/api/wind`, return sport-specific scoring
- Update cache key to include sport mode: `cacheKey = [spotIds, sportMode].join(',')`
- Simplify: sport mode is user preference, not dynamic; fetch once, cache for user session

---

## Missing Critical Features (Phase 2 Blockers)

### No User Preferences or Saved Searches

**Issue:** Search filters in `src/components/search/search-window.tsx` (588 lines) are reset on every page load. No way to save "I always search for beginner spots in Africa, May-June, flat water."

**Files:** `src/components/search/search-window.tsx`, `src/app/deals/` (search results)

**Impact:**
- Users must re-enter filters every visit
- Can't create alert: "Notify me when African flat-water beginner spots have >20 kts forecast in June"
- Analytics can't track "which filters do users most commonly use"

**Fix Approach:**
- Phase 2: Create `user_searches` table in Supabase (user_id, filters_json, created_at)
- Add "Save Search" button → save current filter state
- Add "My Searches" page → recent/favorite searches with one-click re-run
- Implement search-based alerts: "Email me if Dakhla forecast improves to >18 kts"

---

### No Trip Booking or Checkout Flow

**Issue:** Deal cards in `src/app/deals/DealsClient.tsx` (471 lines) show cost estimates but have no "Book This Trip" button. Links only go to spot detail pages.

**Files:** `src/app/deals/DealsClient.tsx`, `src/components/search/search-window.tsx`

**Impact:**
- No path from wind forecast → purchase (flights + hotels)
- Cost estimates (line 42-67 in `DealsClient.tsx`) are dummy calculations (daily rates hardcoded per country), not live pricing
- Phase 3 integration with Amadeus/Booking.com has no design or data flow

**Fix Approach:**
- Phase 3: Design checkout flow with flight + hotel selection, pricing sync, payment
- Add booking preview modal: show selected dates, price breakdown, payment method
- Integrate Amadeus SDK for flight pricing (add to `package.json`)
- Integrate Booking.com API for hotel availability

---

### No Authentication or User Accounts

**Issue:** `src/middleware.ts` is set up for auth but no Supabase integration exists. Phase 2 requires user accounts for saved searches, trip history, reviews, alerts.

**Files:** `src/middleware.ts`, `package.json` (has `@supabase/supabase-js` but unused)

**Impact:**
- Cannot persist user data across devices
- Community reviews are public; no way to flag or moderate user-generated content
- Favorite spots are lost on session end
- Booking history not available for repeat trips

**Fix Approach:**
- Phase 2: Set up Supabase Auth (email/password or OAuth via Google)
- Add `src/lib/supabase-client.ts` for authenticated requests
- Implement login/signup pages in `src/app/auth/`
- Update middleware to check `supabase.auth.getUser()` for protected routes

---

### No Admin Interface for Spot Data Management

**Issue:** Adding/updating spots requires editing `src/lib/spots-data.ts` and redeploying. No moderation workflow for community submissions.

**Files:** `src/lib/spots-data.ts`

**Impact:**
- Spot data updates are slow (code review + deploy cycle)
- Community can't submit new spots; growth limited to founder edits
- Errors in spot data (wrong coordinates, outdated conditions) require code change

**Fix Approach:**
- Phase 2: Create `/admin/spots` interface (Supabase row-level security for admins only)
- Implement spot submission form for community (marked "Pending Review")
- Add moderation UI: approve/reject submissions with comments
- Implement versioning: archive old spot data when conditions change

---

## Test Coverage Gaps

**Issue:** No test files found in codebase (searched for `*.test.ts`, `*.spec.ts`).

**Files:** None

**Impact:**
- Wind scoring algorithm (complex: 6 parameters, multiple thresholds) has no unit tests
- Proximity scoring uses haversine distance; easy to introduce bugs
- Spot filtering/ranking logic (critical path) not covered
- Regression: client sees wrong wind scores due to scoring bug, no early detection

**Fix Approach:**
- Phase 1: Add Jest tests for `src/lib/scoring.ts` (unit tests for each scoring function)
- Test edge cases: empty forecast, extremely high/low wind, extreme latitudes
- Test `src/lib/utils.ts` (cardinal directions, distance calculations)
- Phase 2: Add integration tests for API routes (mock Open-Meteo, verify cache behavior)
- Add component tests for critical UI: search filters, deal cards, quiver recommendation

---

## Known Edge Cases

### Wind Scoring Undefined When Forecast Is Empty

**Issue:** `src/lib/scoring.ts` scoreWind() (line 64-97) returns `{ score: 0, avgSpeedKts: 0, ... }` for empty forecast (line 70-72). Client code doesn't distinguish "no forecast data" from "0 wind speed."

**Files:** `src/lib/scoring.ts`, `src/hooks/useWindData.ts`, components consuming `HourlyWind[]`

**Impact:**
- UI may show a spot as "No Wind" (0 kts, score 0) when forecast is actually missing
- User can't tell if it's a data fetch error or genuinely windless conditions
- Ranking algorithm treats missing data as "worst spot" instead of "unknown"

**Fix Approach:**
- Return `null` or error object instead of zero score when data is missing
- Component must handle three states: loading, error (missing data), success (including zero wind)
- Add "Data unavailable" badge for spots with no forecast

---

### Proximity Scoring Returns 50 If No User Location Provided

**Issue:** `src/lib/scoring.ts` scoreProximity() (line 99-113) returns 50 (neutral score) if `userLocation` is null (line 103). This ties proximity to geolocation permission grant, but users might deny permission for privacy.

**Files:** `src/lib/scoring.ts`, `src/hooks/useGeolocation.ts`

**Impact:**
- If user denies geolocation, all spots get same proximity boost (50)
- Ranking becomes purely wind-based, not user-centric
- No way to manually set "home location" without GPS

**Fix Approach:**
- Add optional `homeLocation` to user profile (Phase 2)
- If geolocation denied but user set home location, use that
- If neither, show disclosure: "Enable geolocation for better recommendations"
- Consider geolocation as optional signal, not required for functionality

---

## Environment Configuration Issues

**Issue:** `.env.example` lists Supabase, Mapbox, and notifications keys (Slack, Pumble) but they are not wired into the application yet.

**Files:** `.env.example`

**Impact:**
- Developers copy `.env.example` → `.env` and fill in values, but app doesn't use them
- Confusion about what's required vs. Phase 2
- No validation that env vars are present at startup (Next.js will fail silently if unused)

**Fix Approach:**
- Phase 2: Add `src/env.ts` with Zod schema validating required env vars at startup
- Remove Phase 2 keys from `.env.example` or mark them `[Phase 2: Add this]`
- Document which env vars are required for each phase in CLAUDE.md

---

## Dependencies at Risk

**Issue:** `package.json` has `@supabase/supabase-js` (^2.99.1) installed but unused in codebase.

**Files:** `package.json`, `src/lib/` (no Supabase imports)

**Impact:**
- Dead code in node_modules (unnecessary bundle size)
- When Supabase is integrated, there's no guarantee version 2.99.1 is compatible with current APIs
- No integration tests to catch version mismatch before Phase 2 ships

**Fix Approach:**
- Phase 2: Immediately upon integrating Supabase, test with current version and update if needed
- Add CI test: Supabase SDK version matches docs
- Document Supabase SDK version in CLAUDE.md

---

*Concerns audit: 2026-04-08*
