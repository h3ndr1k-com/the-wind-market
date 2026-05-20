# ROADMAP: Kite App

**Current milestone:** v2.0 — (define with `/gsd:new-milestone`)
**Core value:** "The best wind for your money."

---

## Milestones

- ✅ **v1.0 Flight Price Integration** — Phases 02.1–02.7 (shipped 2026-05-19)
- 📋 **v2.0 TBD** — (start with `/gsd:new-milestone`)

---

## Phases

<details>
<summary>✅ v1.0 Flight Price Integration (Phases 02.1–02.7) — SHIPPED 2026-05-19</summary>

### Phase 02.1 — Server Foundation ✓

- [x] 02.1-01 Types + rate limiter
- [x] 02.1-02 Middleware allowlist + Zod on wind route + .env.example
- [x] 02.1-03 Kiwi Tequila wrapper + GET /api/flights/price

### Phase 02.2 — Client Hooks & Atomic Component ✓ (retro-verified)

- [x] 02.2-01 useOriginAirport + useFlightPrice hooks + FlightPriceChip

### Phase 02.3 — UI Integration & Combined Scoring ✓ (retro-verified)

- [x] 02.3-01 IATA audit + combinedScore (shipped ad-hoc in 1cd6274; combinedScore later renamed to calculateWindValueScore)
- [x] 02.3-02 SearchWindow origin field + HomeClient + SpotCard + RoiLeaderboard
- [x] 02.3-03 DealsClient real prices + By Value sort + OBS-02/03
- [x] 02.3-04 SpotDetail flights section + Skyscanner Book CTA + price/kiteable-hour

### Phase 02.4 — Hardening & Pre-Public Launch (mixed) ✓

- [~] 02.4-01 Secret hygiene + env docs (Partial — Sentry compensates; audit:secrets script never built)
- [~] 02.4-02 "from approx." + demo + kiwi.com cleanup (Partial — kiwi.com leftover in 2 files)
- [x] 02.4-03 PriceRegistry + bestPrice sort fix (shipped 2026-05-19 at milestone close)
- [~] 02.4-04 Production Duffel + LAUNCH-01 runbook (Partial — prod live, runbook never written)

### Phase 02.5 — Documentation Alignment (dropped)

Empty; never executed. Closed as superseded by retroactive paperwork backfill at v1.0 close.

### Phase 02.6 — UI Fixes (dropped — superseded)

PLAN + CONTEXT only; no code shipped. Card-lift intent (UI-POLISH-01) addressed by unrelated dark-blue redesign. Other fixes never landed — closed as superseded for v1.0.

### Phase 02.7 — Nav, Favorites & Unified Deal Card ✓ (retro-verified)

- [x] 02.7-01 Destinations → Favorites rename + Save button + /favorites route
- [x] 02.7-02 Unified SpotDealCard + country-flag utility + spot-card.tsx deletion

Full archive: [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)

</details>

---

## ▶ v2.0 — TBD

Start next milestone planning:

```
/gsd:new-milestone
```

---

## Backlog

Parking lot for ideas that aren't ready for the active sequence. Numbered
999.x so they sit outside the normal flow. Promote with `/gsd-review-backlog`.

### Phase 999.1: Profile image upload (avatar) (BACKLOG)

**Goal:** Let users upload a profile picture via Supabase Storage. Render in
ProfilePreviewCard and TopNav. Needs an `avatars` bucket + upload policy, a
client-side file picker + crop/resize before upload, and an `avatar_url`
field added to `UserProfile`.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.2: Best Price sort by discount % (BACKLOG)

**Goal:** Now that `bestPrice` sorts by absolute loaded price (v1.0 close
fix via PriceRegistry), the natural next step is sorting by *discount* —
(median price − current price) / median price. Requires a price-history
backend (see 999.3) to compute the median per route. Replaces today's
absolute-price sort as the default once history exists.
**Requirements:** RANK-02 (extension), RANK-05 (extension)
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.3: Self-collected flight price history (BACKLOG)

**Goal:** Amadeus Self-Service's new-signup closure killed our source of
"usually $X" quartile data. Build our own: log every Duffel price fetch
into a Supabase `flight_price_history` table, compute rolling 30/90-day
median per route, and replace the Amadeus-dependent badges on DealCard
with self-owned data. Takes 1–3 months of traffic to bootstrap enough
samples per route.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.4: Email magic-link auth for alerts (BACKLOG)

**Goal:** Current MVP ties alerts to an unverified email stored in
localStorage — works, but anyone can POST alerts on anyone's behalf and
we can't migrate devices. Move to Supabase Auth magic-link flow so the
email is verified on first use, alerts are keyed by `auth.uid()`, and
RLS can be re-enabled on `user_alerts`. This is the v4 milestone's auth
thread — belongs here as a placeholder until that milestone opens.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.5: Original spot photos via Google Places API (BACKLOG)

**Goal:** Upgrade spot hero images from the current Wikipedia-fallback
(covers ~80 of 363 spots; the rest fall back to a generic Unsplash beach
placeholder) to actual photos OF each kite spot. Use Google Places Photos
API: search the spot name + country, take the place_id, fetch top-1 photo,
either store the refreshed URL (Place Photo URLs expire after a few hours
— need a cron) or download to Vercel Blob for stable hosting. Maintain
the existing `MANUAL_OVERRIDES` map in `src/lib/spot-images.ts` for
premium hand-picked photos on flagship spots (Tarifa, Cape Hatteras, etc.).
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.6: v1.0 tech-debt cleanup (BACKLOG — partially landed)

**Status:** 2 of 4 items shipped 2026-05-19 (commits daaccab + a3d49d0).
Remaining items live here for v2.0 hygiene pass if needed.

**Done:**
- ✓ Removed `kiwi.com` from `ALLOWED_DOMAINS` in `flight-price-chip.tsx`
  and `flights/FlightsClient.tsx` (skyscanner-only now).
- ✓ Find Deals button: gradient → flat `bg-primary` (UI-POLISH-04 closed).

**Remaining (optional v2.0 hygiene):**
- [ ] Add `scripts/audit-secrets.sh` + `npm run audit:secrets` as SEC-01
  CI tripwire (compensating coverage via Sentry already in place; only
  worth doing if a formal compliance gate becomes a requirement).
- [ ] Write `.planning/milestones/v1.0-LAUNCH-SANITY.md` runbook for the
  production Duffel cutover (paper-only; production is live and working).

**Requirements:** SEC-01, LAUNCH-01 (still Partial after this; close
fully only if the items above land)

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)
