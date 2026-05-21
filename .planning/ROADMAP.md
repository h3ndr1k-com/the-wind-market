# ROADMAP: Kite App

**Current milestone:** v3.0 — TBD
**Core value:** "The best wind for your money."

---

## Milestones

- ✅ **v1.0 Flight Price Integration** — Phases 02.1–02.7 (shipped 2026-05-19)
- ✅ **v2.0 Destinations & Honest Trip Planning** — Phases 03.1–03.6 (shipped 2026-05-21)
- 📋 **v3.0 TBD** — (start with `/gsd:new-milestone`)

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

## ▶ v3.0 — TBD

Start next milestone planning:

```
/gsd:new-milestone
```

---

## Backlog

Parking lot for ideas that aren't ready for the active sequence. Numbered
999.x so they sit outside the normal flow. Promote with `/gsd-review-backlog`.

### Phase 999.1: Profile image upload (avatar) (BACKLOG)

**Goal:** Let users upload a profile picture via Supabase Storage.
**Requirements:** TBD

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
