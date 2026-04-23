/**
 * Flight "deal" threshold used by the Trending Spots section.
 *
 * A spot is a deal when its price-per-kiteable-hour lands at or below
 * `EUR_PER_KITEABLE_HOUR_CAP`. Kiteable hours = count of forecast hours that
 * meet the rideable wind threshold — a direct proxy for trip quality.
 *
 * Why €/kiteable-hour:
 *   - A €600 Paris → Tarifa deal might be terrible if there are only 10 good
 *     wind hours in the week; a €1100 Montreal → Mauritius trip with 90 good
 *     hours can be a steal. The per-hour framing normalizes for trip quality.
 *   - Mirrors the project tagline ("best wind for your money") literally.
 *
 * Tuning: lower the cap for a stricter "trending" row, raise it for a more
 * permissive one. In practice 12–20 €/h feels right during testing; start
 * conservative (15) and loosen if the row looks too sparse.
 */

// Max acceptable EUR per kiteable-forecast-hour. Above this, it's not a deal.
const EUR_PER_KITEABLE_HOUR_CAP = 15;

export function isFlightDeal(
  priceEur: number | null,
  kiteableHours: number,
): boolean {
  if (priceEur == null) return false;
  if (kiteableHours <= 0) return false;
  return priceEur / kiteableHours <= EUR_PER_KITEABLE_HOUR_CAP;
}
