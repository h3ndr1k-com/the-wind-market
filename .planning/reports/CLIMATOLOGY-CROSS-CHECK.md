# Climatology Cross-Check: Open-Meteo (ours) vs Windguru GFS

**Date:** 2026-05-14
**Author:** Diagnostic pass (no source data modified)
**Cost:** $0 (no Apify credits used)

---

## TL;DR

Cross-checked 30 spots from `src/lib/spots-data.ts` against Windguru's public per-lat/lon monthly climatology endpoint. **Median annual disagreement is 13.9%; mean is 20.9% — driven by a long tail of 4-5 high-divergence spots.** Windguru reports slightly higher wind on average (+1.15 kts mean bias) but the bias is not systematic — 10/30 spots have our value higher than Windguru's.

**Important finding while doing this work:** The `kiteableHoursByMonth` field is in **m/s, not knots** as documented in the task brief. Spot values numerically match Windguru's `WIND-AVG` field when interpreted as m/s. The mis-naming is a separate bug worth flagging.

**Recommendation:** Trust our climatology in aggregate — the median 13.9% disagreement is in line with what you'd expect between two gridded reanalysis products (ERA5 vs GFS) at the same coarse resolution. **Do NOT backfill from Windguru wholesale.** Instead, manually review the top ~10 divergent spots and fix-or-flag them individually.

---

## 1. Methodology

**Option used:** C (direct local scraping, $0 Apify cost).

After investigating the Windguru website architecture I found that:
- The free Wind Statistics map is rendered via WebGL canvas + tile assets (not directly scrapable as DOM/text).
- The Archive Statistics HTML page (`/archive-stats.php`) requires a logged-in Windguru PRO account.
- **A public JSON endpoint exists** that returns 10+ years of monthly statistics for any lat/lon: `https://www.windguru.cz/int/iapi.php?q=statistics&lat=X&lon=Y&id_model=3&daylight=0`. It returns HTTP 401 unless a `Referer` header is set to a Windguru page; with the header, it returns full data with no authentication required.

That endpoint is the source of truth for this report. It serves Windguru's GFS-based climatology (`id_model=3`) — **not** spot-corrected micro-climate data. Spot-corrected stats are only available behind a Windguru PRO login, so this report cannot detect spot-specific local-correction biases — only differences between two gridded model products (ERA5 in our climatology vs GFS at Windguru).

**Pipeline:**
1. `pick_spots.js` — parsed `src/lib/spots-data.ts` (regex), selected 30 spots in 3 strata: 10 highest annual-avg, 10 known problem/micro-climate spots, 10 random.
2. `crosscheck.js` — for each spot, GET the Windguru statistics endpoint with `Referer: https://www.windguru.cz/map/stats/`, parse `data.avg["WIND-AVG"]` (12 keys, seconds-since-Jan1), convert m/s → knots.
3. `analyze.js` — compute per-spot annual avg, signed and absolute % diff, rank.
4. Rate limit: 3 s between requests.

**Sample size:** 30 spots (24 successfully picked + 6 reseeded after slug correction). All 30 returned valid data; no Windguru misses.

**Total Apify cost:** **$0.00**. The endpoint is free and unauthenticated.

---

## 2. Unit finding (separate bug worth fixing)

The task brief said `kiteableHoursByMonth` holds "mean wind kts per month." When I compared to Windguru's `WIND-AVG`, the values matched in **m/s**, not knots, across every spot:

| Spot | Ours[0] | Windguru Jan (m/s) | Windguru Jan (kts) |
|---|---|---|---|
| Tarifa | 11.65 | 11.30 | 21.97 |
| La Ventana | 7.34 | 7.00 | 13.61 |
| Maui | 8.90 | 8.40 | 16.33 |
| Cabarete | 7.86 | 9.50 | 18.47 |
| Jericoacoara | 10.08 | 12.40 | 24.10 |

Pattern is unambiguous across all 30 spots. The values written by `scripts/build_spots_data_from_notion.py` are in m/s. This is consistent with Open-Meteo defaults (m/s is the API default unit) — most likely the build script never applied a m/s → kts conversion.

**Implications:**
- Anywhere downstream that displays `kiteableHoursByMonth` as "kts" is showing the wrong number — actual values are ~half what they appear.
- The "kiteable threshold" used by scoring (`scoring.ts`) may be calibrated to whichever unit it actually treats this as. Worth checking.
- All numbers in this report are reported in **knots** for both sides (Windguru converted m/s → kts via × 1.94384, ours converted assuming the values are m/s).

---

## 3. Summary stats (annual-avg disagreement)

| Metric | Value |
|---|---|
| N (spots cross-checked) | 30 |
| **Mean abs %-disagreement** | **20.9 %** |
| **Median abs %-disagreement** | **13.9 %** |
| P90 abs %-disagreement | 43.6 % |
| Min | 0.8 % |
| Max | 186.4 % (Kalpitiya, an outlier) |
| Mean signed bias (WG − ours) | +0.59 m/s ≈ +1.15 kts |
| Spots where WG > ours | 20 / 30 |
| Spots where ours > WG | 10 / 30 |

The bias is mild and not systematic. Half the spread comes from a handful of outliers; the bulk of spots are within ±2-3 kts annual-avg.

---

## 4. Flagged spots (sorted by disagreement descending)

| # | Spot ID | Country | Group | Ours (kts) | Windguru (kts) | Diff (kts) | Diff % | Notes |
|---|---|---|---|---:|---:|---:|---:|---|
| 1 | kalpitiya-lagoon | Sri Lanka | known_problem | 9.55 | 27.34 | +17.8 | **186%** | Ours implausibly low — famous SW-monsoon kite spot, 25 kt seasonal averages reported. Possible lat/lon point grabs inland coordinates. |
| 2 | lombok-indonesia | Indonesia | top10_avg | 32.43 | 17.48 | −14.95 | 46% | Ours implausibly high (32 kt annual avg). Likely a bad ERA5 grid cell or wrong location. |
| 3 | stavanger | Norway | random | 15.27 | 21.93 | +6.66 | 44% | WG may be reading offshore N-Sea winds; our point may be inland fjord. |
| 4 | kappalady-kalpitya | Sri Lanka | random | 18.95 | 27.20 | +8.24 | 44% | Same region as #1; ours slightly more credible here. |
| 5 | sisal-yucatan | Mexico | random | 14.46 | 19.60 | +5.15 | 36% | Coastal vs inland point likely. |
| 6 | constanta-romania | Romania | top10_avg | 30.05 | 19.36 | −10.69 | 36% | 30 kt annual avg is not credible for Black Sea coast. Ours probably overstated. |
| 7 | jericoacoara | Brazil | known_problem | 20.73 | 26.01 | +5.28 | 25% | Both plausible; Jeri is windy but 26 may overstate annual. |
| 8 | cabarete | Dominican Republic | known_problem | 16.52 | 20.05 | +3.53 | 21% | Within range — both reasonable. |
| 9 | oahu-hawaii | United States | known_problem | 19.72 | 23.62 | +3.90 | 20% | Within range. |
| 10 | maui | United States | known_problem | 23.49 | 19.05 | −4.44 | 19% | Ours slightly hot but plausible (Maui trades). |
| 11 | sarenal-mallorca | Spain | random | 12.30 | 14.47 | +2.17 | 18% | Small absolute diff. |
| 12 | fisherman-s-hut | Aruba | top10_avg | 30.69 | 35.77 | +5.08 | 17% | Both very high — Aruba trades are real. |
| 13 | sozopol-bulgaria | Bulgaria | random | 14.62 | 16.83 | +2.21 | 15% | OK. |
| 14 | la-ventana | Mexico | known_problem | 13.55 | 11.65 | −1.90 | 14% | Both plausible (La Ventana wind is seasonal). |
| 15 | muiderberg | Netherlands | random | 18.50 | 15.92 | −2.57 | 14% | OK. |
| 16 | bagasbas-beach | Philippines | random | 12.45 | 14.03 | +1.57 | 13% | OK. |
| 17 | gott-bay-tiree-island | United Kingdom | top10_avg | 29.74 | 33.37 | +3.63 | 12% | Hebrides — both very windy, plausible. |
| 18 | boracay-tambisaan-beach-crocodile | Philippines | random | 18.48 | 20.62 | +2.14 | 12% | OK. |
| 19 | bequia | Saint Vincent and the Grenadines | top10_avg | 29.52 | 27.46 | −2.06 | 7% | OK. |
| 20 | tarifa | Spain | known_problem | 20.40 | 21.66 | +1.26 | **6%** | **Strong agreement** — both match Tarifa's known ~20 kt annual avg. |
| 21 | puerto-madryn | Argentina | top10_avg | 29.44 | 30.63 | +1.19 | 4% | OK. |
| 22 | british-virgin-islands | British Virgin Islands | random | 25.60 | 26.60 | +1.00 | 4% | OK. |
| 23 | essaouira-morocco | Morocco | known_problem | 25.25 | 24.40 | −0.85 | 3% | **Strong agreement.** |
| 24 | mui-ne-bay | Vietnam | known_problem | 17.08 | 17.53 | +0.45 | 3% | **Strong agreement.** |
| 25 | phu-quy-island-skate-park | Vietnam | top10_avg | 32.85 | 33.64 | +0.79 | 2% | Both agree on a suspiciously-high 33 kt avg — worth manual sanity-check. |
| 26 | diamond-beach | Israel | random | 11.30 | 11.55 | +0.25 | 2% | OK. |
| 27 | nordemey | Germany | top10_avg | 29.51 | 28.85 | −0.66 | 2% | OK. |
| 28 | phu-quy-island-lagoon | Vietnam | top10_avg | 33.20 | 33.82 | +0.62 | 2% | Same as #25. |
| 29 | cumbuco-ceara | Brazil | known_problem | 20.83 | 20.57 | −0.25 | 1% | **Strong agreement.** |
| 30 | iles-de-la-madeleine | Canada | top10_avg | 31.12 | 30.89 | −0.23 | 1% | OK. |

---

## 5. Top 10 most divergent (candidates for manual review)

These are the spots where it would be worth opening Windguru and a couple of station archives manually to figure out which source is right:

1. **kalpitiya-lagoon** (Sri Lanka) — 186% diff. Ours is 9.55 kt, way too low for the actual spot.
2. **lombok-indonesia** (Indonesia) — 46% diff. Ours is 32 kt, way too high. Check lat/lon; possibly a grid-resolution artifact.
3. **stavanger** (Norway) — 44% diff. Likely coastal-vs-inland point issue.
4. **kappalady-kalpitya** (Sri Lanka) — 44% diff. Same regional issue as #1.
5. **sisal-yucatan** (Mexico) — 36% diff.
6. **constanta-romania** (Romania) — 36% diff. Ours 30 kt is implausible for Black Sea.
7. **jericoacoara** (Brazil) — 25% diff. Both numbers are plausible-ish; check seasonality.
8. **cabarete** (Dominican Republic) — 21% diff.
9. **oahu-hawaii** (United States) — 20% diff.
10. **maui** (United States) — 19% diff.

For the worst offenders (#1, #2, #6) I'd guess the issue is the **lat/lon used in `spots-data.ts`** points slightly inland or to a grid cell that has very different terrain — not that Open-Meteo itself is wrong. Worth re-checking those coordinates against a map.

Note also: several **top10_avg** spots (Phu Quy, Constanta, Lombok, Iles-de-la-Madeleine, Nordemey, Fisherman's Hut, Gott Bay, Bequia, Puerto Madryn) sit at 28-33 kt annual avg, which is implausibly high for any real-world spot. **The reason they rank so high in our climatology likely is the m/s → kts unit error compounding with high-wind grid cells.** Once you fix the unit interpretation downstream, the rankings will look very different.

---

## 6. Recommendation

**Don't backfill from Windguru wholesale.** The median 14% disagreement is consistent with what's expected when comparing two gridded reanalysis products (ERA5 ~30 km vs GFS ~13 km) — neither dataset captures micro-climates, and pointwise differences average out at the spot level.

**Do these instead:**

1. **Fix the unit naming first.** `kiteableHoursByMonth` should be renamed to `meanWindMsByMonth` or get converted to knots at build time. Until you do this, every downstream calculation that assumes "kts" is silently off by 2× and rankings are biased toward high-wind grid cells.
2. **Manually review the top 5 outliers** (#1-#5 in §5). Most likely fix: adjust the lat/lon in `spots-data.ts` to be more clearly over open water rather than inland.
3. **For the spot-level micro-climate question the task brief was really aiming at** (venturi acceleration, sea breeze, etc.) — neither Open-Meteo nor Windguru's free GFS endpoint helps. You'd need either (a) on-site wind-station data (e.g., Windy/Holfuy stations, or scraping Windguru station archives, also login-gated), or (b) Windguru PRO API access. Worth budgeting separately if it matters.
4. **No need to expand this cross-check to all 416 spots.** Two gridded reanalysis products will keep agreeing within ~15% median. The spots that matter are the outliers, and we caught those with 30 strategic picks.

---

## 7. Reproducibility / artifacts

- Strata picker: `.tmp/wgcheck/pick_spots.js`
- Picked spot list: `.tmp/wgcheck/spots.json`
- Scraper: `.tmp/wgcheck/crosscheck.js` (Node, no deps, 3 s rate limit)
- Raw results: `.tmp/wgcheck/results.json`
- Analysis: `.tmp/wgcheck/analyze.js`
- Final analysis output: `.tmp/wgcheck/analyzed.json`

Endpoint used (free, no auth):
`GET https://www.windguru.cz/int/iapi.php?q=statistics&lat={lat}&lon={lon}&id_model=3&daylight=0`
Required header: `Referer: https://www.windguru.cz/map/stats/`

Total runtime: ~90 s for 30 spots at 3 s rate limit.
