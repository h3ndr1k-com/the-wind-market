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

### Phase 02.2 — Client Hooks & Atomic Component ✓

- [x] 02.2-01 useOriginAirport + useFlightPrice hooks + FlightPriceChip

### Phase 02.3 — UI Integration & Combined Scoring ✓

- [ ] 02.3-01 IATA audit + combinedScore() (ran ad-hoc, never as formal plan)
- [x] 02.3-02 SearchWindow origin field + HomeClient + SpotCard + RoiLeaderboard
- [x] 02.3-03 DealsClient real prices + By Value sort + OBS-02/03
- [x] 02.3-04 SpotDetail flights section + Skyscanner Book CTA + price/kiteable-hour

### Phase 02.4 — Hardening & Pre-Public Launch ✓ (shipped ad-hoc)

- Duffel production credentials wired
- Secret hygiene: server-only keys
- "from approx." prefix on price surfaces
- Post-build credential grep gate (ran informally)

### Phase 02.5 — Documentation Alignment (skipped)

- Empty — never started. Accepted at v1.0 close.

### Phase 02.6 — UI Fixes ✓ (shipped ad-hoc)

- Search card border + shadow lift
- Dark-mode neutral buttons + .btn-neutral utility
- Find Deals solid blue CTA

### Phase 02.7 — Nav, Favorites & Unified Deal Card ✓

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

**Goal:** The `bestPrice` sort mode on /deals currently falls back to
`windScore` because live prices and price-analysis quartiles are fetched
per-card, unavailable at sort time. Lift both fetches up to DealsClient
so the sort can rank by true (median − current) / median discount. RANK-02
and RANK-05 in the requirement matrix reference this as "Pending".
**Requirements:** RANK-01, RANK-02, RANK-05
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
