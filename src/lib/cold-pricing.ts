// src/lib/cold-pricing.ts
// Pure wave-pacing math for the /deals cold-window flight fan-out.
//
// Fixed (custom) date windows are never in the warm L2 cache (the cron only
// warms 7-night Sat→Sat + flex windows), so every card falls to the live
// per-route Duffel path. The real Duffel token budget is ~10-15 searches/min,
// so fanning all visible routes out at once 429-cascades and blanks the page.
// DealsClient releases them a wave at a time via a cursor (coldPricedCount)
// that advances only after the current wave is done AND a cooldown elapses.
//
// This math lives here, separate from the component, so the wave transitions
// (initial advance, Load More, flex↔fixed, in-flight churn, tiny result sets)
// are unit-testable without rendering the whole page. See cold-pricing.test.ts.

// How many destinations each wave releases to the live path.
export const COLD_PRICE_WAVE = 3;

// Minimum gap between waves. A fully-successful wave settles in ~2s, so
// advancing the moment it settles could still fire waves faster than the
// budget refills. This spacing (> the batch hook's 4s retry-pass delay) keeps
// each ~6-search wave inside the budget.
export const COLD_WAVE_COOLDOWN_MS = 12_000;

// How many destinations to actually price right now. Both flex and fixed
// searches start with the first three destinations. Flex usually resolves
// those from L2, but pacing it too prevents an unexpectedly cold origin from
// cascading 30 candidate-window misses into the live provider.
export function coldPriceLimit(
  _isFlexMode: boolean,
  visibleCount: number,
  coldPricedCount: number,
): number {
  return Math.min(visibleCount, coldPricedCount);
}

export interface ColdWaveState {
  isFlexMode: boolean;
  coldPricedCount: number;
  visibleCount: number;
  // Number of destinations available to price (the sorted result list length).
  destinationCount: number;
  // Number of routes currently handed to the batch hook.
  priceRoutesLen: number;
  // The batch hook's full-pipeline-complete signal for the current route set.
  pricesSettled: boolean;
  // Every current route has committed a value. Used as an OR alternative to
  // pricesSettled because the hook can leave `settled` false forever on
  // same-length route-set churn (e.g. bestPrice sort promoting a card).
  allKeysDone: boolean;
}

// Whether the cold cursor may advance to the next wave. Guards, in order:
  //   - both flex and fixed modes advance progressively
//   - stop once the cursor has reached everything visible
//   - CATCH-UP: priceRoutes must already represent the current cursor, else a
//     visibleCount jump (Load More 10→20) would let the cursor skip a wave
//     (10→16→20) while priceRoutes still lagged, releasing two waves at once
//   - the current wave must be done (settled OR every route committed)
export function shouldAdvanceColdWave(s: ColdWaveState): boolean {
  if (s.coldPricedCount >= s.visibleCount) return false;
  const expected = Math.min(s.coldPricedCount, s.destinationCount);
  if (expected === 0 || s.priceRoutesLen < expected) return false;
  if (!s.pricesSettled && !s.allKeysDone) return false;
  return true;
}

// The cursor value after one advance, capped at visibleCount.
export function advanceColdCursor(
  coldPricedCount: number,
  visibleCount: number,
  wave: number = COLD_PRICE_WAVE,
): number {
  return Math.min(coldPricedCount + wave, visibleCount);
}
