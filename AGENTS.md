# AGENTS.md

## Cursor Cloud specific instructions

### What this is

`kite-app` ("The Wind Market") is a single **Next.js 16 (App Router) full-stack app** — frontend, API routes, and `src/proxy.ts` in one process. There is no separate backend service. The core product ranks kitesurfing destinations by **wind quality × flight price**. Offline data-pipeline scripts under `scripts/*.py` / `scripts/*.mjs` are authoring tools, not runtime services.

- Node **22**, package manager **npm** (`package-lock.json`). The startup update script runs `npm install`.
- Standard commands live in `package.json` `scripts` and `.github/workflows/ci.yml`; use those as the source of truth.

### Running (dev)

- `npm run dev` starts Next.js (webpack) on **http://localhost:3000**. A `predev` hook runs `fix:icons` first — this is normal.
- Lint: `npm run lint` · Typecheck: `npx tsc --noEmit` · Unit tests: `npm test` (Vitest). The `validate` CI job runs those plus `npm run build`. A second `e2e` job runs Playwright against Chromium.

### Zero-config graceful degradation (important)

The app boots and serves all **public/discovery** pages with **no env vars** — this is the maintainer-supported default and what CI uses. Real wind data comes from **Open-Meteo** (free, no key, needs outbound internet); flight prices fall back to **realistic mock/estimated fares** when `DUFFEL_ACCESS_TOKEN` is unset. Public pages: `/`, `/deals`, `/spots`, `/wind`, `/destinations/*`, `/community` (reads), `/blog`.

### Supabase-backed features are OPTIONAL and off by default

Auth/login, `/profile`, favorites, community **writes** (reviews/riders/trips), messaging, and alerts require **Supabase**, which is **not configured** in this environment. Expected consequences when Supabase env vars are absent — these are NOT environment breakage:

- Gated routes (e.g. `/profile`, `/api/destinations`) return **500** instead of redirecting (`src/proxy.ts` constructs the Supabase client before any auth check).
- The top-nav auth check (`/api/auth/me`) and the "Spot Reviews" fetch on destination pages log dev-only errors / flash a Next.js error overlay. Harmless; dismiss with the overlay's X or Escape.

To enable these features, set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` and apply `supabase/migrations/*.sql` to that project. `BYPASS_AUTH=true` skips the proxy auth decision but still requires valid Supabase env (the client is built before the bypass check). Magic-link sign-up additionally needs `RESEND_API_KEY`. All env vars are documented in `.env.example`; put them in `.env.local` (gitignored).

### Trending cache (homepage)

Homepage Trending is a **persisted 3-day rideable scan**, not monthly climatology. `scripts/refresh-trending.mjs` (GitHub Action every 3 days) ranks fly-to spots from L2 wind (`wind_forecast_cache`) using onshore/side-shore hours only, then upserts `trending_snapshot`. `GET /api/trending` and the homepage SSR that table — they do not fan out to Open-Meteo. Cards hold until the next successful scan. Wind copy is the **min–max of rideable hours** in that window (not Historical avg, not a single 3-day average). With no Supabase env the row is empty (honest), not a historical stand-in.

### E2E tests

`npm run test:e2e` (Playwright) runs in CI on Chromium with failure artifacts (`playwright-report`, `test-results`). Locally it needs a browser: `npx playwright install chromium` (cached in the VM snapshot after first install; not in the update script). When `CI` is unset it reuses an already-running dev server on `127.0.0.1:3000`.
