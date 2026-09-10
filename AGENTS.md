# AGENTS.md

## Cursor Cloud specific instructions

### What this is

`kite-app` ("The Wind Market") is a single **Next.js 16 (App Router) full-stack app** — frontend, API routes, and middleware in one process. There is no separate backend service. The core product ranks kitesurfing destinations by **wind quality × flight price**. Offline data-pipeline scripts under `scripts/*.py` / `scripts/*.mjs` are authoring tools, not runtime services.

- Node **22**, package manager **npm** (`package-lock.json`). The startup update script runs `npm install`.
- Standard commands live in `package.json` `scripts` and `.github/workflows/ci.yml`; use those as the source of truth.

### Running (dev)

- `npm run dev` starts Next.js (webpack) on **http://localhost:3000**. A `predev` hook runs `fix:icons` first — this is normal.
- Lint: `npm run lint` · Typecheck: `npx tsc --noEmit` · Unit tests: `npm test` (Vitest). These four plus `npm run build` are exactly what CI runs.

### Zero-config graceful degradation (important)

The app boots and serves all **public/discovery** pages with **no env vars** — this is the maintainer-supported default and what CI uses. Real wind data comes from **Open-Meteo** (free, no key, needs outbound internet); flight prices fall back to **realistic mock/estimated fares** when `DUFFEL_ACCESS_TOKEN` is unset. Public pages: `/`, `/deals`, `/spots`, `/wind`, `/destinations/*`, `/community` (reads), `/blog`.

### Supabase-backed features are OPTIONAL and off by default

Auth/login, `/profile`, favorites, community **writes** (reviews/riders/trips), messaging, and alerts require **Supabase**, which is **not configured** in this environment. Expected consequences when Supabase env vars are absent — these are NOT environment breakage:

- Gated routes (e.g. `/profile`, `/api/destinations`) return **500** instead of redirecting (`src/middleware.ts` constructs the Supabase client before any auth check).
- The top-nav auth check (`/api/auth/me`) and the "Spot Reviews" fetch on destination pages log dev-only errors / flash a Next.js error overlay. Harmless; dismiss with the overlay's X or Escape.

To enable these features, set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` and apply `supabase/migrations/*.sql` to that project. `BYPASS_AUTH=true` skips the middleware auth decision but still requires valid Supabase env (the client is built before the bypass check). Magic-link sign-up additionally needs `RESEND_API_KEY`. All env vars are documented in `.env.example`; put them in `.env.local` (gitignored).

### Trending cache (homepage)

`GET /api/trending` ranks worldwide fly-to spots (≥4★) from cached wind data. The ranked card list is cached **~24h per sport** in server memory (`src/lib/trending-cache.ts`, `TRENDING_CACHE_TTL_MS`) and advertised via `Cache-Control: public, max-age=86400`. The client also keeps a sessionStorage copy so sport toggles and back-navigation skip repeat fetches. Wind L2 (`wind_forecast_cache`, 3h TTL) is separate — trending cache avoids re-ranking hundreds of spots on every homepage load.

### E2E tests (not in CI)

`npm run test:e2e` (Playwright) is **not** part of CI. It needs a browser: `npx playwright install chromium` (cached in the VM snapshot after first install; not in the update script). It reuses an already-running dev server on `127.0.0.1:3000`. As of this setup, 6/8 specs pass; the 2 `discovery.spec.ts` "fills immediately with estimated fares" specs fail independently of environment setup.
