export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  targetCards: number;
  resolvedCards: number;
}

/**
 * Keep the first reveal behind one coherent gate: wind must be ready and every
 * card the user is about to see must have a settled fare outcome. A resolved
 * null still counts as complete because the card can render its final fallback
 * instead of a fare skeleton.
 *
 * Deliberately NOT gated on the whole batch settling. The pricing cohort is
 * ~40 routes (10 visible cards × a candidate-window multiplier), and waiting on
 * all of them meant one throttled route held the page behind a progress bar for
 * ~20s while the five visible cards had been priced for most of it — most
 * visibly on back-navigation. Blocking also bought nothing in exchange: the
 * price-aware re-sort is gated on `pricesSettled` independently, so the list
 * reorders when the batch settles whether or not the loader was up. The loader
 * never prevented the reorder, it just hid the working page in front of it.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin || state.targetCards === 0) return false;
  return state.resolvedCards < state.targetCards;
}

/** Determinate progress for the initial wind + first-card fare gate. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin || state.targetCards === 0) return 1;

  const fareProgress = Math.min(
    1,
    Math.max(0, state.resolvedCards / state.targetCards),
  );
  // Wind accounts for the first quarter, the visible cards' fares the rest.
  return Math.min(1, 0.25 + fareProgress * 0.75);
}
