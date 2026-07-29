export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  targetCards: number;
  resolvedCards: number;
  priceSearchExhausted: boolean;
}

/**
 * Keep the first reveal behind one coherent gate: wind must be ready and the
 * initial set must contain confirmed fares. If every candidate has been
 * inspected, release the gate with however many confirmed cards were found
 * instead of leaving the page blocked forever.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin || state.targetCards === 0) return false;
  return state.resolvedCards < state.targetCards && !state.priceSearchExhausted;
}

/** Determinate progress for the initial wind + first-card fare gate. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin || state.targetCards === 0) return 1;

  const fareProgress = Math.min(
    1,
    Math.max(0, state.resolvedCards / state.targetCards),
  );
  if (fareProgress === 1 || state.priceSearchExhausted) return 1;
  // Wind accounts for the first quarter. Cap below 100% while confirmed fares
  // are still being sought so the bar never claims completion prematurely.
  return Math.min(0.95, 0.25 + fareProgress * 0.7);
}
