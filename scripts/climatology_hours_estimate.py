"""
Estimate `kiteableHoursByMonth` (avg daytime hours/day with wind >= 15 kt)
from a monthly ERA5 mean daytime wind speed in knots.

Why this exists
---------------
`scripts/build_spots_data.py` used to write ERA5 *mean knots* into
`kiteableHoursByMonth`. App code reads that field as hours/day and rejects
anything above ~9.5 as implausible (`isPlausibleKiteableHours`), so windy
trade-wind spots (Antigua, Curacao, Aruba, Bonaire, Cumbuco, ...) were treated
as never in season while calm spots sitting just under 9.5 kt were promoted.

The correct fix is a real hours pull via `refresh_climatology_from_ts.py`
(Open-Meteo archive). Until that runs, this curve gives a consistent estimate.

How the curve was derived
-------------------------
Fitted on 1,404 spot-months (117 spots) in `src/lib/spots-data.ts` that carry
BOTH `meanWindKtsByMonth` and real `kiteableHoursByMonth` from
`refresh_climatology_from_ts.py` (same ERA5 source, same 15 kt threshold).
Per-1-kt-bin medians, made monotone with pool-adjacent-violators. Bins >= 15 kt
are pooled (n=26), so the top end is extrapolated at ~1 h/kt and capped
below the 10 h scrape window.
"""

from __future__ import annotations

# (mean daytime kts, median kiteable hours/day)
KTS_TO_HOURS_ANCHORS: list[tuple[float, float]] = [
    (3.8, 0.00),
    (4.3, 0.01),
    (5.7, 0.05),
    (6.5, 0.23),
    (7.5, 0.42),
    (8.4, 0.66),
    (9.4, 1.26),
    (10.5, 1.65),
    (11.4, 2.55),
    (12.4, 2.97),
    (13.3, 3.90),
    (14.2, 5.23),
    (15.6, 6.60),
]

EXTRAPOLATE_HOURS_PER_KT = 1.0
MAX_ESTIMATED_HOURS = 9.0  # stays under isPlausibleKiteableHours' 9.5 h cap


def estimate_kiteable_hours(mean_kts: float) -> float:
    """Median kiteable hours/day for a month with this ERA5 mean wind."""
    first_x, first_y = KTS_TO_HOURS_ANCHORS[0]
    if mean_kts <= first_x:
        return first_y
    last_x, last_y = KTS_TO_HOURS_ANCHORS[-1]
    if mean_kts >= last_x:
        est = last_y + (mean_kts - last_x) * EXTRAPOLATE_HOURS_PER_KT
        return round(min(est, MAX_ESTIMATED_HOURS), 2)
    for (x0, y0), (x1, y1) in zip(KTS_TO_HOURS_ANCHORS, KTS_TO_HOURS_ANCHORS[1:]):
        if x0 <= mean_kts <= x1:
            t = (mean_kts - x0) / (x1 - x0)
            return round(y0 + t * (y1 - y0), 2)
    raise AssertionError("unreachable")  # anchors are sorted and contiguous


def estimate_kiteable_hours_by_month(mean_kts_by_month: list[float]) -> list[float]:
    return [estimate_kiteable_hours(float(v)) for v in mean_kts_by_month]
