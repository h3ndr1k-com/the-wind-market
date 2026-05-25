# External Integrations

**Analysis Date:** 2026-04-08

## APIs & External Services

### Wind Data (Open-Meteo)

**Status:** Fully integrated, production-ready.

**What it does:** Fetches 16-day wind forecasts (speed, direction, gust, temperature, precipitation) for all kite spots globally.

**API Endpoint:** `https://api.open-meteo.com/v1/forecast`

**Implementation:**
- Primary file: `src/lib/wind-api.ts`
- Called by: `src/app/api/wind/route.ts` (server-side) and `src/hooks/useWindData.ts` (client-side)
- Request parameters: latitude, longitude, hourly weather metrics, UTC timezone, 16-day forecast window
- Response type: `OpenMeteoResponse` (defined in `src/types/index.ts`)

**Authentication:** None required - Open-Meteo is free and public.

**Caching:**
- Server-side in-memory cache (`CACHE` Map): 30-minute TTL (`CACHE_TTL = 30 * 60 * 1000`)
- Cache key: sorted comma-delimited spot IDs
- Expires and refreshes after 30 minutes
- Location: `src/lib/wind-api.ts` lines 3-4

**Rate Limiting:**
- Batch requests by 5 spots per batch (line 60 in `wind-api.ts`)
- 200ms delay between batches to be respectful (line 69)
- No hard rate limit enforced (Open-Meteo is generous)

**Data Transformation:**
```typescript
// Function parseResponse converts raw Open-Meteo response to HourlyWind[]
- Wind speed: converted from m/s to knots (m/s * 1.944)
- Wind direction: stored as degrees (0-360)
- Gust speed: converted to knots
- Temperature: rounded to nearest Celsius
- Precipitation: rounded to 1 decimal place (mm)
```

**Error Handling:**
- Try-catch wraps all fetches (line 38-44 in `wind-api.ts`)
- Failed spot forecasts result in empty array instead of crashing entire batch
- Error logged to console with spot name and status code

**ISR (Incremental Static Regeneration):**
- API route has `revalidate = 1800` (30 minutes)
- Allows static caching at Vercel CDN level while keeping data fresh

---

### Supabase (Database & Auth)

**Status:** Partially integrated - structure in place, not yet active in Phase 1.

**What it will do:** Backend-as-a-Service for PostgreSQL database, user authentication, real-time subscriptions, and row-level security.

**Implementation Files:**
- Client setup (placeholder): `src/lib/supabase/client.ts` (lines 1-2: commented out)
- Server setup: `src/lib/supabase/server.ts` (fully implemented, not used)

**Server Client Code:**
```typescript
import { createClient } from "@supabase/supabase-js";

function getEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function createServerClient() {
  return createClient(
    getEnvVar("NEXT_PUBLIC_SUPABASE_URL"),
    getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY")
  );
}
```

**Environment Variables Required:**
- `NEXT_PUBLIC_SUPABASE_URL` - Supabase project URL (currently empty in `.env.example`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` - Supabase anon public key (currently empty in `.env.example`)

**When Phase 2 activates:**
- Database tables: `spots`, `wind_forecasts`, `users`, `reviews`, `activity_feed`
- Auth: Email/password or social login via Supabase Auth
- RLS (Row-Level Security) policies will be needed on all user-facing tables

**Authentication:**
- Will use `supabase.auth.getUser()` for server-side validation (not `getSession()`)
- Middleware ready to check auth before protected routes (see `src/middleware.ts` lines 29-30: placeholder comment)

---

### Mapbox (Maps & Geolocation Visualization)

**Status:** Not yet integrated - Phase 2 planned.

**What it will do:** Interactive maps to show kite spot locations, wind conditions overlays, and destination browsing.

**Environment Variable:** `NEXT_PUBLIC_MAPBOX_TOKEN` (currently empty in `.env.example`)

**Expected Integration Points:**
- Spot detail page to show location and nearby amenities
- Home page map browser to visualize all 25 kite spots
- Real-time wind overlay on maps (future enhancement)

**Current Placeholder:** No code references Mapbox yet. Will require:
- Mapbox GL JS or GL React wrapper
- Token stored in `NEXT_PUBLIC_MAPBOX_TOKEN` (public, safe for client-side)

---

### Amadeus (Flight Search & Booking)

**Status:** Not yet integrated - Phase 3 planned.

**What it will do:** Search and book flights to kite spot destinations.

**Current State:**
- Mock flight data hardcoded: flights typed but not fetched (see `MockFlight` in `src/types/index.ts` lines 72-83)
- Mock hotels have `bookingUrl: "#"` placeholder
- Booking endpoints do not exist yet

**Implementation Will Require:**
- API credentials: Amadeus client ID + secret (Phase 3 environment setup)
- Server-side API route: `/api/flights` to proxy Amadeus calls (rate limiting needed)
- Search parameters: origin airport, destination airport, departure date, return date, passenger count

---

### Booking.com (Hotel Search & Booking)

**Status:** Not yet integrated - Phase 3 planned.

**What it will do:** Search and book hotels near kite spots.

**Current State:**
- Mock hotel data hardcoded in `src/lib/hotels-data.ts` (209 lines, 32 mock hotels across 8 locations)
- Hotels displayed on location pages but `bookingUrl: "#"` is a placeholder
- No actual Booking.com API calls

**Implementation Will Require:**
- Booking.com Partner API credentials
- Server-side API route: `/api/hotels` to proxy requests
- Search parameters: location, check-in date, check-out date, number of guests
- Response filtering by price, rating, distance to kite spot

---

## Data Storage

**Databases:**

Currently: Local, hardcoded data only (Phase 1)
- Spot data: `src/lib/spots-data.ts` (768 lines, 25 kite spots with static info)
- Hotel data: `src/lib/hotels-data.ts` (209 lines, mock hotels per location)
- Community data: `src/lib/community-data.ts` (327 lines, mock users, reviews, activity feed)

Future (Phase 2):
- PostgreSQL via Supabase
- Tables: `spots`, `wind_forecasts`, `users`, `reviews`, `activity_feed`, `hotels` (for partner-synced inventory)

**File Storage:**

Currently: External image URLs only
- Remote images from Unsplash (`images.unsplash.com`) configured in `next.config.ts`
- Images optimized automatically by Next.js Image component

Future (Phase 2+):
- User profile pictures: Supabase Storage or cloud CDN
- Spot photos: Supabase Storage or CloudFront

**Caching:**

In-Memory:
- Open-Meteo wind data cached for 30 minutes in `src/lib/wind-api.ts`

CDN (Vercel):
- API route `/api/wind` has ISR with 30-minute revalidation (`src/app/api/wind/route.ts` line 5)
- All static pages cached at edge

Browser:
- Geolocation cached in `sessionStorage` (not persistent) in `src/hooks/useGeolocation.ts`

---

## Authentication & Identity

**Current Status:** None required for Phase 1 (read-only public app).

**Infrastructure in place (not active):**
- Supabase Auth configured but disabled
- Middleware default-deny pattern ready: `src/middleware.ts` has `PUBLIC_ROUTES` whitelist
- All current pages are public: `/`, `/spots/*`, `/locations/*`, `/community`, `/deals`, `/api/wind`

**Phase 2 Implementation:**
- Email/password signup via Supabase
- OAuth integration (Google, GitHub) via Supabase
- Session management with Next.js middleware validation
- Protected routes: user account, saved trips, reviews (to be added)

---

## Monitoring & Observability

**Error Tracking:** None detected in code.

**Logging:**
- Console.error in `src/lib/wind-api.ts` (lines 19, 42) logs API failures and spot fetch errors
- Console.error in `src/app/api/wind/route.ts` (line 19) logs catch-all endpoint errors
- No structured logging service (Sentry, LogRocket, etc.) integrated

**Recommendations for Phase 2+:**
- Add Sentry for error tracking in production
- Implement structured logging (winston, pino) for cloud storage analysis
- Monitor API quota usage for Open-Meteo

---

## CI/CD & Deployment

**Hosting:** Vercel

**Deployment:**
- Automatic on git push to main branch (Vercel connected to GitHub)
- Next.js app auto-deploys as serverless functions
- ISR enabled on `/api/wind` endpoint (30-min revalidate)

**CI Pipeline:** Not configured yet (Phase 2 task - add pre-deployment checks)

**Current Setup:**
- No pre-commit hooks enforced
- No GitHub Actions workflow
- Vercel handles build, test on deploy available but not configured

---

## Environment Configuration

**Required env vars for Phase 1:** None (all integrations are free/public or stubbed)

**Required for Phase 2+:**
```
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJxx...
NEXT_PUBLIC_MAPBOX_TOKEN=pk.eyxx...
SLACK_BOT_TOKEN=xoxb-...
SLACK_TEAM_ID=T0G9PQBBK
PUMBLE_WEBHOOK_URL=https://api.pumble.com/workspaces/...
```

**Required for Phase 3 (Booking):**
```
AMADEUS_CLIENT_ID=xxx
AMADEUS_CLIENT_SECRET=xxx
BOOKING_PARTNER_API_KEY=xxx
```

**Secrets location:**
- Development: `.env.local` (git-ignored)
- Production: Vercel Environment Variables dashboard
- Service accounts: `credentials.json` (Google service account, git-ignored)
- OAuth tokens: `token.json` (auto-generated, git-ignored)

---

## Webhooks & Callbacks

**Incoming:** None currently configured.

**Outgoing (planned):**
- Slack notifications for user signups (Phase 2)
- Pumble notifications for trip bookings (Phase 3)

**Implementation Files:**
- Slack config referenced in `.env.example` lines 15-16 (not wired into any endpoints yet)
- Pumble webhook referenced in `.env.example` line 17 (placeholder)

---

## API Rate Limits & Quotas

**Open-Meteo:**
- No hard rate limit enforced
- Free tier allows unlimited requests
- Custom throttling: 5 spots per batch, 200ms delay between batches (self-imposed courtesy)

**Supabase (Phase 2+):**
- Free tier: 2M monthly requests, 1GB storage
- Auth: Up to 50,000 users in free tier

**Amadeus (Phase 3):**
- Sandbox: 2 test credentials per account, limited results
- Production: TBD based on booking volume

**Booking.com (Phase 3):**
- Partner API: Rate limits depend on agreement (typically 10-20 requests/second)

---

## Integration Security Checklist

**Current State (Phase 1):**
- All integrations read-only (no user data modified)
- No API keys in code (Open-Meteo is free/public)
- CORS configured correctly for browser requests to `/api/wind`

**Phase 2+ Before Launch:**
- Enable RLS on all Supabase tables
- Never expose `service_role` key to client
- Use only `NEXT_PUBLIC_` prefix for public keys
- Implement rate limiting on `/api` endpoints
- Add input validation (Zod schemas) on all POST/PUT endpoints
- Sign all outgoing webhook requests (Slack, Pumble)

---

*Integration audit: 2026-04-08*

---

### Supabase Auth (Magic-link via Resend) — v3.0

**Status:** Pending dashboard configuration (Phase 04.1-02 human checkpoint)

**What it does:** Email magic-link authentication. No passwords — the link is the credential and the recovery path.

**Dashboard config checklist** (Supabase Dashboard → Auth):

1. **Auth → Providers → Email**
   - Enable email provider → ON
   - Confirm email → ON
   - Secure email change → ON
   - Enable email signup → ON (`signInWithOtp` creates users implicitly)

2. **Auth → SMTP Settings**
   - Enable custom SMTP → ON
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: paste current `RESEND_API_KEY` value (same key used for alerts — do NOT generate a new one)
   - Sender email: `noreply@thewindmarket.com`
   - Sender name: `The Wind Market`

3. **Auth → URL Configuration**
   - Site URL: `https://thewindmarket.com`
   - Redirect URLs (add both):
     - `https://thewindmarket.com/auth/callback`
     - `http://localhost:3000/auth/callback`

4. **Auth → Email Templates → Magic Link**
   - Subject: `Sign in to The Wind Market`
   - Default body is fine for v3.0

**DNS verification (Resend Domains → `thewindmarket.com`):**

These records may already exist from alerts setup — verify:

```
dig +short TXT resend._domainkey.thewindmarket.com
dig +short TXT thewindmarket.com   # SPF should include "include:_spf.resend.com"
```

If missing: add TXT records at your DNS host (Vercel/Cloudflare) and re-run Resend's "Verify" button. Propagation can take hours — do this first.

**Smoke-test delivery:**

1. Supabase Dashboard → Auth → Users → Invite user → `Hdky@pm.me`
2. Expect inbox delivery in <30s (not spam)
3. Click link → will 404 at `/auth/callback` (phase 04.2 builds the handler — this is expected). Success = email arrives + redirect URL is correct.

**Env vars:** No new app-side vars. Config lives in the Supabase Dashboard. Existing `RESEND_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` cover all paths.

**Important:** If you rotate `RESEND_API_KEY` in `.env`, you must ALSO update the SMTP password in Supabase Dashboard → Auth → SMTP Settings. No automatic sync.

**Rate limits:** Supabase enforces 1 magic-link per email per 60s (free tier). Phase 04.2 adds a 30s client-side resend cooldown (UX-03).
