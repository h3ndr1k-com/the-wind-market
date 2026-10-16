# Rider threshold data flow

Base: `0b570c4968119e0d3f15dcb0ec45441dcfcf74b6`.

- `src/components/profile/profile-identity.tsx` edits `profile.weightKg`; `src/components/profile/profile-gear.tsx` edits `profile.gear` (`type`, string `size`).
- `src/lib/profile-schema.ts` maps database `weight_kg` and `gear` to the browser profile. `src/hooks/useProfile.ts` loads the authenticated profile and exposes `profile` and `user` through the shared provider.
- `src/lib/rider-threshold.ts` resolves the selected sport against that authenticated profile. Kite uses `kite`, wing uses `wing`, windsurf uses `windsurf_sail`; boards and unrelated gear cannot affect the result. Anonymous users, missing/invalid weight, missing gear and unmatched sizes retain the existing sport default.
- `src/lib/sizing-tables.ts` supplies comfort brackets and sparse Duotone light-wind lookup tables. Weight snaps to the existing nearest bucket (ties upward); each light-wind row uses the vendor finder bin containing that representative bucket weight. Light minima derive from the lowest matching finder band, floored by the product range. Kite assumes Twintip; wing includes only cells where both height choices agree. No size interpolation or weight scaling is added.
- `src/app/deals/DealsClient.tsx` replaces the kite-only lookup with the shared resolver. Its existing `rideableThreshold` now uses `lightWindMinKts` and flows into `rankSpotsForWindow`, `windScoreForWindow`, `kiteableHoursPct`, riding filters and the quiver indicator. The explicit `min_wind` URL filter remains a separate peak-wind filter.
- `src/components/spots/spot-detail.tsx` calls the same resolver for the selected sport/profile and passes its threshold to `groupForecastByDay`, `summarizeSpotPageWind` and `WindValueForSpot`. The spot rating no longer treats the independent `min_wind` URL filter as the rider threshold.
- `src/components/destinations/destination-card.tsx` and the spot page share `riderSessionLabel`: live mean wind between the light and comfort minima gets a light-wind label; at/above comfort keeps the quiver label. No forecast, below-minimum wind and anonymous users receive no session badge. The deals-wide indicator names the estimated minimum rather than classifying all destinations together.
- `src/lib/scoring.ts` passes the summary threshold through to grouped hourly counts, so riding-hours and riding-days metrics use the same threshold. Existing offshore/gust exclusion stays in `isHourKiteableAt`.

## Limits for review

The light-wind cells are app estimates derived from official model-specific finder bins, not universal or newly published manufacturer minima. See [verified sources and method](LIGHT_WIND_VENDOR_RESEARCH.md). A 75kg rider with a 4.5m wing resolves to comfort20/light17, rather than claiming the unweighted product-chart minimum12 applies to that rider. A 6m wing at75kg has light8; with no matching comfort bracket its comfort fallback is the sport default12 (not a claimed manufacturer comfort bound).

Missing light cells use their existing comfort threshold; missing both datasets use anonymous sport defaults. If a finder-derived minimum is stricter than the existing comfort threshold, retain the existing threshold without adding a light tier. These thresholds only widen the original behavior. Windsurf remains on the original comfort lookup. Both fields equal the sport default for anonymous or incomplete profiles. The reference charts use Duotone models, regardless of the owned brand/model; the UI labels these as estimates.

A 70kg rider with a 10m kite still resolves to16kt via the original comfort lookup. The historical `kiteableHoursByMonth` data was measured at15kt and is not recomputed for gear. Historical cards do not acquire live session badges. A clicked deal's canonical `wind_value` rating stays preserved by the existing detail logic. No new maximum-wind envelope or board/foil performance model is inferred.
