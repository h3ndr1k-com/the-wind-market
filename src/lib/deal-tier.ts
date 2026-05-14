// src/lib/deal-tier.ts
// Pure classifier: given a live price and the historical quartiles for a
// route+date, decide whether to flag the card as a deal and how loud.
//
// Three tiers (per user calibration):
//   - "steal":  price ≤ min * 1.10  → rare, loud
//   - "deal":   price <  q25        → bold, "% off" pill
//   - "good":   price <  median     → subtle "good price"
//   - "normal": price ≥ median      → no badge, live price alone

import type { PriceQuartiles } from "@/lib/amadeus";

export type DealTier = "steal" | "deal" | "good" | "normal";

export interface DealAssessment {
  tier: DealTier;
  discountPct: number; // percent below median; 0 when at/above median
}

export function classifyDeal(
  priceAmount: number,
  quartiles: PriceQuartiles | null,
  priceCurrency?: string
): DealAssessment {
  if (!quartiles || priceAmount <= 0) {
    return { tier: "normal", discountPct: 0 };
  }

  // Currency-safety: Duffel may return a live offer in USD/GBP while the
  // analytics endpoint returns quartiles in EUR. Comparing those is nonsense
  // and produces false "steal"/"deal" badges. When we know both currencies
  // and they disagree, refuse to tier.
  if (priceCurrency && priceCurrency.toUpperCase() !== quartiles.currency.toUpperCase()) {
    return { tier: "normal", discountPct: 0 };
  }

  const { min, q25, median } = quartiles;

  // Guard against degenerate quartiles (Amadeus occasionally returns 0s for
  // some ranks on thin markets). Without a valid median we can't compute a
  // % off, so we downgrade to normal.
  if (median <= 0) return { tier: "normal", discountPct: 0 };

  const discountPct = Math.max(
    0,
    Math.round(((median - priceAmount) / median) * 100)
  );

  // "Steal" bar sits 10% above the minimum — gives enough slack to catch
  // genuinely-low prices without requiring an exact tie with the lowest
  // historical observation.
  if (min > 0 && priceAmount <= min * 1.1) {
    return { tier: "steal", discountPct };
  }
  if (q25 > 0 && priceAmount < q25) {
    return { tier: "deal", discountPct };
  }
  if (priceAmount < median) {
    return { tier: "good", discountPct };
  }
  return { tier: "normal", discountPct: 0 };
}
