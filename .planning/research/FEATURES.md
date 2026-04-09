# Feature Research

**Domain:** Wind-first travel search — flight meta-search + destination discovery for kite surfers
**Researched:** 2026-04-08
**Confidence:** HIGH (table stakes from direct competitor analysis), MEDIUM (differentiators — no direct competitor exists, inferred from niche + meta-search patterns), LOW (combined-score UX anti-arbitrariness — no verified prior art for wind×price specifically)

---

## Feature Landscape

### Table Stakes (Users Expect These)

Features users assume exist when they land on a page that shows flight prices alongside destination wind. Missing any of these = product feels broken.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Origin airport input | Every flight search starts with "from where". Without it the price means nothing. | LOW | Single text input, IATA code lookup. Persist to sessionStorage (already used for geolocation). |
| Round-trip price shown on destination card | Users decide between spots partly on price. A wind score with no price is half a product. | LOW | Single number alongside wind score. Use cheapest available round-trip for the selected dates. |
| Dates input on search form | Price is meaningless without dates. Already partially exists (SearchWindow has date picker for wind). | LOW | Already built for wind; extend to pass dates to flight price query. |
| Loading state / skeleton while prices fetch | Flight API is slow (300–800 ms). Without a skeleton the card grid looks broken mid-load. | LOW | Already have Skeleton component in `components/ui/`. Extend to price field. |
| Graceful degradation when flight API fails | Users should never get a broken page because flight prices timed out. Wind is the product. | LOW | Already a stated requirement in PROJECT.md. Show "—" or "price unavailable" inline. |
| Deep-link out to book | Users expect to click through and actually purchase. A dead-end is a broken experience. | LOW | Skyscanner affiliate deep-link or Google Flights URL constructed from origin + destination + dates. No booking infra needed. |
| Price currency display | Showing a number without a currency symbol looks like a bug. | LOW | Default USD for Phase 2. Single-currency is fine; internationalisation deferred. |
| Clear labelling of what the price represents | "From $420" vs "$420 round-trip" vs "$420 one-way" are radically different user expectations. | LOW | Always show "round-trip from $X" with airline count ("3 airlines"). |

### Differentiators (Competitive Advantage)

Features that Kite App can own. None of these exist in Skyscanner, Kiwi, Google Flights, or any kitesurf wind app. They all follow directly from the Core Value: "best wind for your money."

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Wind × price combined score ("ROI rank") | The single number that answers "where should I go?" — no manual cross-referencing between Windy and Skyscanner needed. This is the moat. | MEDIUM | Weighted formula: `roi_score = wind_score * w1 / normalised_price * w2`. Weights are tuneable. Display as a leaderboard sorted by ROI. Already have `RoiLeaderboard` component — extend it with price dimension. |
| Price per kiteable hour | Makes cost tangible in kiter terms. $400 flight to a spot with 2 kiteable days = $200/day. $600 to a spot with 6 days = $100/day. Completely absent from any competitor. | LOW | Derived: `price_per_kiteable_hour = round_trip_price / total_kiteable_hours_in_window`. No new API calls. Display on spot cards and detail pages. |
| "Shift your dates by N days and save $X with same wind" suggestion | Kite surfers are often date-flexible within a 2-week window. A smart nudge increases the value of the combined view enormously. | MEDIUM | Requires fetching prices for ±3 days around selected dates. Only viable once core price lookup works. Flag as Phase 2.x (post-core). |
| Wind quality tiered alongside price — not just a score | Showing "12 kiteable hours, mostly 20–25 kts sideshore" is more actionable than a score of 78. Combined with price, the user can evaluate trade-offs. | LOW | Wind data already in `DayForecast`. Expose kiteable hours + dominant direction on card. No new API. |
| Sport-mode-aware pricing context (kite vs wing) | Wing foilers need different wind speeds; what's "kiteable" at 15 kts is "great foiling wind." Price-per-kiteable-hour changes meaning with sport mode. | LOW | Already have `SportModeContext`. Pass sport mode into kiteable-hours calculation. The denominator in `price_per_kiteable_hour` already changes with mode. |
| Spot detail page with price trend for the window | On the spot detail page, show a mini chart: "flights for your dates range from $320–$480 depending on which day you depart." Helps users optimise departure day. | MEDIUM | Requires N price lookups (one per departure day in range). Expensive in API calls — cache aggressively. Phase 2.x. |

### Anti-Features (Complexity Traps — Do NOT Build)

These look natural to add but each one is a scope trap with disproportionate cost relative to Phase 2's Core Value question.

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| In-app flight booking (full end-to-end) | Feels like the logical next step after showing prices. | Requires Amadeus production commercial contract, PCI/Stripe, refund handling, schedule-change webhooks, travel-seller T&Cs — weeks of work before any user-visible change. Invalidates the "validate fast" principle. | Deep-link out to Skyscanner/Google Flights. Booking is Phase 3 only if Phase 2 validates demand. |
| Hotel search / inventory | Users naturally ask "where do I stay?" after flights. | Entirely separate API (Booking.com or Amadeus Hotels), separate data model, separate UI surface. Doubles scope with zero wind-ROI contribution. | Note "hotels coming soon" on spot detail page. Phase 3 or 4. |
| Price alerts / email notifications | Users want to know when fares drop. | Requires user accounts (deferred), background jobs, email infrastructure, unsubscribe flows. None of that exists. | Explicitly deferred until auth and Supabase land. Mention on page as "coming soon". |
| Multi-city / nomad trip builder (Kiwi Nomad-style) | Multi-stop trips are common among kite chasers. | Combinatorial explosion of price queries, complex UI state, requires storing trip plans (no DB yet). Kiwi Nomad took years to build. | Single round-trip for Phase 2. Multi-city is Phase 4+ explicit out-of-scope. |
| Price prediction / "buy now or wait" | Hopper's flagship feature. Users trust it. | Requires 12+ months of historical price data per route, ML model, ongoing data pipeline. No historical data exists. Not acquirable from Amadeus Self-Service. | Show "prices for your dates" without prediction. Honest > inaccurate. |
| Car rental search | Kite surfers need to get to remote spots. | Completely separate API surface, 0% wind-ROI. | Out-of-scope, no "coming soon" needed. |
| Full interactive map with flight price overlay | Kiwi and Google Flights both have this. Looks impressive. | Mapbox costs money at scale, complex to keep price data synced with map pins, requires significant UI work. Wind data on a map adds genuine value only after core flow validated. | List view with wind score + price is sufficient for Phase 2. Map is Phase 3 stretch. |
| Travel insurance upsell | Revenue opportunity. | Affiliate infra, T&Cs, trust issues. Zero wind-ROI. | Never build, possibly surface as an affiliate link only if a partner approaches. |
| Fare class / cabin filter (economy vs business) | Power-user expectation from Google Flights users. | Amadeus Self-Service returns published economy fares only. Adding this filter creates false expectations. | Always show economy, label clearly. |
| Real-time price push / websocket updates | Tech-impressive, feels modern. | Server-Sent Events or WebSockets for prices are completely unnecessary — prices don't change in seconds. Adds infra complexity for zero user value. | TTL cache (30 min for prices is reasonable). |

---

## Feature Dependencies

```
Origin airport input
    └──required by──> Round-trip price on cards
                          └──required by──> Wind × price ROI score
                                               └──required by──> ROI leaderboard (Phase 2 core)
                          └──required by──> Price per kiteable hour
                          └──required by──> Deep-link to booking
                          └──required by──> Spot detail price section

Dates input (already exists for wind)
    └──extends to──> Flight price query (same dates, new API param)

Wind scoring (already exists)
    └──feeds──> Wind × price ROI score

SportModeContext (already exists)
    └──affects──> Kiteable hours count
                      └──affects──> Price per kiteable hour denominator

Server-side Amadeus API route
    └──required by──> All price display
    └──requires──> Zod input validation (safety gate before paid API)
    └──requires──> Rate limiting middleware (cost control)
    └──requires──> Server-side-only API key (.env.local)

Price alerts ──requires──> User accounts (DEFERRED — no auth in Phase 2)
In-app booking ──requires──> Amadeus production contract (DEFERRED — Phase 3)
Spot detail price trend chart ──requires──> N price lookups per page (EXPENSIVE — Phase 2.x)
"Shift dates" suggestion ──requires──> ±3 day price batch (MODERATE — Phase 2.x)
```

### Dependency Notes

- **Origin airport input requires sessionStorage persistence:** User should not re-enter home airport on every page. Use the same sessionStorage pattern already established for geolocation.
- **ROI score requires normalised price:** Raw dollar amounts are not comparable across budgets. Normalise to 0–100 using min/max of visible results, or use price tiers (cheap/moderate/expensive). Do not expose the formula to users — show the label ("Best Value", "Great Wind", etc.) not the maths.
- **Price per kiteable hour requires kiteable hours > 0:** Guard against division-by-zero. If no kiteable hours forecast, show "no wind forecast" rather than infinity.
- **All price features require graceful degradation:** Wind data is the product. If Amadeus is down, unreachable, or over rate limit, show wind-only rankings with "flight prices unavailable" notice. Never block wind display on price availability.
- **Price alerts conflict with deferred auth:** Do not tease "save a price alert" in Phase 2 UI unless accounts are imminent. False affordances erode trust.

---

## MVP Definition

This is Phase 2 MVP — the minimum needed to validate "best wind for your money" as a proposition. Phase 1 already validated wind. Phase 2 must validate that price alongside wind changes decisions.

### Launch With (Phase 2 v1)

- [ ] Origin airport input (persistent in sessionStorage) — without this, prices are meaningless
- [ ] Flight prices on destination cards (round-trip from $X for selected dates) — the core new signal
- [ ] Wind × price ROI combined score (replace or extend current wind-only rank) — the differentiating view
- [ ] Price per kiteable hour on cards — the niche hook, completely absent from competitors
- [ ] Deep-link out to Skyscanner/Google Flights for actual booking — closes the loop without booking infra
- [ ] Graceful degradation (wind always shows, price shows "—" if unavailable) — non-negotiable
- [ ] Server-side Amadeus route with Zod validation + rate limiting — required before any paid API

### Add After Validation (Phase 2.x)

- [ ] "Shift your dates" suggestion — triggers: users are engaging with the ROI rank and asking "can I do better?"
- [ ] Price trend mini-chart on spot detail page — triggers: spot detail page CTR to deep-link is high
- [ ] Cheapest departure day within a ±3 day window — triggers: users asking "which exact day is cheapest?"

### Future Consideration (Phase 3+)

- [ ] In-app flight booking — only if Phase 2 deep-link CTR validates demand
- [ ] Price alerts + notifications — requires user accounts first
- [ ] Hotel search — after flight integration is stable and validated
- [ ] Multi-city trip builder — way later; Kiwi Nomad took years
- [ ] Interactive map with price overlay — post-validation stretch goal
- [ ] Price prediction / buy-now-or-wait — requires historical data pipeline that doesn't exist

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Origin airport input | HIGH | LOW | P1 |
| Round-trip price on cards | HIGH | LOW | P1 |
| Wind × price ROI score | HIGH | MEDIUM | P1 |
| Price per kiteable hour | HIGH | LOW | P1 |
| Deep-link to Skyscanner/Google Flights | HIGH | LOW | P1 |
| Graceful degradation (wind-first) | HIGH | LOW | P1 |
| Server-side Amadeus route + rate limit + Zod | HIGH | MEDIUM | P1 |
| Shift-dates suggestion | MEDIUM | MEDIUM | P2 |
| Price trend chart on spot detail | MEDIUM | MEDIUM | P2 |
| Cheapest departure day picker | MEDIUM | MEDIUM | P2 |
| Sport-mode-aware price per kiteable hour | MEDIUM | LOW | P2 (already mostly free — sport mode exists) |
| Interactive map with price overlay | LOW | HIGH | P3 |
| Price alerts | MEDIUM | HIGH | P3 (blocked on auth) |
| In-app booking | HIGH | HIGH | P3 (blocked on Amadeus contract) |
| Hotel search | MEDIUM | HIGH | P3 |
| Multi-city builder | LOW | HIGH | P4 |

**Priority key:**
- P1: Must have for Phase 2 launch
- P2: Add once P1 is working and validated
- P3: Future phases, do not design for now
- P4: Out of scope for foreseeable future

---

## Competitor Feature Analysis

| Feature | Skyscanner / Google Flights / Kiwi | iKitesurf / Windguru / Windy | Kite App Phase 2 |
|---------|-------------------------------------|------------------------------|-------------------|
| Wind forecast | None | Core product | Core product (Phase 1, done) |
| Origin → destination flight prices | Core product | None | Phase 2 core |
| "Anywhere" / flexible destination discovery | Skyscanner Everywhere, Kiwi Explore | None | Done via wind ROI leaderboard — wind replaces generic "cheap" as the ranking dimension |
| Date flexibility / price calendar | Google Flights price calendar, Hopper colour calendar | None | Phase 2.x (shift-dates suggestion is lightweight version) |
| Price per kiteable hour | None | None | Phase 2 differentiator — zero competition |
| Combined quality × price score | None (Skyscanner "best" score is ML-personalized, not exposed) | None | Phase 2 differentiator — the ROI rank |
| Deep-link to booking | All (core) | None | Phase 2 (simple URL construction) |
| In-app booking | All | None | Phase 3 only |
| Wind alerts / push notifications | None | iKitesurf (core feature) | Deferred to Phase 3 (requires auth) |
| Spot condition detail (swell, tide, skill level) | None | Partial | Phase 1 done |
| Price alerts | Google Flights, Hopper, Kayak | None | Deferred (requires auth) |

**Key insight from competitor analysis:** The entire meta-search industry has date flexibility and price calendars. Kite App should not compete on those dimensions — they are table stakes but not differentiators. The only space no competitor occupies is the intersection of wind quality and price. That is where every Phase 2 decision should point.

**Niche vertical lesson (BookSurfCamps, OnTheSnow):** Niche travel verticals succeed by going deep on their primary condition signal (swell/snow) and attaching booking as a convenience layer — not by building a full OTA. BookSurfCamps does not try to compete with Booking.com on hotel inventory; it wins on surf-camp-specific filtering. Kite App's equivalent is wind-specific filtering that generic OTAs will never build.

---

## Amadeus API Constraints (affects feature feasibility)

- Sandbox: 1 request per 100 ms rate limit. 2,000 free requests/month for Flight Offers Search. 3,000/month for Flight Offers Price.
- At 25 spots × 1 price query per destination per page load = 25 requests. That exhausts the monthly sandbox quota in 80 page loads. **Caching is not optional — it is mandatory.**
- Self-Service returns published fares only. No negotiated rates, no GDS private fares. Label prices as "estimated from $X" not "from $X" to avoid expectation mismatch.
- No historical price data available. Price prediction is architecturally impossible with this API.
- Duffel is architecturally cleaner (modern REST, better DX) but is focused on bookable inventory — not price lookup/inspiration. Amadeus Self-Service is the correct choice for Phase 2 price display. Duffel becomes relevant in Phase 3 when real booking starts.

---

## Sources

- Skyscanner Everywhere search flow: https://www.skyscanner.net/news/skyscanner-everywhere-search-how-to-find-flights-to-anywhere-in-the-world
- Kiwi.com Explore / Nomad features: https://www.kiwi.com/us/cheap-flights/travel-hacks/ + https://www.realjourneytravels.com/kiwi-com-review/
- Google Flights date flexibility + price calendar: https://support.google.com/faqs/answer/2736592 + https://www.going.com/guides/how-to-use-google-flights
- Hopper colour calendar / price prediction: https://upgradedpoints.com/travel/hopper-app/ + https://www.clavax.com/blog/building-a-travel-app-like-hopper-features-insights-and-costs/
- Kayak Best Time to Travel + price forecast: https://www.kayak.com/best-time-to-travel + https://www.kayak.com/news/kayak-launches-price-forecasts-flights/
- BookSurfCamps niche vertical pattern: https://www.booksurfcamps.com/
- OnTheSnow / OpenSnow condition-first approach: https://opensnow.com/ + https://www.onthesnow.com/
- Amadeus Self-Service rate limits and quotas: https://developers.amadeus.com/self-service/apis-docs/guides/developer-guides/api-rate-limits/ + https://www.oreateai.com/blog/navigating-amadeus-selfservice-apis-understanding-pricing-and-quotas-for-2025/853cd266b0c68de77b281f1ab51b5c97
- Duffel vs Amadeus comparison: https://dev.to/ravi_makhija/duffel-vs-amadeus-which-works-better-for-modern-api-first-integration-49p4
- Smashing Magazine flight search UX: https://www.smashingmagazine.com/2023/07/reimagining-flight-search-ux/
- iKitesurf / Windguru / Windy — no wind×price product exists (confirmed by absence)

---

*Feature research for: Kite App — wind-first travel search with flight prices*
*Researched: 2026-04-08*
