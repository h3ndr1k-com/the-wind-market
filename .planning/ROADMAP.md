# ROADMAP: Kite App

**Current milestone:** v3.0 — Accounts & Profile Sync
**Core value:** "The best wind for your money."

---

## Milestones

- ✅ **v1.0 Flight Price Integration** — Phases 02.1–02.7 (shipped 2026-05-19)
- ✅ **v2.0 Destinations & Honest Trip Planning** — Phases 03.1–03.6 (shipped 2026-05-21)
- 🚧 **v3.0 Accounts & Profile Sync** — Phases 04.1–04.4 (opened 2026-05-22)

---

## Phases

<details>
<summary>✅ v1.0 Flight Price Integration (Phases 02.1–02.7) — SHIPPED 2026-05-19</summary>

Full archive: [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)

</details>

<details>
<summary>✅ v2.0 Destinations & Honest Trip Planning (Phases 03.1–03.6) — SHIPPED 2026-05-21</summary>

- [x] 03.1 Destination data model — 416 spots → 284 destinations, view-model helpers
- [x] 03.2 Transfer field + IATA audit — 18 spots rerouted, "+1h ferry" badge
- [x] 03.3 Destination card on /deals — one Aruba card, wind-value sort fix
- [x] 03.4 Destination Detail page — `/destinations/[id]` route + wind-direction recommender
- [x] 03.5 Server-side ranking — `GET /api/destinations` + Supabase wind cache + `useDeals()` hook
- [x] 03.6 Price history + deal detection — `flight_price_history`, 90-day rolling median, 20% rank boost

Full archive: [.planning/milestones/v2.0-ROADMAP.md](milestones/v2.0-ROADMAP.md)

</details>

---

## ▶ v3.0 — Accounts & Profile Sync

Magic-link auth + Supabase profile sync. Cross-device profile persistence before public beta. Replaces today's localStorage-only profile system so a user's gear, favorites, and home airport follow them across phone + laptop. Magic-link verification also replaces the beta password gate.

**Status:** planning
**Phases:** 4 (04.1 – 04.4)
**Plans:** 7 total
**Requirements:** 24 (AUTH · DATA · SYNC · MIG · BETA · UX)
**Effort:** ~1-2 days

### Phase 04.1 — Supabase Auth + profiles table

**Goal:** Database foundation. Migration creates `profiles` table with RLS day-one. Supabase Auth configured for magic-link via Resend SMTP. No UI yet — just the substrate downstream phases build on.

**Requirements covered:** AUTH-01, AUTH-02, DATA-01, DATA-02, DATA-03, DATA-04

**Plans:** 2
- [ ] 04.1-01 Supabase migration `006_profiles.sql` + RLS policies
- [ ] 04.1-02 `src/lib/profiles-db.ts` helpers + Supabase Auth dashboard config (magic-link + Resend SMTP + DKIM/SPF)

**Deliverables:**
- `supabase/migrations/006_profiles.sql` — `profiles` table, indexes, RLS, auto-`updated_at` trigger
- `src/lib/profiles-db.ts` — `getProfile`, `upsertProfile`, `deleteProfile` (server-side)
- Supabase dashboard: Auth → Email → magic-link enabled, SMTP pointed at Resend
- DNS: DKIM + SPF TXT records on `thewindmarket.com` for Resend

**Success criteria:**
- `supabase db push` applies cleanly in dev + prod
- `psql` SELECT on `profiles` from a non-owner session returns 0 rows (RLS works)
- Manual magic-link test from Supabase dashboard delivers to inbox in <30s

**Dependencies:** None (foundational)

**Risks:**
- DKIM/SPF setup is DNS — propagation can take hours. Mitigation: do this first; downstream phases don't block on it.

---

### Phase 04.2 — Magic-link UI + auth state

**Goal:** Visible login. `/login` route sends magic links; `/auth/callback` exchanges the token for a session; nav shows auth state. Profile page renders email + sign-out. No profile sync yet — phase 04.3 wires that.

**Requirements covered:** AUTH-03, AUTH-04, AUTH-05, UX-01, UX-02, UX-03

**Plans:** 2
- [ ] 04.2-01 `/login` route + `/auth/callback` route + server-side auth helpers
- [ ] 04.2-02 Nav auth state (Sign in CTA / Sign out) + profile page header

**Deliverables:**
- `src/app/login/page.tsx` + `LoginClient.tsx` — email-input form, "Send magic link" CTA, "Check your email" confirmation with 30s resend cooldown
- `src/app/auth/callback/route.ts` — Route handler that exchanges the OTP code for a session, sets cookies, redirects
- `src/lib/supabase/auth.ts` — `getUserFromCookies()`, `requireUser()` server helpers (uses `auth.getUser()`, not `getSession()`)
- TopNav + bottom nav: "Sign in" CTA when logged out; logged-in indicator when authed
- Profile page header: email + Sign out button (next to existing Save button)

**Success criteria:**
- Submitting an email at `/login` sends a magic-link via Resend; click → land on `/profile` logged in
- Failed/expired magic links land on `/login?error=...` with a usable error message
- Sign out clears cookies + LS profile cache + redirects to `/`

**Dependencies:** Phase 04.1

**Risks:**
- Magic-link email lands in spam during first deliveries (no sender reputation yet). Mitigation: warm-up the from-address with internal sends before broad use.

---

### Phase 04.3 — useProfile rewrite + localStorage migration

**Goal:** The actual sync layer. `useProfile()` reads Supabase when authed, falls back to LS when not. Writes are debounced + dual-targeted. First-time login auto-migrates the local profile to Supabase. Cross-tab sync via Realtime.

**Requirements covered:** SYNC-01, SYNC-02, SYNC-03, SYNC-04, MIG-01, MIG-02, MIG-03

**Plans:** 2
- [ ] 04.3-01 `useProfile` rewrite: Supabase reads + writes (debounced 600ms) + Realtime + LS fallback
- [ ] 04.3-02 One-shot localStorage → Supabase migration on first authed login (+ conflict policy)

**Deliverables:**
- `src/hooks/useProfile.ts` rewritten: branches on session presence, reads/writes via `profiles-db.ts` when authed
- 600ms debounce on writes to coalesce rapid edits into one Supabase round-trip
- Supabase Realtime subscription on `profiles` row for cross-tab/device sync; falls back to `window.focus` refresh on Realtime failure
- SSR profile hydration via cookies — `/profile` server component reads user + profile, hydrates the client without flash
- On-first-authed-login migration: detect LS profile, UPSERT to Supabase, clear LS, show one-time "Loaded your account profile" toast
- Conflict policy: Supabase wins; LS data discarded with explicit toast

**Success criteria:**
- Edit profile on Device A → reload Device B → changes appear within 5s
- Sign out → LS becomes the source of truth again (anonymous browsing intact)
- New user with prior LS profile → first login auto-migrates without data loss
- Existing Supabase user with stale LS profile → toast informs them; LS data discarded

**Dependencies:** Phase 04.2

**Risks:**
- Debouncing race with sign-out: a 600ms in-flight write could land after the user signed out. Mitigation: abort pending writes on sign-out.
- Realtime quota on Supabase free tier (200 concurrent connections). Mitigation: only subscribe to the user's own row; tear down on tab close.

---

### Phase 04.4 — Beta gate integration + save-error surfacing

**Goal:** Replace the password gate with magic-link verification. Merge known `beta_signups` rows by email on first login. Add an invite-only mode. Kill the silent `try {} catch {}` in setProfile so write failures actually surface.

**Requirements covered:** BETA-01, BETA-02, BETA-03, BETA-04, UX-04

**Plans:** 1
- [ ] 04.4-01 Beta gate replacement + beta_signups merge + invite-only mode + save-error toast

**Deliverables:**
- `src/proxy.ts` (or middleware) — unauthenticated visitors redirected to `/login` instead of `/gate`
- `src/app/gate` page removed (or stub redirects to `/login`)
- On first magic-link success: if `beta_signups` row exists for this email, set `activated_at = now()` (one-time merge)
- `BETA_INVITE_ONLY` env var — when `true`, magic-link send rejects emails not present in `beta_signups` with friendly "Request access" message
- `useProfile.setProfile` write failures (LS quota, Safari private mode) surface a persistent toast instead of silent swallow
- Documentation: update `kite-app/.env.example` with new auth + beta vars

**Success criteria:**
- Logged-out user hits any beta-gated page → redirected to `/login`
- User on the `beta_signups` list logs in once → `activated_at` populated
- With `BETA_INVITE_ONLY=true`, unknown email at `/login` sees "Not on beta — request access" instead of getting a magic link
- Manually fill localStorage past quota → toast surfaces save failure on next setProfile

**Dependencies:** Phase 04.3 (uses `useProfile` rewrite)

**Risks:**
- Existing alerts keyed by raw email keep working (BETA-04) but are not yet migrated to `auth.uid()`. This is intentional — a future ALERT-MIG phase. Document the seam.

---



---

## Backlog

Parking lot for ideas that aren't ready for the active sequence. Numbered
999.x so they sit outside the normal flow. Promote with `/gsd-review-backlog`.

### Phase 999.1: Profile image upload (avatar) (SHIPPED)

**Goal:** Let users upload a profile picture via Supabase Storage.
**Status:** Done. Client crops to 256×256 JPEG@0.85; `/api/profile/save`
uploads via service role to the `avatars` bucket with a 256KB server-side cap.

### Phase 999.2: Best Price sort by discount % (BACKLOG)

**Goal:** Sort by (median − current) / median discount once price history has enough data. Backlog 999.3 is the prerequisite.
**Requirements:** RANK-02 extension, RANK-05 extension

### Phase 999.3: Self-collected flight price history (BACKLOG)

**Goal:** Rolling 30/90-day median per route from `flight_price_history`. Foundation shipped in v2.0 Phase 03.6; needs 1–3 months of traffic before medians are meaningful.
**Requirements:** TBD

### Phase 999.4: Email magic-link auth for alerts (BACKLOG)

**Goal:** Supabase Auth magic-link so alerts are keyed by `auth.uid()` not unverified email.
**Requirements:** TBD

### Phase 999.5: Original spot photos via Google Places API (BACKLOG)

**Goal:** Replace Wikipedia-fallback images with actual kite-spot photos.
**Requirements:** TBD

### Phase 999.6: v1.0 + v2.0 tech-debt cleanup (BACKLOG)

**Remaining items:**
- DealsClient migration to `useDeals()` hook (hook + endpoint ready; client still on old stack)
- vercel.json cron entries for `warm-wind`
- `supabase db push` for migrations 004 + 005
- OSM `usableDirections` scrape data → wires the direction recommender
- `audit:secrets` CI tripwire
- LAUNCH-SANITY runbook for Duffel cutover

### Phase 999.7: Mobile distribution investigation (BACKLOG)

**Goal:** Evaluate PWA → Capacitor → React Native path once post-launch signal clarifies whether users want a native app. Decision criterion: >5% of regular users installing the web app as a home-screen PWA. Defer build until PMF signals demand.
**Requirements:** TBD

### Phase 999.8: Reduce middleware auth latency (BACKLOG)

**Goal:** `src/middleware.ts` calls `supabase.auth.getUser()` on every matched request — a network round-trip to Supabase Auth per navigation/asset. Unavoidable while `BETA_INVITE_ONLY=true` (every route is gated). When the beta opens up, skip `getUser()` for clearly-public routes, or verify the JWT locally, to cut per-request latency. Performance, not correctness. (From 2026-05-28 code review.)
**Requirements:** TBD

### Phase 999.9: DRY the profile save path (BACKLOG)

**Goal:** `useProfile.scheduleSave` and `saveNow` share ~40 lines of near-identical POST-to-`/api/profile/save` + 401/ok/error handling. Extract a shared `postProfileSave(body)` helper. Deliberately deferred — the save path was just stabilized after a multi-day bug; refactor only once it's been stable a while. (From 2026-05-28 code review.)
**Requirements:** TBD
