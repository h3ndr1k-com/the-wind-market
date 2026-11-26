# Decision: Accurate results without shrinking search

**Status:** Accepted  
**Date:** 2026-08-15  
**Context:** Partner proposed dropping Worldwide, limiting flex to a region click, capping the calendar at one month, or shrinking flex to ±3 days, because Duffel / Open-Meteo capacity makes large queries inaccurate. We want to keep search broad.

> **Update 2026-11-20 — flexible dates on hold.** After partner testing, flex
> search is paused behind `NEXT_PUBLIC_FLEX_DATES_ENABLED` (default off,
> `src/lib/feature-flags.ts`) to protect the Duffel free-tier quota and focus
> on fixed-date accuracy before promotion. `/deals` now requires depart +
> return (bare links show a date picker and make no wind/flight calls); the
> warm cron stops warming flex peak windows. All flex code is kept — set the
> flag to `true` and redeploy to restore it.

## Decision

Do **not** shrink the catalog. Shrink **live API spend**.

Worldwide, flexible months, and specific dates stay. Live Open-Meteo and live Duffel are never allowed to scale with `spots × dates × origins`. Discovery ranks the full catalog from local data; live APIs only confirm the visible page.

The partner correctly named the bottleneck (provider capacity). The wrong fix is to make the product smaller. Google Flights already does cheap flights in a region. This product’s job is “best wind for your money, anywhere.”

## Why large queries look “inaccurate”

Three things were mixed together:

1. **Incomplete ranking.** `/deals` waited on live Duffel (PR #86) and preferred cache-hit destinations over windier uncached ones. A Worldwide search quietly became “destinations we already priced.”
2. **The wrong number for the question.** A 14-day forecast is the accurate wind answer for next week. 10-year climatology is the accurate wind answer for November. A Duffel offer is the accurate fare for a visible itinerary. A Travelpayouts month fare is the accurate “typical in August” answer. A distance model is a planning floor, never a quote.
3. **Combinatorial live fan-out.** Duffel’s real budget is ~10–15 searches/min. Open-Meteo 429s when 200 spots are fetched on demand. Custom dates miss the warm cache, so the page either spun or showed blanks.

Cutting Worldwide treats (3) by destroying the product. The durable fix is (1) + (2) + bounding (3).

## Accuracy contract

| User question | Accurate source | Not accurate |
|---|---|---|
| Windy in the next 14 days? | Pre-warmed Open-Meteo forecast (L2) | Climatology pretending to be “today” |
| Windy in a future month / flex? | 5–10 yr climatology | Stretching a 14-day forecast, or live-fetching 200 spots |
| What does this visible trip cost? | Duffel / warm cache, with a checked-at stamp | Distance estimate shown as a fare |
| What does this route usually cost this month? | Travelpayouts cached calendar | Invented Duffel prices past the 6-month bookable horizon |
| Ballpark while a live quote loads | Distance model labeled **est.** | Ranking, deal badges, or Best Deals sort |

Rules:

- Search breadth is unlimited. Live Duffel spend is **O(visible cards)**, not O(catalog).
- Card **membership** is wind / climatology rank. Cache hits do not jump the queue.
- The first paint does **not** wait for Duffel. Blank fares are illegal; unlabeled estimates used as quotes are illegal.
- Deal badges and Best Deals sort only use real provider fares (`duffel` / `travelpayouts` / warm cache).
- Past ~6 months: climatology + Skyscanner. No fake live fares (`MAX_ADVANCE_DAYS = 180` already).
- Flex stays **single-month or any-month** (already the priced-set = warm-set design). Multi-month multi-select stays gone.
- Region remains a **one-click filter**, not a requirement. ±3 day flex stays the **date optimizer on a chosen destination**, not the discovery default.

## What we will not do

- Remove Worldwide.
- Force a region before search.
- Replace flex months with only ±3 days.
- Block the deals grid until Duffel settles (reverts PR #86’s loader gate; keeps its goal — no blank fare chips — by showing labeled estimates instead).

## Implementation map

1. `src/lib/search-accuracy.ts` — executable policy + tests.
2. `/deals` reveal waits on wind ranking, not live prices.
3. Beyond the 14-day horizon, skip the Open-Meteo fan-out and rank on climatology.
4. Destination cards show `est. $X` until a real fare hydrates the visible page.
5. Existing warm-wind / warm-prices crons and Travelpayouts month-flex remain the coverage engine.

## Follow-ups (not this change)

- Finish the deferred DealsClient → `useDeals()` / `GET /api/destinations` swap (SSR-04) so ranking itself is cache-only on the server.
- Expand Travelpayouts month windows to default “any month” Worldwide, not only an explicit month chip.
- Snap custom dates to the nearest warmed Saturday window in the copy (“prices for Sat 12 Jul, similar week”) while Duffel confirms the exact dates for the visible ten.
