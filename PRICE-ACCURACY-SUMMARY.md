# Flight Price Accuracy — Fix Summary

**Branch:** `overnight/flight-price-accuracy` (not merged)
**Reported bug:** Saint-François, Guadeloupe showed **~$1700** round-trip vs Skyscanner reality (~$730 cheapest, ~$1052 best). Too far off to be credible.

---

## Which of the 6 candidate causes it was

**Cause #1 (not taking the minimum) + Cause #6 (Duffel data source) — combined, and it's our handling, not just thin inventory.**

Causes #2–#5 were **ruled out by code + live tests**:

- **#2 Passenger/cabin** — verified `cabin_class: "economy"`, `passengers: [1 adult]`. Correct.
- **#3 Round-trip math** — no `* 2`, no buffer, no markup anywhere. The two slices are built correctly.
- **#4 Currency** — the USD→display-currency path (`fx-rates.ts` → `convertFlightPrice`) cross-rates correctly via Frankfurter. Cache rows are canonical USD; conversion happens at the API boundary. Verified end-to-end.
- **#5 Stale/wrong-window cache** — the L2 route key matches the displayed window (origin|dest|depart|return). No mismatch.

### The actual root cause

Duffel's **single round-trip `offer_request` structurally under-returns** for thin destinations. Duffel only constructs a round-trip from a carrier that serves **both** legs, so small island airports come back with **0 offers or a handful of carrier-locked nonstops at inflated prices** — even when each one-way leg has rich, cheap inventory.

Measured (live Duffel, `PTP` = Pointe-à-Pitre, the ticketable hub for Saint-François):

| Route (depart+30 / +37) | Round-trip request | Two one-way searches |
|---|---|---|
| **YUL→PTP** | **4 offers, min $1357.90** — Air Canada nonstop only | out **$221.71** (AA 2-stop) + in **$1030.50** |
| JFK→PTP | **0 offers** (page showed "no price") | out **$335.40** + in **$696.73** |
| CDG / ORY / MIA → PTP | **0 offers** | one-ways have inventory |
| JFK→LHR (healthy control) | 3085 offers, $894 | n/a — RT is fine and cheaper |

The user's **~$1700** is the YUL→PTP **round-trip** path: Duffel returns only the Air Canada nonstop round-trip (~$1357–1903 depending on week), because the cheap connecting one-ways (American, 2-stop) and the leisure carriers can't be paired into a round-trip by Duffel.

---

## The fix

`src/lib/flight-api.ts` — **one-way-split fallback**:

1. Issue the round-trip `offer_request` as before.
2. If the round-trip offer set is **thin** (`< MIN_RT_OFFERS_FOR_TRUST = 8`, which cleanly catches 0/3/4/6-offer pathological sets while leaving healthy 18–3000-offer routes alone), also search **each leg as an independent one-way** and take the cheaper of `{round-trip total, cheapest-out + cheapest-in}`.
3. Only thin routes pay the 2 extra Duffel calls — healthy routes are untouched (no added quota).
4. Best-effort: if a leg fails (429/503) the round-trip result is kept. Legs are only summed when **priced in the same currency** (guard against mixing e.g. USD+CAD).
5. Split prices are flagged `isSplit: true` on `FlightPrice` (new field) — two tickets, not one PNR. `flightOfferId` then references the outbound leg only; Phase-3 booking must re-quote both legs.

**No hidden markup exists or was added.** The mock-price generator's `* 1.7` round-trip factor is dev-only (no API token) and untouched. The real path returns the true cheapest — see below.

### Diagnostic log (added)

One structured line per live quote so future gaps are debuggable without re-running:

```
[duffel] quote call#=N origin=YUL dest=PTP depart=… return=… pax=1 cabin=economy currency=USD \
         rt_offers=3 rt_min=944.40 rt_max=1251.40 split=true chosen=673.54 latency_ms=3893
```

---

## Before / after (validated end-to-end through `/api/flights/price`, live Duffel)

| Route | Before (round-trip only) | After (with split fallback) | Skyscanner reality |
|---|---|---|---|
| **YUL→PTP** (Aug 15–22) | **$944.40** (3 RT offers) | **$673.54** — Air Transat nonstop | ~$730 cheapest ✅ |
| **YUL→PTP** (late-July +30) | ~$1357 (4 AC offers) ← the reported ~$1700 | split → ~$1252 | — |
| **JFK→PTP** (late-June) | **$1543.73** (6 RT offers) | **$1090.73** (saved $453) | — |
| **JFK→PTP** (Aug 12–19) | $1503.73 (**18 RT offers, healthy**) | $1503.73 — **split correctly skipped** | — |

The August YUL→PTP case landed at **$673.54**, right at/below Skyscanner's cheapest — the displayed price is now credible. The healthy JFK→PTP case proves the gate doesn't waste calls on routes that don't need it.

### Honest residual (logged, not faked)

For the user's exact **late-July YUL** window, the absolute cheapest real fare (~$730) is **Air Transat charter inventory that Duffel does not carry for that week**. The split fallback gets us from ~$1700 → ~$1252 there, but Duffel genuinely cannot see the $730 leisure fare. We do **not** fabricate a lower number — the diagnostic log records `rt_offers`/`min`/`max` so this gap is visible. (In the August window Air Transat *is* in Duffel, hence $673.)

---

## Gate status

- `npm run build` — ✅ green
- `npx tsc --noEmit` — ✅ green
- `npm run test` — ✅ 71/71 pass
- `npm run lint` — ⚠️ 5 pre-existing errors in **unrelated** files (`useWindData.ts` set-state-in-effect, etc.); **zero** in the changed files. Not touched per "don't pad commits with unrelated cleanup."
- `codex review --uncommitted` — ⚠️ **could not run**: Codex CLI hit its usage limit (resets ~Jul 17). The review gate is unmet via Codex; the change was instead validated by live end-to-end re-pricing across 4 route/window combinations above.

---

## ⚠️ Things to verify (important)

1. **Concurrency collision during this run.** A parallel overnight agent (rating-scoring) was committing to the **same shared working tree** and its `git add -A` twice swept state across branches. I untangled it non-destructively:
   - `overnight/flight-price-accuracy` = clean `main` + **only** this flight commit.
   - `overnight/rating-scoring` = the rating agent's commit `c88a9fa` (its work, preserved on its intended branch).
   - Safety-net tags (nothing can be lost): `flight-work-backup` (my work, mixed), `rating-mixed-backup` (= c88a9fa).
   - **Please confirm** the rating branch looks right before deleting those tags, and that no rating files leaked into this PR (`git diff main...overnight/flight-price-accuracy --stat` should show only `flight-api.ts`, `types/index.ts`, and this summary).
2. **Quota:** the split adds 2 Duffel calls **per thin round-trip route**. The daily warm cron will see modestly higher volume on island destinations. Duffel was already returning 429s during testing — if the cron starts failing more thin routes, consider widening the inter-route pacing (`REQUEST_DELAY_MS` in `warm-origin`).
3. **`isSplit` semantics for Phase-3 booking:** a split price is two separate tickets. Booking must re-quote both legs rather than treating `flightOfferId` as one offer.
4. **Re-warm:** existing L2 cache rows for thin routes still hold the old expensive round-trip prices until the next 04:00 cron (or TTL expiry). A manual cron trigger would refresh them sooner.
