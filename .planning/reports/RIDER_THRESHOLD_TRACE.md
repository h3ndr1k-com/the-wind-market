# Rider threshold data flow

Base: `0b570c4968119e0d3f15dcb0ec45441dcfcf74b6`.

- `src/components/profile/profile-identity.tsx` edits `profile.weightKg`; `src/components/profile/profile-gear.tsx` edits `profile.gear` (`type`, string `size`).
- `src/lib/profile-schema.ts` maps database `weight_kg` and `gear` to the browser profile. `src/hooks/useProfile.ts` loads the authenticated profile and exposes `profile` and `user` through the shared provider.
- `src/lib/rider-threshold.ts` resolves the selected sport against that authenticated profile. Kite uses `kite`, wing uses `wing`, windsurf uses `windsurf_sail`; boards and unrelated gear cannot affect the result. Anonymous users, missing/invalid weight, missing gear and unmatched sizes retain the existing sport default.
- `src/lib/sizing-tables.ts` supplies existing weight buckets and size brackets. The resolver scans only its 12/16/20/25/30-knot columns; single wing/sail recommendations are treated as singleton brackets. No extrapolation below 12 knots, new tolerances or maximum-wind limits are inferred.
- `src/app/deals/DealsClient.tsx` replaces the kite-only lookup with the shared resolver. Its existing `rideableThreshold` flows into `rankSpotsForWindow`, `windScoreForWindow`, `kiteableHoursPct`, riding filters and the quiver indicator. The explicit `min_wind` URL filter remains a separate peak-wind filter.
- `src/components/spots/spot-detail.tsx` calls the same resolver for the selected sport/profile and passes its threshold to `groupForecastByDay`, `summarizeSpotPageWind` and `WindValueForSpot`. The spot rating no longer treats the independent `min_wind` URL filter as the rider threshold.
- `src/lib/scoring.ts` passes the summary threshold through to grouped hourly counts, so riding-hours and riding-days metrics use the same threshold. Existing offshore/gust exclusion stays in `isHourKiteableAt`.

## Limits for review

This implements the delegated column-scan rule, not a measured gear wind envelope. A 70kg rider with a 10m kite resolves to 16 knots (75kg bucket, 16-knot column), not Hendrik's approximate 15-knot calibration. Eight-knot wing sessions cannot be represented by these columns. The existing historical `kiteableHoursByMonth` data was measured at 15 knots and is not recomputed for individual gear. A clicked deal's canonical `wind_value` URL rating remains preserved by the existing detail-page logic.
