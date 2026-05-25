# Technology Stack

**Analysis Date:** 2026-04-08

## Languages

**Primary:**
- TypeScript 5.x - Used for all source code, configuration, and build tools. Strict mode enabled.
- React 19.2.3 - UI component library, used for all user interfaces
- JavaScript - Next.js configuration, build scripts

**Secondary:**
- CSS - Tailwind CSS 4.0 for styling; PostCSS for processing

## Runtime

**Environment:**
- Node.js 20.x (inferred from tsconfig `@types/node`)
- Deployed on Vercel

**Package Manager:**
- npm (v8+)
- Lockfile: `package-lock.json` present

## Frameworks

**Core:**
- Next.js 16.1.6 - Full-stack framework with App Router, API routes, static generation
- React 19.2.3 - UI library
- Tailwind CSS 4.0 - Utility-first CSS framework with PostCSS plugin

**UI Components:**
- react-day-picker 9.13.2 - Date picker component for trip planning (used in search window)
- date-fns 4.1.0 - Date parsing and formatting utilities

**Build & CSS:**
- @tailwindcss/postcss 4.0 - Tailwind PostCSS plugin for CSS transformation
- lightningcss 1.32.0 - Lightning CSS parser for Next.js build optimization
- postcss - CSS post-processor (configured in `postcss.config.js`)

**Development & Linting:**
- ESLint 9.x - Code linting with Next.js-specific rules
- eslint-config-next 16.1.6 - Next.js ESLint configuration (includes Core Web Vitals, TypeScript)
- TypeScript 5.x - Static type checking

## Key Dependencies

**Critical:**
- @supabase/supabase-js 2.99.1 - Supabase client for database and auth (Phase 2, partially integrated)
  - Migrations: 001 user_alerts, 002 beta_signups, 003 flight_price_cache, 004 wind_forecast_cache, 005 flight_price_history, **006 profiles** (v3.0 — magic-link profile sync, RLS day-one, shared `set_updated_at()` trigger)
- zod 4.3.6 - Schema validation for runtime data validation

**UI & Date Handling:**
- date-fns 4.1.0 - Date utilities for forecast grouping and formatting
- react-day-picker 9.13.2 - Calendar widget for flexible date selection

**Build & Runtime Optimization:**
- lightningcss 1.32.0 - CSS parsing and optimization during Next.js build
- next 16.1.6 - Framework includes built-in optimizations for images, code splitting, ISR

## Configuration Files

**Build & Runtime:**
- `tsconfig.json` - TypeScript compiler settings
  - Target: ES2017
  - Strict mode enabled
  - Module resolution: bundler
  - Path alias: `@/*` maps to `./src/*`
  - Incremental builds enabled
  - Includes Next.js plugin for app router type generation

- `next.config.ts` - Next.js configuration
  - Enables remote image optimization from Unsplash (`images.unsplash.com`)
  - Written in TypeScript

- `postcss.config.js` - PostCSS configuration
  - Uses `@tailwindcss/postcss` plugin for Tailwind CSS 4 support

- `eslint.config.mjs` - ESLint configuration (new flat config format)
  - Extends `eslint-config-next/core-web-vitals` (performance, accessibility, best practices)
  - Extends `eslint-config-next/typescript` (TypeScript-specific rules)
  - Custom ignore patterns override defaults

**Packaging:**
- `package.json` - Node.js dependency manifest
  - Scripts: `dev` (webpack), `build`, `start`, `lint`

## Scripts & Commands

**Development:**
```bash
npm run dev        # Start dev server with webpack (faster rebuilds)
npm run build      # Production build
npm run start      # Start production server
npm run lint       # Run ESLint
```

**Notes on build process:**
- `next dev --webpack` uses webpack bundler instead of Turbopack for faster local development
- Next.js handles TypeScript compilation automatically
- CSS is processed through PostCSS + Tailwind CSS at build time

## Environment Variables

**Required (Phase 1):**
- None required for Phase 1 (all wind data is free, no auth)

**Future (Phase 2+):**
- `NEXT_PUBLIC_SUPABASE_URL` - Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` - Supabase public anon key
- `NEXT_PUBLIC_MAPBOX_TOKEN` - Mapbox API token (Phase 2, not yet integrated)
- `SLACK_BOT_TOKEN` - Slack integration token (deployment notifications)
- `SLACK_TEAM_ID` - Slack workspace ID
- `PUMBLE_WEBHOOK_URL` - Pumble webhook for notifications

**Credentials (gitignored):**
- `.env.local` - Local environment overrides
- `credentials.json` - Google service account key (cloud integrations)
- `token.json` - Google OAuth token (auto-generated during auth flow)

See `.env.example` for template.

## Type Safety & Validation

**TypeScript:**
- Strict mode enabled globally
- Path alias `@/*` provides clean imports throughout codebase
- Incremental compilation enabled for faster rebuilds

**Runtime Validation:**
- Zod 4.3.6 available but not heavily used in Phase 1
- No input validation currently enforced (Phase 2+ task)

## Platform Requirements

**Development:**
- Node.js 20.x
- npm or yarn
- git

**Production:**
- Vercel platform (handles Node.js runtime, SSL, CDN)
- No database required for Phase 1
- Open-Meteo API (free, no credentials needed)

---

*Stack analysis: 2026-04-08*
