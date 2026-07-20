export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  targetCards: number;
  resolvedCards: number;
  priceBatchSettled: boolean;
}

/**
 * Keep the first reveal behind one coherent gate: wind must be ready and the
 * initial priced-card set must have completed its full quote pipeline,
 * including the bounded retry pass. A resolved null still counts as complete
 * because the card can render its final fallback instead of a fare skeleton.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin || state.targetCards === 0) return false;
  return (
    state.resolvedCards < state.targetCards ||
    !state.priceBatchSettled
  );
}

/** Determinate progress for the initial wind + first-card fare gate. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin || state.targetCards === 0) return 1;

  const fareProgress = Math.min(
    1,
    Math.max(0, state.resolvedCards / state.targetCards),
  );
  if (fareProgress === 1 && state.priceBatchSettled) return 1;
  // Wind accounts for the first quarter. Cap below 100% while the retry pass
  // is still open so the bar never claims completion before it can disappear.
  return Math.min(0.95, 0.25 + fareProgress * 0.7);
}
