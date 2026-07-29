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

// The reveal gate waits for five confirmed, rank-safe fare cards. Provider
// scheduling is intentionally controlled by the separate route cursor below.
export const INITIAL_PRICE_CARD_COUNT = 5;

// Start below the provider's measured 10–15 search/min budget. One itinerary
// can expand to three provider searches (round trip + split legs), so releasing
// all ten first-page routes at once can create a 30-search burst.
export const INITIAL_COLD_PRICE_ROUTE_COUNT = 4;

// Release one additional itinerary per wave. A route can still cost up to
// three provider searches, so a one-route wave is the predictable unit.
export const COLD_PRICE_WAVE = 1;

// Minimum gap between waves. A fully-successful route settles in ~2s, so
// advancing the moment it settles could still fire work faster than the
// budget refills. This spacing is also longer than the hook's retry delay.
export const COLD_WAVE_COOLDOWN_MS = 12_000;

export interface ColdWaveState {
  isFlexMode: boolean;
  coldPricedCount: number;
  // Maximum number of candidate routes this search may inspect while trying
  // to fill the visible page with confirmed fares.
  searchLimit: number;
  // Highest stable-priority prefix that must reach the live path before the
  // current confirmed top results are authoritative.
  requiredSearchCount: number;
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
//   - stop once every unconfirmed gap above the result frontier was searched
//   - stop once every bounded candidate has been inspected
//   - CATCH-UP: priceRoutes must already represent the current cursor, else a
//     visibleCount jump (Load More 10→20) would let the cursor skip a wave
//     (10→16→20) while priceRoutes still lagged, releasing two waves at once
//   - the current wave must be done (settled OR every route committed)
export function shouldAdvanceColdWave(s: ColdWaveState): boolean {
  if (s.coldPricedCount >= s.requiredSearchCount) return false;
  if (s.coldPricedCount >= s.searchLimit) return false;
  const expected = Math.min(s.coldPricedCount, s.searchLimit);
  if (expected === 0 || s.priceRoutesLen < expected) return false;
  if (!s.pricesSettled && !s.allKeysDone) return false;
  return true;
}

/**
 * Compute how far the stable-priority cursor must advance before `target`
 * confirmed fares are final. Cached fares deeper in the cohort are useful,
 * but cannot close the search while a higher-ranked gap remains unchecked.
 */
export function requiredColdSearchCount(
  confirmedByPriority: readonly boolean[],
  target: number,
  searchLimit: number,
): number {
  const limit = Math.min(
    Math.max(0, Math.floor(searchLimit)),
    confirmedByPriority.length,
  );
  const safeTarget = Math.max(0, Math.floor(target));
  if (safeTarget === 0 || limit === 0) return 0;

  let confirmed = 0;
  let targetIndex = -1;
  for (let index = 0; index < limit; index += 1) {
    if (!confirmedByPriority[index]) continue;
    confirmed += 1;
    if (confirmed === safeTarget) {
      targetIndex = index;
      break;
    }
  }
  if (targetIndex === -1) return limit;

  let lastGap = -1;
  for (let index = 0; index <= targetIndex; index += 1) {
    if (!confirmedByPriority[index]) lastGap = index;
  }
  return lastGap + 1;
}

/**
 * Confirmed routes may reveal only after every higher-ranked miss has reached
 * the live-search cursor. This prevents a deep cached fare from appearing
 * ahead of a stronger route that has not been checked yet.
 */
export function revealableConfirmedIndexes(
  confirmedByPriority: readonly boolean[],
  searchedCount: number,
): Set<number> {
  const revealable = new Set<number>();
  const safeSearched = Math.max(0, Math.floor(searchedCount));
  let lastGap = -1;
  confirmedByPriority.forEach((confirmed, index) => {
    if (!confirmed) {
      lastGap = index;
      return;
    }
    if (lastGap < safeSearched) revealable.add(index);
  });
  return revealable;
}

// The cursor value after one advance, capped at the candidate search limit.
export function advanceColdCursor(
  coldPricedCount: number,
  searchLimit: number,
  wave: number = COLD_PRICE_WAVE,
): number {
  return Math.min(coldPricedCount + wave, searchLimit);
}
