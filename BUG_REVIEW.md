# Phase 0 Bug Review: The Wind Market

**Status:** read-only review. There are no code changes in this branch. The owner reviews this before Phase 1 starts.
**Code reviewed:** `origin/main` at `4e92f52` (2026-12-02).
**Production data:** `flight_price_cache` in Supabase, read with SELECT only, for YUL, 2027-01-01 → 2027-01-08, 1 adult.
**Screenshots:** `IMG_1777`–`IMG_1787` were not available to me. The owner's written evidence was used instead.

**How claims are marked:**
- **C** = confirmed in code or production data. Every C has file:line evidence.
- **H** = hypothesis, with the evidence for it.

---

## Summary

| ID | Issue | Main cause | Risk of the fix |
|----|-------|------------|-----------------|
| A | Slow or glitchy login | C: the button flips back from "Signing in…" while the next page is still loading. C: up to 2 s of awaits before navigating. C: auth is resolved again after a full reload. | low–med |
| B | Slow wind page | C: the page is client-only, and `/api/wind` runs a sequential waterfall. C: no CDN cache. C: no loading state on the tiles. | med |
| C | Date picker not smooth | C: on /deals, every date change triggers a full navigation. C: the popover mounts with a blank frame, sits behind a blur overlay, and re-renders the whole search bar. | low–med |
| D | Europe January ranks weak Canary spots | C, reproduced: warm-first is a hard partition, and only the 4 Canary destinations count as warm. C: the climatology star scale is miscalibrated. | med–high |
| E | Europe summer shows only Spain | Not reproduced from the data. C: gaps in the region map and spot catalogue. | low |
| F | "No live fare" when fares exist | C: hidden outliers are labelled as "no flights". C: Longmen Beach is priced only at TSA, never TPE. C: "rate-limited" copy is ambiguous. | med |
| H | Price far above market | C: narrow candidate set. C: two unrelated outlier thresholds. | med |
| I | Small fare UI bugs | C: durations over 24 h aren't parsed. C: `nowrap` cuts off text. C: the 404 image is reused at the end of the deals list. | low |
| G | Forecast vs wind rose mismatch | C: the rose day label is shifted by a day in the Americas. C: the rose ignores gusts. C: petal length is capped at 40 kn. C: the rose and the table use different hour windows. | low |

---

## A. Login is slow, with a visible glitch partway through (WS1)

**Where**
- `src/app/login/LoginClient.tsx:15-56`: the submit handler.
- `src/app/api/auth/signin/route.ts:21-51`.
- `src/lib/auth-rate-limiter.ts:20-27`, which uses `durable-rate-limit.ts:80-86`.
- `src/hooks/useProfile.ts:278-389` (`loadAuthedProfile`) and `:439-676` (auth resolution).
- `src/app/api/profile/load/route.ts:29,42`.
- `src/proxy.ts:83-136`.
- Magic link: `src/app/auth/callback/route.ts:45-58`. The `auth/confirm` route awaits two `beta_signups` writes before it redirects (`:85-99`).

**Repro:** go to `/login?from=/favorites` and sign in with a password. Watch the button, and watch the network panel: `signin`, then a gap of up to 2 s, then the document, then `/api/profile/load` twice.

**Causes**
- **C: the button flips back before the page changes.** This is the visible glitch. `window.location.replace(from || "/")` (`:50`) only schedules navigation. The `finally { setLoading(false) }` (`:53-54`) then runs straight away, so "Signing in…" becomes an enabled "Sign in →" while the next page loads.
- **C: up to 2 s of blocking before navigation.** The code awaits `Promise.race([supabase.auth.setSession(...), 2000 ms])` (`:36-44`).
  - H: on gotrue-js v2, `setSession` makes a `getUser()` network call to the us-west-2 project.
- **C: three sequential server round trips.** `checkAuthRateLimit` makes two Supabase RPCs one after the other (each with a 3 s timeout), and only then calls `signInWithPassword`.
- **C: after the full reload, the client resolves auth from scratch.**
  - `getSession` (bounded at 1.5 s) runs first, then `primeSession`/`setSession` (another 1.5 s).
  - Only then does `/api/profile/load` run, which calls `getUser()` and a DB select (`useProfile.ts:567-631`).
  - The UI stays unresolved the whole time: the Favorites skeletons show, and the nav bell state is off.
- **H: duplicate profile load.** The `onAuthStateChange` handler (`useProfile.ts:637-665`) skips only `INITIAL_SESSION`. So `SIGNED_IN` triggers a second `loadAuthedProfile`, which means a second fetch and a second render.
- **C: an extra round trip for gated pages.** When `from` is a gated page, the proxy calls `getUser()` (with a 4 s timeout) before any HTML is sent (`proxy.ts:131-136`).
- **H: banner flash.** The pre-paint script hides the "Complete your profile" banner whenever an auth cookie exists (`layout.tsx:137`). If the profile is incomplete, the banner then appears after mount and the page shifts down by 44 px.

**Fix approach**
- Keep the loading state on success, so `setLoading(false)` runs only on error (low risk).
- Don't await `setSession` before navigating, because the server already set the cookies (low–med risk).
- Run the two rate-limit RPCs in parallel (low risk).
- Skip `SIGNED_IN` when the same user is already loaded (med risk).
- Record before and after timings in the PR.

**Overlap:** `useProfile.ts` (also used by the date picker's `add-trip-button`), `proxy.ts`, `durable-rate-limit.ts` (also used by `/api/wind`, which is part of B), `layout.tsx`.

---

## B. The wind page takes 2–3 s to show numbers (WS1)

**Where**
- `src/app/wind/page.tsx:42-47`: a Suspense boundary around a client component.
- `src/app/wind/WindClient.tsx:71-76,158-185`.
- `src/hooks/useWindData.ts:101-135,173-230`.
- `src/app/api/wind/route.ts:49-74,139-170`.
- `src/lib/wind-api.ts:450-570`.
- `src/lib/wind-cache.ts`.

**Repro:** open `/wind?spot=<id>` with cleared localStorage, preferably when the server is cold or the L2 row has expired. The four stat tiles show "—" for 2–3 s.

**Causes**
- **C: the page is client-only.** The server sends only a shell. The data fetch starts in a `useEffect` after hydration (`useWindData.ts:184`).
- **C: large client bundle.** `WindClient` imports `KITE_SPOTS`, which is 583 KB of source, plus `scoring.ts`.
  - H: parsing and hydrating that is a large share of the wait on mobile.
- **C: `/api/wind` runs everything in sequence:**
  1. a durable rate-limit RPC to Supabase on every request, before the in-memory cache check (`route.ts:49`);
  2. the L1 cache, then an L2 read with a 2.5 s timeout;
  3. on a miss, a blocking Open-Meteo forecast fetch (8 s timeout) and a marine fetch (5 s timeout), plus a possible second forecast call for the `best_match` fallback;
  4. an awaited `writer.flush()`, which writes L2 before responding (`wind-api.ts:542`).
- **C: the stale-while-revalidate path isn't used here.** The spot page uses `fetchCachedWindForecasts`, which serves stale data and refreshes in the background. `/api/wind` uses the blocking `fetchAllWindForecasts`.
- **H: no CDN caching.** The route is `force-dynamic` with `Cache-Control: public, max-age=1800` and no `s-maxage`.
- **C: no loading state on the tiles.** They show "—"; only the forecast table has a skeleton.
- **C, separate bug: the Water tile is always "—".** The route strips `seaTempC` (`route.ts:141-147`), but the tile reads it (`WindClient.tsx:42`).
- **Ruled out:** the payload is small (one spot × 336 rows × 5 fields, about 25–35 KB) and the client-side processing is trivial.

**Fix approach (target to agree: numbers visible in under 1 s on a warm cache)**
- Option 1: server-render the page with `fetchCachedWindForecasts` (med risk).
- Option 2, inside `/api/wind`:
  - check the rate limit after the L1 hit;
  - don't await the flush;
  - use the stale-while-revalidate path;
  - add `s-maxage`.
- Either way: add tile skeletons, keep `seaTempC`, and stop importing all of `spots-data` into the client.

**Overlap:** `wind-api.ts` (used by trending, search, destinations, alerts and wind-ai), `api/wind/route.ts` (also used by the homepage and deals), `useWindData.ts` (deals), `durable-rate-limit.ts` (A), `spots-data.ts`.

---

## C. The date picker isn't smooth (WS2)

**Where**
- `src/components/search/flex-date-popover.tsx`: the react-day-picker v9 instance in the homepage search, opened from `search-window.tsx:402-458`.
- `src/components/community/add-trip-button.tsx:99-131`.
- On `/deals`, the dates are native `<input type="date">`: `src/app/deals/PickDates.tsx:89-109` and `DealsClient.tsx:3639-3681`.

**Repro**
- Homepage: click "When", change months, then pick a start and an end date. Try both mobile and desktop.
- `/deals`: change the Depart date by typing or with the arrow keys.

**Causes**
- **C, the biggest one on /deals: every change navigates.** Each `onChange` of the native date inputs calls `router.push` (`DealsClient.tsx:702-707,3642-3679`).
  - Each push re-renders the server `DealsPage`, which re-sends all spots as RSC props (`deals/page.tsx:32-34`).
  - It also re-runs the 4,300-line `DealsClient` and its fetches.
  - H: typing a year produces several intermediate valid dates, and each one triggers a navigation.
- **C: the popover opens with a blank first frame.** It returns `null` until a mount effect runs (`flex-date-popover.tsx:46-50,107`), and it has no enter transition.
- **C: the overlay is expensive.** It is a full-screen `backdrop-blur-sm` (`:111`) laid over glass cards that already use `backdrop-filter: blur(24px)` and `will-change: filter`.
  - H: that is GPU-heavy on mobile.
- **C: every day click re-renders the whole SearchWindow.** That includes about 450 `<option>` elements in spot mode, and a synchronous localStorage write (`search-window.tsx:123-144`).
- **C: props are rebuilt on every render.** This applies to `selectedRange`, `disabled`, `today`, `maxDate` and the `onClose` arrow. The keydown listener re-subscribes each time (`flex-date-popover.tsx:53-72,179`).
- **H: the height jumps between months.** There is no `fixedWeeks`, and the mobile sheet is bottom-anchored, so the whole sheet jumps.
- **Ruled out:** there is no per-day-cell computation (no `modifiers`, no custom components).

**Fix approach**
- Keep a draft date range locally and commit it on Done or blur. On /deals, push the dates on blur or Apply.
- Add `fixedWeeks`.
- Drop the blur, or use a solid overlay.
- Memoize the props.
- Record profiler output before and after.
- Risk: low–med.

**Overlap:** `DealsClient.tsx` (also WS3 and WS4), `search-window.tsx`, `globals.css` (also WS4-I).

---

## D. Europe search in January ranks weak Canary spots first (WS3)

**Where**
- `DealsClient.tsx:2104-2110`: the warm-first partition.
- `scoring.ts:498` (`COLD_TRIP_C = 18`), `:508` (`typicalAirTempC`), `:569` (`isColdTrip`).
- `DealsClient.tsx:1196-1208` (`liveCandidates` pads the pool), `:1466-1497` (the climatology branch), `:817-853` (`matchesFilters`).
- `scoring.ts:317` (`ratingFromKiteablePct`) and `:1741` (`calculateWindDealScore`).

**Repro:** `/deals?dest_type=region&dest=Europe` from YUL, 2027-01-01 → 2027-01-08. The trip is more than 14 days out, so ranking uses climatology only.

**Data (C, recomputed from `spots-data.ts`)**
- **Catalogue:** Europe has 180 recommendable spots, and 151 of them belong to 92 destinations.
- **January wind:** 103 spots reach at least 2 h/day of wind at 12 kt or more, across 21 countries (Spain 14, Turkey 10, Italy 9, Greece 9, Netherlands 9, UK 8, …).
- **January warmth:** only 10 spots are at 18 °C or above, all in the Canaries. They form exactly 4 destinations: LPA, ACE, FUE and TFS. The next warmest is Cyprus at 15.4 °C.
- **Best January wind (all "cold"):** Sylt 7.5 h/day, Rømø 7.3, Golfe du Lion 6.9, Andros 6.4, Mykonos 6.1, Fehmarn 5.9, Çeşme 5.5.

**Causes**
- **C: warm-first is a hard partition.** Every warm destination ranks above every cold one, so the 4 Canary destinations always fill the top 4, whatever their wind. Recomputing reproduces the scores the owner saw:

  | Spot | Hours/day | Ride % | Stars | × fare factor | Shown |
  |------|-----------|--------|-------|---------------|-------|
  | Vargas | 4.23 | 42% | 2.2★ | ~0.73 | 1.6 |
  | Lanzarote | 3.99 | 40% | 2.0★ | | 1.5 |
  | Corralejo | 3.22 | 32% | 1.2★ | | 0.9 |
  | El Médano | 1.79 | 18% | 0★ | | 0.0 |

- **C: El Médano sits below the 2 h/day bar but stays in the list.** Pool padding keeps it (`:1196-1208`), and in climatology mode `matchesFilters` skips every wind floor because `forecast.length === 0`.
- **C: the climatology star scale is miscalibrated.**
  - The deals page passes `climatologyRideablePct` (the share of a 10-hour day) into `ratingFromKiteablePct`, a scale meant for "% of days kiteable". The comment at `climatology-pct.ts:20-24` warns against exactly this.
  - Result: 2 h/day (the in-season bar) scores 0★.
  - The spot page and the trending snapshot use `climatologyKiteableDaysPct`, where Vargas would be about 5★, so the pages disagree. `api/search/route.ts:149` has the same mismatch.
- **H: the within-page re-sort can partly undo the warm tier.** `orderVisibleDealRows` (`deal-display-order.ts:34-58`) re-sorts each page by Wind Value alone.

**Fix approach (needs an owner decision: should warmth or wind win in winter?)**
- Apply a wind floor before the warm tier, or make warmth a soft bonus instead of a partition.
- Drop spots below the bar.
- Use one climatology % function everywhere.
- Document what the warm filter does.
- Add a test for a winter Europe search.
- Risk: med–high. Every beyond-forecast card is re-scored, and tests lock in today's numbers.

**Overlap:** `DealsClient.tsx`, `scoring.ts`, `climatology-pct.ts`, `deal-display-order.ts`, `deal-sort.ts`, `api/search/route.ts`.

---

## E. Europe summer shows only Spain (WS3)

**Not reproduced from the data.** I simulated a July Europe search (eligibility, plausibility, clustering, hub dedupe, warm-first). It gives 83 destinations and a mixed top 10 ranked by wind:
1. LPA (ES)
2. Andros (GR)
3. ACE (ES)
4. Çeşme (TR)
5. FUE (ES)
6. Naxos (GR)
7. Guincho (PT)
8. Akyarlar (TR)
9. Kos (GR)
10. Fehmarn (DE)

**Confirmed not to be the cause:** the region mapping for these countries, the dedupe, per-country caps (there are none), and the price and duration filters (these only apply when they are set).

**C: data gaps that thin Europe out**
- **30 European spots have no `destinationId` and no climatology hours.** Greece has 7, France 5, Italy 4, Germany 3, and others. They include Sylt (alt), Rømø, Tarifa Valdevaqueros, Leucate, Hyères, Brouwersdam, Prasonisi, Naxos, Garda and Urla. They are dropped from every search.
- **Some countries have no region.** Montenegro, Albania, Switzerland, Georgia and the Faroe Islands never appear in a Europe search.
- **Mis-mapped:** Saint-Pierre-et-Miquelon (country "France") is counted as Europe. The Canaries count as Spain, so they are in Europe.

**Hypotheses**
- H: price lifts the Canaries to the top of each page.
- H: the 12 kt historical data under-counts thermal spots. In July, Croatia has 0 of 6 spots at 2 h/day or more, Garda 0 h, Tarifa 3.1 h.

**Fix approach:** I need the owner's exact search (dates, filters and URL) to reproduce this. Then:
- fix the region map and its mirrors (`build_spots_data.py`, `search-window.tsx`);
- fold the orphan spots into their clusters;
- add a diversity tie-break if confirmed.
- Risk: low.

**Overlap:** `regions.ts`, `destinations.ts`, `spots-data.ts`, `DealsClient.tsx`.

---

## F. "No live fare" when Skyscanner has fares (WS4)

**Production cache (C), YUL, Jan 1–8 2027:**

| Route | Cache row |
|-------|-----------|
| YUL→ACE | `unreliable_quote`, estimate $860 |
| YUL→FUE | `unreliable_quote`, estimate $860 |
| YUL→TFS | `unreliable_quote`, estimate $614 |
| YUL→LPA | $962.60 (Air Transat) |
| YUL→TSA | `no_results` |
| YUL→TPE | **$2,193.50** (Air Canada) |

**Causes**
- **C: a hidden outlier is shown as "no flights".**
  - The deals refresh puts `unreliable` verdicts in the same "withdrawn" bucket as no-flights (`useFlightPricesBatch.ts:431-447`).
  - `DealsClient.tsx:2559-2562` then marks the destination as no-fare.
  - The card shows "No flights found for these dates" (`destination-card.tsx:509`).
  - That is wrong: a quote existed and was hidden on purpose.
- **C: the outlier rule** (`fare-selection.ts`):
  - a fare is hidden if it is more than 2× the market reference (`:28`), or more than 4× the baseline when there is no market reference (2.6× for split fares) (`:37-38`);
  - a second provider within 1.25× cancels the verdict (`:40,83-93`);
  - the market reference is the cheapest Travelpayouts fare anywhere in the departure month with the same trip length ±2 days (`fare-quote.ts:195-204`, `travelpayouts.ts:143-172`).
  - H: a Jan 1 holiday-peak fare compared with mid-January lows gets hidden.
  - C: with `fast=1`, the cheaper two one-way fallback only runs at 4× baseline or more (`flight-api.ts:416,431-436`), so a fare between those thresholds is hidden without ever trying the alternative.
- **C: Longmen Beach is priced only at TSA.**
  - The spot has `nearestAirport: "TSA"` but `destinationId: "mzg"`, and no `altAirports` (`spots-data.ts:6669-6690`).
  - There is no TSA→TPE hub entry (`airport-hubs.ts:18-23`), so TPE is never priced.
  - The production cache has a TPE fare of $2,193.50, which matches Skyscanner's $2,104 (allowing for the currency question below).
- **C: the "rate-limited" copy is ambiguous.**
  - "Temporarily rate-limited" (`flights-preview-copy.ts:46-53`) is shown both for our own client guard (429: `FLIGHTS_LIVE_PER_MINUTE=20` and the other limits) and for a limiter outage (503, `provider_budget_unavailable`).
  - A real Duffel 429 shows "Live pricing failed (flight_api_unavailable)" instead.
- **H: the Duffel rate is exceeded.** A page load makes about 7–30+ Duffel searches: 2 workers, the visible cards plus their alternate airports plus 3 backfill, 1–3 searches per route, and a 3-hour re-quote. Duffel allows about 10–15 searches a minute, so some cards end with no fare. The retry pass relies on the timing of a 45 s marker on the same server instance.

**Fix approach**
- Show distinct card labels:
  - "Fare hidden: looks unreliable" (with a link out);
  - "Rate-limited, retrying";
  - "No flights for these dates".
- Compare against a market fare for the same week, not the month's cheapest.
- Try the split fallback before rejecting a fare.
- Add TSA→TPE (a hub entry or an alternate airport) and reconcile Longmen's `nearestAirport`.
- Separate the outage copy from the rate-limit copy.
- Log the reason for every empty search.
- Compare 3 or more searches with Skyscanner in the PR, including the screenshot routes.
- Risk: med (more Duffel calls).

**Overlap:** `fare-quote.ts`, `fare-selection.ts`, `flight-api.ts`, `useFlightPricesBatch.ts`, `DealsClient.tsx`, `destination-card.tsx`, `flights-preview-copy.ts`, `spots-data.ts`/`airport-hubs.ts`.

---

## H. Shown price is far above the real cheapest fare (WS4)

**Production cache (C):**

| Route | Cached quote | Outbound duration |
|-------|--------------|-------------------|
| YUL→SGN | $3,113.90 (Qatar, Duffel) | null |
| YUL→CUR | $1,093.78 (Copa, Duffel) | 592 min |

**Causes**
- **C: the candidate set is narrow.**
  - Duffel returns only its single cheapest offer, with at most 2 connections, economy (`flight-api.ts:382,640`, `flight-connections.ts`).
  - Travelpayouts adds one cached exact-date row (`travelpayouts.ts:214-238`).
  - The fetch timeout is 10 s, and there is no Duffel `supplier_timeout` (`flight-api.ts:340-366`).
  - The fast path skips the split fallback when there are at least 8 round-trip offers.
- **C: the label and the hide rule use unrelated references.**
  - "x% above typical" (`route-price-comparison.ts:47-53`) compares against a 90-day route median that ignores month and trip length (`route-typical.ts:53`).
  - The hide rule uses 2× the month's market fare.
  - So a fare 40–52% above typical is shown, while TFS is hidden. There are two unrelated thresholds, not one.
- **H: Skyscanner's cheaper fares come from things Duffel doesn't offer:** carriers it doesn't sell, self-transfers, or itineraries with 3 or more stops.
- **Currency caveat:**
  - Skyscanner on the Canadian site may display CAD; this needs to be confirmed.
  - C: `convertFlightPrice` (`fx-rates.ts:121-151`) silently stays in USD if the FX lookup fails.

**Fix approach**
- Use one documented outlier threshold everywhere.
- Label a quote "from one provider" when it isn't corroborated.
- Widen the Duffel search (offer breadth and `supplier_timeout`).
- Add a test with a quote far above typical.
- Compare the two routes in the PR.
- Risk: med.

**Overlap:** same as F.

---

## I. Small fare UI bugs (WS4)

- **C: the duration shows "—".**
  - The parser regex `^PT(?:(\d+)H)?(?:(\d+)M)?$` (`flight-api.ts:187-194`) rejects Duffel's `P1DT…` format, which it uses for legs over 24 h.
  - The production cache has null outbound durations on SGN, MNL, GOI, MLE, OKA, TPE and others.
  - Fares from Travelpayouts never carry a duration.
  - Fix: parse the day part, and show "Duration at booking" when the duration is still unknown.
- **C: "Check flight for other d…" is cut off.**
  - `.deal-zone-line { white-space: nowrap }` (`globals.css:941-944`), inside `.deal-zone { overflow: clip }` (`:794`), with each zone a third of the card width.
  - Fix: wrap with a 2-line clamp, or use shorter copy.
  - Note: the CSS is shared with the trending cards.
- **C: the 404 artwork appears under the deals results.**
  - "404" is baked into `public/images/404-no-wind.png`.
  - `WindExhaustedCard` (`wind-exhausted-card.tsx:14`) reuses that image at the end of every short result list (`DealsClient.tsx:4065-4079`, `deals-loading.ts:68-74`).
  - The end-of-list card is intended; the 404 image is not.
  - Fix: use a text-free illustration.
- Risk: low.

**Overlap:** `flight-api.ts` (F/H), `globals.css` (C), `DealsClient.tsx`.

---

## G. Spot page: forecast and wind rose don't match (WS5)

**Where:** `spot-detail.tsx:690-766,1070,1275,1294-1296`, `wind-rose.tsx`, `forecast-table.tsx`, `wind-color.ts`.

**Causes (all C in code; no screenshot yet)**
- **Most likely: the rose's day label is one day early in the Americas.**
  - The label is built with `new Date(days[i].date)` (`spot-detail.tsx:1296`). That parses "YYYY-MM-DD" as UTC midnight, so in Montreal the slider label shows the previous weekday.
  - The table uses `T12:00:00Z` (`forecast-table.tsx:111`).
  - So the user compares the wrong day.
- **The rose ignores gusts.** `bucketize` reads only sustained `windSpeedKts`. The table has a separate gust row, so a 40 kn gust over about 28 kn of sustained wind never shows on the rose.
- **Petal length is clamped at 40 kn** (`Math.min(k, 40)`), and the top colour band covers 30–50 kn.
- **The two use different hours.** The table shows 8 three-hour slots; the rose uses all 24 hours of the day.
- **Beyond the forecast horizon they use different data.** The table shows a climatology "Estimated Forecast" (gusts = speed × 1.25, `:716`), while the rose still uses the live 14-day data.
- **Ruled out:** units (knots in both) and time zone (both are spot-local).

**Fix approach**
- Parse the date at T12:00.
- Add a gust marker, or a gust petal layer.
- Raise the scale cap.
- Feed both the same series.
- Add a test with a 40 kn fixture.
- Risk: low.

**Overlap:** `spot-detail.tsx`, `wind-rose.tsx`, `wind-color.ts` (shared with charts and chips), `forecast-table.tsx` (also used by `WindClient.tsx`, B).

---

## Overlap and merge order

| Shared file | Workstreams |
|-------------|-------------|
| `DealsClient.tsx` | C (WS2), D/E (WS3), F/I (WS4) |
| `globals.css` | C (WS2), I (WS4) |
| `useProfile.ts` | A (WS1), C (`add-trip-button`) |
| `durable-rate-limit.ts` | A, B (WS1) |
| `wind-api.ts`, `forecast-table.tsx` | B (WS1), G (WS5) |
| `spots-data.ts` (generated, do not hand-edit) | B, E, F (TSA→TPE) |
| `flight-api.ts` | F/H/I (WS4) only |

**Suggested order:** WS2 → WS5 → WS3 → WS4 → WS1, matching the handover.
- WS3 and WS4 both touch `DealsClient.tsx`, so merge one and rebase the other.
- WS1-B changes shared wind loading code, so it goes last.

## Open questions for the owner

1. **E:** what exact search showed only Spain in summer (dates, filters, URL)? It doesn't reproduce from the data.
2. **D:** in winter, should wind beat warmth (Sylt at 7.5 h and 4 °C), or should warm spots stay first with a minimum wind floor?
3. **D:** which place came up with the cold filter?
4. **F:** did "rate-limited" appear on the card or on the Check flight page? Were many searches made just before?
5. **H:** was the Skyscanner price in CAD or USD?
6. **G:** a screenshot of the ~40 kn day and the rose, and which day the slider showed.
7. **I:** confirm the end-of-list card should stay, with a new image.
8. **Targets:** load times for login and the wind page.
9. **Fares:** is there a Duffel test key for Phase 1, and are more Duffel calls acceptable?
