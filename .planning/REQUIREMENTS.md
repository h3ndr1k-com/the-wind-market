# Requirements: Kite App — v3.0

**Milestone:** v3.0 — Accounts & Profile Sync
**Opened:** 2026-05-22
**Core Value:** "The best wind for your money" — and now your gear, favorites, and home airport follow you across every device.

---

## v3.0 Thesis

Today (v2.0 close): every profile lives in localStorage, every device starts fresh. Partner enters quiver on his phone → invisible on her laptop. For an unauthenticated beta this is acceptable; for an *invite-able* beta where users are expected to share the app and re-open it on multiple devices, it kills the product loop.

v3.0 ships **magic-link auth + Supabase profile sync**, scoped tight. No Google/Apple OAuth, no password recovery flows, no payment integration. Just: enter email → click magic link → profile follows you everywhere.

The migration plan was pre-written in `src/hooks/useProfile.ts:103–116`. This milestone executes it.

---

## v3 Requirements

Categories: AUTH · DATA · SYNC · MIG · BETA · UX

### Auth (Supabase Auth integration)

- [ ] **AUTH-01**: Supabase Auth project configured with email magic-link provider enabled (Supabase dashboard config; no code)
- [ ] **AUTH-02**: Resend wired as the SMTP provider for auth emails. DKIM + SPF set on `thewindmarket.com` so magic-link emails don't land in spam.
- [ ] **AUTH-03**: New `/login` route. Email-input form + "Send magic link" button. Posts to Supabase Auth `signInWithOtp`. Shows "Check your email" confirmation after submit with resend affordance.
- [ ] **AUTH-04**: New `/auth/callback` route handles the magic-link redirect. Exchanges the token via `exchangeCodeForSession`, sets HTTP-only cookies, redirects to `/profile` on success or `/login?error=...` on failure.
- [ ] **AUTH-05**: Server-side auth helpers in `src/lib/supabase/auth.ts` — `getUserFromCookies()`, `requireUser()` for route handlers. Uses `supabase.auth.getUser()` not `getSession()` (more secure for server contexts).

### Data (profiles table + RLS)

- [ ] **DATA-01**: New Supabase migration `006_profiles.sql` creates the `profiles` table.
- [ ] **DATA-02**: Schema: `user_id` UUID PK (FK → `auth.users`), `email`, `home_airport`, `sport`, `skill_level`, `weight_kg`, `currency`, `wind_speed_unit`, `notifications` JSONB, `favorite_spots` JSONB, `gear` JSONB, `completed_at` TIMESTAMPTZ, `created_at` TIMESTAMPTZ default now(), `updated_at` TIMESTAMPTZ default now() with auto-update trigger.
- [ ] **DATA-03**: RLS enabled on day one. Two policies: `users can select own row` and `users can upsert own row` (both gated by `auth.uid() = user_id`).
- [ ] **DATA-04**: `src/lib/profiles-db.ts` exports `getProfile(userId)`, `upsertProfile(userId, patch)`, `deleteProfile(userId)`. Server-only (uses service role for migration scripts only; otherwise reads via authenticated user's session).

### Sync (useProfile rewrite)

- [ ] **SYNC-01**: `useProfile()` reads from Supabase when an authed session exists, falls back to localStorage when logged out (offline/anonymous browsing still works).
- [ ] **SYNC-02**: `setProfile()` writes to Supabase via `upsertProfile()` when authed; debounced 600ms so rapid edits coalesce into one round-trip. Falls back to localStorage when logged out.
- [ ] **SYNC-03**: Cross-tab + cross-device sync via Supabase Realtime channel on the user's `profiles` row. Falls back to `window.focus` refresh if Realtime is unavailable.
- [ ] **SYNC-04**: Server-side profile read via cookies for SSR hydration on `/profile` and any nav element showing email. Prevents flash of logged-out → logged-in state on hard nav.

### Migration (localStorage → Supabase, one-shot)

- [ ] **MIG-01**: On first authed login (no Supabase profile row exists yet for this `user_id`), detect localStorage profile and UPSERT it into Supabase as the initial row.
- [ ] **MIG-02**: After successful UPSERT, `localStorage.removeItem(STORAGE_KEY)` clears the local cache so subsequent reads come from Supabase. Single-direction migration; no reverse merge.
- [ ] **MIG-03**: Conflict policy when both LS and Supabase already have profiles for this user: **Supabase wins**. Local data is discarded with a one-time toast ("Loaded your account profile — local changes from this device were not migrated"). Documented choice; Supabase is the cross-device source of truth.

### Beta gate integration

- [ ] **BETA-01**: Replace the existing beta password gate (`/gate` page) with a redirect to `/login` for unauthenticated visitors. Magic-link verification IS the beta access.
- [ ] **BETA-02**: When a user logs in for the first time with an email that exists in `beta_signups`, automatically promote them (mark `beta_signups.activated_at = now()`). Email is the join key.
- [ ] **BETA-03**: `BETA_INVITE_ONLY=true` env var: when set, magic-link sends are restricted to emails present in `beta_signups`. Unknown emails see "Not on the beta list — request access?" instead.
- [ ] **BETA-04**: Existing alerts (currently keyed by raw email) keep working. v3.0 does NOT migrate `user_alerts` to `auth.uid()` — that's a future cleanup item to keep the milestone small.

### UX (visible affordances)

- [ ] **UX-01**: Profile page header shows logged-in state — user email + "Sign out" button.
- [ ] **UX-02**: Top nav shows "Sign in" CTA when logged out, replacing the current "Complete your profile" banner. Once logged in, banner is gone.
- [ ] **UX-03**: Magic-link send page shows clear confirmation: "Check your email" + the address it was sent to + resend button with 30s cooldown.
- [ ] **UX-04**: Kill the silent `try {} catch {}` in `useProfile.setProfile` — surface localStorage write failures via a persistent toast so users know if Safari private mode or quota is blocking saves.

---

## v4 Requirements (deferred)

### In-App Booking (BOOK)
- BOOK-01: Real Duffel order creation flow
- BOOK-02: Stripe payment integration with PCI hygiene
- BOOK-03: Order confirmation emails
- BOOK-04: Refund + schedule-change handling

### Hotels (HOTEL)
- HOTEL-01: Hotel lookup per spot
- HOTEL-02: Combined trip cost (flight + hotel) ranking

### Profile Image Upload (AVATAR)
- AVATAR-01: Supabase Storage `avatars` bucket
- AVATAR-02: Client-side crop/resize before upload
- AVATAR-03: `avatar_url` field on profiles

### Alerts → auth.uid() migration (ALERT-MIG)
- Migrate `user_alerts` from raw email to `auth.uid()` keying, re-enable RLS.

---

## Out of Scope (v3.0)

| Feature | Reason |
|---|---|
| Google / Apple OAuth | Magic-link is enough for beta; OAuth adds vendor lock + UX complexity |
| Password authentication | Magic-link IS the recovery flow; no passwords to leak |
| Account recovery / "I lost access" | Magic-link sent to the email IS recovery |
| Multi-device active-session UI | Nice-to-have; not load-bearing for beta |
| Email change flow | Re-send magic-link to the new email handles it |
| Profile image upload | Backlog 999.1, defer to v4 |
| Alerts migration to auth.uid() | Existing email-keyed flow works; defer |
| Real-time presence | YAGNI for beta |
| Account deletion / GDPR data export | Add when first user asks |

---

## Traceability

| Requirement | Phase | Status |
|---|---|---|
| AUTH-01 | 04.1 | Pending |
| AUTH-02 | 04.1 | Pending |
| AUTH-03 | 04.2 | Pending |
| AUTH-04 | 04.2 | Pending |
| AUTH-05 | 04.2 | Pending |
| DATA-01 | 04.1 | Pending |
| DATA-02 | 04.1 | Pending |
| DATA-03 | 04.1 | Pending |
| DATA-04 | 04.1 | Pending |
| SYNC-01 | 04.3 | Pending |
| SYNC-02 | 04.3 | Pending |
| SYNC-03 | 04.3 | Pending |
| SYNC-04 | 04.3 | Pending |
| MIG-01 | 04.3 | Pending |
| MIG-02 | 04.3 | Pending |
| MIG-03 | 04.3 | Pending |
| BETA-01 | 04.4 | Pending |
| BETA-02 | 04.4 | Pending |
| BETA-03 | 04.4 | Pending |
| BETA-04 | 04.4 | Pending |
| UX-01 | 04.2 | Pending |
| UX-02 | 04.2 | Pending |
| UX-03 | 04.2 | Pending |
| UX-04 | 04.4 | Pending |

**Coverage:**
- v3 requirements: 24 total
- Mapped to phases: 24
- Unmapped: 0 ✓

---

*Requirements defined: 2026-05-22*
